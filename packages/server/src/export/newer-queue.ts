import { rm } from 'node:fs/promises';
import path from 'node:path';
import { assetKeysIn } from '@ord/core';
import type { KeptJob } from '../assets/asset-usage.ts';
import { OrdError } from '../errors.ts';
import { asideCopies, keepCopy, setAside } from '../fs/aside.ts';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { scanHashesIfThere } from '../fs/hash-scan.ts';
import { requireReachable } from '../fs/reachable.ts';
import { queueText, readQueue, writeQueue } from './queue-store.ts';
import type { QueueEntry, QueueFile, StoredQueue } from './queue-store.ts';

type Warn = (message: string, error: unknown) => void;

export interface OpenedQueue extends StoredQueue {
  droppedOldJobs: number;
  /** The name of the copy made now of what a newer version queued; null when none was needed. */
  newerQueueFile: string | null;
  /** The name the whole file was moved to now because it is damaged. */
  damagedQueueFile: string | null;
  /** The exports put in a copy now that cannot be read, nor told to be a newer version's. */
  unreadableJobs: { count: number; file: string } | null;
  /** The file must not be written over: it holds what is kept nowhere else. */
  unsaved: boolean;
}

/** The files that name what exports still to be made need: the queue's own and the copies beside it. */
export async function queueFiles(file: string): Promise<string[]> {
  return [file, ...(await keptCopies(file))];
}

/** The copies beside `file` of what a version could not read of it. */
export async function keptCopies(file: string): Promise<string[]> {
  return [...(await copiesToTakeBack(file)), ...(await asideCopies(file, 'damaged'))];
}

async function copiesToTakeBack(file: string): Promise<string[]> {
  return [...(await asideCopies(file, 'newer')), ...(await asideCopies(file, 'unreadable'))];
}

const scanQueueFile = (file: string, keys: Set<string>): Promise<void> =>
  scanHashesIfThere(file, keys, () =>
    requireReachable(file, 'The settings folder', 'the exports that wait were not read'),
  );

/** The keys of the library's files that these exports name; throws when one of them cannot be read. */
export async function keysInQueueFiles(file: string): Promise<Set<string>> {
  const keys = new Set<string>();
  for (const one of await queueFiles(file)) await scanQueueFile(one, keys);
  return keys;
}

/**
 * The exports in these files with the keys they name, without those of the queue that is open
 * (`queued`: their ids). A file that this version cannot read counts as one export that needs
 * everything it names. Throws when one of them cannot be read now.
 */
export async function keysOfKeptJobs(
  file: string,
  queued: ReadonlySet<string>,
): Promise<KeptJob[]> {
  const jobs: KeptJob[] = [];
  for (const one of await queueFiles(file)) {
    const copy = one === file ? null : path.basename(one);
    const { state, entries, laterEntries, unknownEntries, error } = await readQueue(one);
    if (state === 'unread') {
      const message =
        'The exports that wait cannot be read, so which files they need is not known. Try again.';
      throw new OrdError('IN_USE', message, error);
    }
    if (state === 'later' || state === 'damaged') {
      const keys = new Set<string>();
      await scanQueueFile(one, keys);
      jobs.push({ hashes: [...keys], copy });
    }
    const own = entries.filter(({ item }) => item.job !== undefined && !queued.has(item.id));
    for (const entry of [...own, ...laterEntries, ...unknownEntries]) {
      jobs.push({ hashes: assetKeysIn(JSON.stringify(entry)), copy });
    }
  }
  return jobs;
}

type KeptBeside = Pick<OpenedQueue, 'newerQueueFile' | 'damagedQueueFile' | 'unreadableJobs'>;

const NOTHING_KEPT: KeptBeside = {
  newerQueueFile: null,
  damagedQueueFile: null,
  unreadableJobs: null,
};

/** Keeps beside `file` what this version cannot read of it. */
async function keepUnreadable(file: string, own: QueueFile): Promise<KeptBeside> {
  const { laterEntries, unknownEntries } = own;
  const keep = async (...args: ['newer' | 'unreadable', string?]): Promise<string> =>
    path.basename(await keepCopy(file, ...args));
  if (own.state === 'damaged') {
    return { ...NOTHING_KEPT, damagedQueueFile: path.basename(await setAside(file)) };
  }
  if (own.state === 'later') return { ...NOTHING_KEPT, newerQueueFile: await keep('newer') };
  const kept = { ...NOTHING_KEPT };
  if (laterEntries.length > 0) {
    kept.newerQueueFile = await keep('newer', queueText(laterEntries, true));
  }
  if (unknownEntries.length > 0) {
    const copy = await keep('unreadable', queueText(unknownEntries, true));
    kept.unreadableJobs = { count: unknownEntries.length, file: copy };
  }
  return kept;
}

/**
 * Adds to `own` what the copies beside `file` hold that this version can read. A copy goes, or is
 * cut to what is still unreadable, only once the queue is written with its jobs; a job found in
 * both places after a crash between the two is known by its id.
 */
async function takeBack(
  file: string,
  own: StoredQueue & { droppedOldJobs: number },
  warn: Warn,
): Promise<StoredQueue & { droppedOldJobs: number }> {
  const copies: { copy: string; left: unknown[] }[] = [];
  const added: QueueEntry[] = [];
  const ids = new Set(own.entries.map((entry) => entry.item.id));
  let { droppedOldJobs } = own;
  for (const copy of await copiesToTakeBack(file)) {
    const read = await readQueue(copy);
    const left = [...read.laterEntries, ...read.unknownEntries];
    const cut = read.entries.length > 0 || read.droppedOldJobs > 0;
    if (read.state !== 'read' || (!cut && left.length > 0)) continue;
    copies.push({ copy, left });
    droppedOldJobs += read.droppedOldJobs;
    for (const entry of read.entries) {
      if (ids.has(entry.item.id)) continue;
      ids.add(entry.item.id);
      added.push(entry);
    }
  }
  if (copies.length === 0) return own;
  const queue = { entries: [...own.entries, ...added], paused: own.paused, droppedOldJobs };
  await writeQueue(file, queue);
  for (const { copy, left } of copies) {
    const done = left.length === 0 ? rm(copy) : writeFileAtomic(copy, queueText(left, true));
    await done.catch((error: unknown) => warn('A copy of the export queue was left.', error));
  }
  return queue;
}

/**
 * The saved queue. What this version cannot read is kept beside the file (`<file>.newer`, or
 * `<file>.unreadable` when it is not known to be a newer version's) before the file is written
 * without it, and is taken back by the version that reads it.
 */
export async function openQueueFile(file: string, warn: Warn): Promise<OpenedQueue> {
  const own = await readQueue(file);
  const { entries, paused, droppedOldJobs } = own;
  const queue = { entries, paused, droppedOldJobs };
  if (own.state === 'unread') {
    warn('The export queue cannot be read; it is not written over.', own.error);
    return { ...queue, ...NOTHING_KEPT, unsaved: true };
  }
  let kept: KeptBeside;
  try {
    kept = await keepUnreadable(file, own);
  } catch (error) {
    warn('The export queue could not be kept beside its file; it is not written over.', error);
    return { ...queue, ...NOTHING_KEPT, unsaved: true };
  }
  try {
    return { ...(await takeBack(file, queue, warn)), ...kept, unsaved: false };
  } catch (error) {
    warn('The exports kept beside the queue could not be added to it.', error);
    return { ...queue, ...kept, unsaved: false };
  }
}
