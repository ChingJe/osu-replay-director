import { rm } from 'node:fs/promises';
import path from 'node:path';
import { assetKeysIn } from '@ord/core';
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
  /** The file must not be written over: it holds what is kept nowhere else. */
  unsaved: boolean;
}

/** The files that hold exports still to be made: the queue's own, and the copies of `openQueueFile`. */
export async function queueFiles(file: string): Promise<string[]> {
  return [file, ...(await asideCopies(file, 'newer'))];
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
 * The keys that each export in these files names, without those of the queue that is open
 * (`queued`: their ids). A file that this version cannot read counts as one export that needs
 * everything it names. Throws when one of them cannot be read now.
 */
export async function keysOfKeptJobs(
  file: string,
  queued: ReadonlySet<string>,
): Promise<string[][]> {
  const jobs: string[][] = [];
  for (const one of await queueFiles(file)) {
    const { state, entries, laterEntries, unknownEntries, error } = await readQueue(one);
    if (state === 'unread') {
      const message =
        'The exports that wait cannot be read, so which files they need is not known. Try again.';
      throw new OrdError('IN_USE', message, error);
    }
    if (state === 'later' || state === 'damaged') {
      const keys = new Set<string>();
      await scanQueueFile(one, keys);
      jobs.push([...keys]);
    }
    const own = entries.filter(({ item }) => item.job !== undefined && !queued.has(item.id));
    for (const entry of [...own, ...laterEntries, ...unknownEntries]) {
      jobs.push(assetKeysIn(JSON.stringify(entry)));
    }
  }
  return jobs;
}

/** Keeps beside `file` what this version cannot read of it: the copy's name when a newer one can. */
async function keepUnreadable(file: string, own: QueueFile): Promise<string | null> {
  if (own.state === 'damaged') await setAside(file);
  if (own.state === 'later') return path.basename(await keepCopy(file, 'newer'));
  if (own.laterEntries.length === 0) return null;
  return path.basename(await keepCopy(file, 'newer', queueText(own.laterEntries, true)));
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
  for (const copy of await asideCopies(file, 'newer')) {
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
 * The saved queue. What only a newer version reads is kept beside the file (`<file>.newer`) before
 * the file is written without it, and is taken back by the version that reads it.
 */
export async function openQueueFile(file: string, warn: Warn): Promise<OpenedQueue> {
  const own = await readQueue(file);
  const { entries, paused, droppedOldJobs } = own;
  const queue = { entries, paused, droppedOldJobs };
  if (own.state === 'unread') {
    warn('The export queue cannot be read; it is not written over.', own.error);
    return { ...queue, newerQueueFile: null, unsaved: true };
  }
  let newerQueueFile: string | null;
  try {
    newerQueueFile = await keepUnreadable(file, own);
  } catch (error) {
    warn('The export queue could not be kept beside its file; it is not written over.', error);
    return { ...queue, newerQueueFile: null, unsaved: true };
  }
  try {
    return { ...(await takeBack(file, queue, warn)), newerQueueFile, unsaved: false };
  } catch (error) {
    warn('The kept exports of a newer version could not be added to the queue.', error);
    return { ...queue, newerQueueFile, unsaved: false };
  }
}
