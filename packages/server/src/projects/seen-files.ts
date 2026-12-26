/** What this run last read or wrote of each project file: what a later save must find there. */

import { createHash } from 'node:crypto';
import type { Stats } from 'node:fs';
import { open } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { MAX_PROJECT_BYTES } from '@ord/core';

export interface Seen {
  readonly size: number;
  readonly modifiedMs: number;
  readonly bodyHash: string;
}

export async function readAll(handle: FileHandle, bytes: number): Promise<Buffer> {
  const buffer = Buffer.alloc(bytes);
  let at = 0;
  while (at < bytes) {
    const { bytesRead } = await handle.read(buffer, at, bytes - at, at);
    if (bytesRead === 0) break;
    at += bytesRead;
  }
  return buffer.subarray(0, at);
}

/** The SHA-256 of what follows the first line of a project file (`file` is its whole text). */
export function bodyHashOf(file: Buffer | string): string {
  const hash = createHash('sha256');
  if (typeof file === 'string') hash.update(file.slice(file.indexOf('\n') + 1), 'utf-8');
  else hash.update(file.subarray(file.indexOf(0x0a) + 1));
  return hash.digest('hex');
}

/**
 * What the file written as `text` at `temporary` is, from the open file; undefined when it cannot
 * be looked at.
 */
export async function seenOf(temporary: string, text: string): Promise<Seen | undefined> {
  try {
    const handle = await open(temporary, 'r');
    try {
      const info = await handle.stat();
      return { size: info.size, modifiedMs: info.mtimeMs, bodyHash: bodyHashOf(text) };
    } finally {
      await handle.close();
    }
  } catch {
    return undefined;
  }
}

/** A file as a check found it; `bodyHash` null when its body was not looked at. */
export interface Checked {
  readonly size: number;
  readonly modifiedMs: number;
  readonly bodyHash: string | null;
}

/**
 * Whether the open file `handle`, as `info` describes it, is the one `expected` describes: the same
 * body with another time is the same.
 */
export async function isSameFile(
  expected: Checked,
  info: Stats,
  handle: FileHandle,
): Promise<boolean> {
  if (expected.size === info.size && expected.modifiedMs === info.mtimeMs) return true;
  if (expected.bodyHash === null || info.size > MAX_PROJECT_BYTES * 2) return false;
  return bodyHashOf(await readAll(handle, info.size)) === expected.bodyHash;
}

/** By project id. */
export class SeenFiles {
  readonly #seen = new Map<string, Seen>();
  readonly #changes = new Map<string, number>();

  get(id: string): Seen | undefined {
    return this.#seen.get(id);
  }

  /** What a write or a removal of the file `id` left; undefined forgets the file. */
  keep(id: string, seen: Seen | undefined): void {
    this.#changes.set(id, (this.#changes.get(id) ?? 0) + 1);
    this.#set(id, seen);
  }

  /**
   * A keeper for a read of the file `id` that starts now and may overlap a write: what it keeps is
   * dropped when a write or a removal kept something for `id` since, which may be of a newer file
   * than it read. Of overlapping reads, the one that ends last is kept.
   */
  keeperFrom(id: string): (seen: Seen | undefined) => void {
    const changes = this.#changes.get(id);
    return (seen) => {
      if (this.#changes.get(id) === changes) this.#set(id, seen);
    };
  }

  #set(id: string, seen: Seen | undefined): void {
    if (seen === undefined) this.#seen.delete(id);
    else this.#seen.set(id, seen);
  }

  /**
   * The open file `handle` of `id`, as `info` describes it, when it is as last seen; null when it
   * is not. A file this run has not seen counts as unchanged, with no body known.
   */
  async asSeen(id: string, info: Stats, handle: FileHandle): Promise<Checked | null> {
    const seen = this.#seen.get(id);
    const checked = { size: info.size, modifiedMs: info.mtimeMs, bodyHash: seen?.bodyHash ?? null };
    if (seen === undefined || (await isSameFile(seen, info, handle))) return checked;
    return null;
  }
}
