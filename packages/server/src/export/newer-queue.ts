import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { EXPORT_JOB_VERSION, isLaterVersion } from '@ord/core';
import { keepCopy } from '../fs/aside.ts';
import { isRecord } from '../fs/json-guards.ts';
import { STORE_VERSION } from './queue-store.ts';

/** Whether a newer version wrote the queue `data`, or a job in it. */
function hasNewer(data: unknown): boolean {
  if (!isRecord(data)) return false;
  if (isLaterVersion(data.version, STORE_VERSION)) return true;
  const entries: unknown[] = Array.isArray(data.entries) ? data.entries : [];
  return entries.some(
    (entry) =>
      isRecord(entry) &&
      isRecord(entry.item) &&
      isRecord(entry.item.job) &&
      isLaterVersion(entry.item.job.version, EXPORT_JOB_VERSION),
  );
}

/**
 * Keeps a copy of the queue's file when it holds what only a newer version reads, before the queue
 * is opened and written without it: the copy's name, or null when there was no need.
 */
export async function keepNewerQueue(file: string): Promise<string | null> {
  let data: unknown;
  try {
    data = JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
  return hasNewer(data) ? path.basename(await keepCopy(file, 'newer')) : null;
}
