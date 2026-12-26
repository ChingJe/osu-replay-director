/** What this run expects each project file to be: what it last read or wrote there, or no file. */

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
 * What the file written as `text` at `temporary` is, from the open file. When it cannot be looked
 * at, its size and time are NaN, which no file has: the next save compares the body.
 */
export async function seenOf(temporary: string, text: string): Promise<Seen> {
  const bodyHash = bodyHashOf(text);
  try {
    const handle = await open(temporary, 'r');
    try {
      const info = await handle.stat();
      return { size: info.size, modifiedMs: info.mtimeMs, bodyHash };
    } finally {
      await handle.close();
    }
  } catch {
    return { size: Number.NaN, modifiedMs: Number.NaN, bodyHash };
  }
}

/** A file as a look found it; `bodyHash` null when its body was not looked at. */
export interface Found {
  readonly size: number;
  readonly modifiedMs: number;
  readonly bodyHash: string | null;
}

interface Expected {
  /** Null: no file. */
  readonly seen: Seen | null;
  /**
   * The hashes of the bodies written since that were not answered as done: a write told as failed
   * may have replaced the file all the same (a lost reply of a network drive).
   */
  readonly tried: ReadonlySet<string>;
}

const NONE_TRIED: ReadonlySet<string> = new Set();

const hasSizeAndTimeOf = (last: Found | null, info: Stats): boolean =>
  last !== null && last.size === info.size && last.modifiedMs === info.mtimeMs;

/** Null when the open file is too large to be a project. */
async function readBodyHash(handle: FileHandle, info: Stats): Promise<string | null> {
  if (info.size > MAX_PROJECT_BYTES * 2) return null;
  return bodyHashOf(await readAll(handle, info.size));
}

/** By project id. A file this run has not read, written or found gone is not known: any will do. */
export class SeenFiles {
  readonly #expected = new Map<string, Expected>();
  readonly #changes = new Map<string, number>();

  #changed(id: string): void {
    this.#changes.set(id, (this.#changes.get(id) ?? 0) + 1);
  }

  /**
   * A keeper for a read of the file `id` that starts now and may overlap a write: what it keeps is
   * dropped when the file was, or may have been, written or removed since. Of overlapping reads,
   * the one that ends last is kept.
   */
  keeperFrom(id: string): (seen: Seen) => void {
    const changes = this.#changes.get(id);
    return (seen) => {
      if (this.#changes.get(id) !== changes) return;
      this.#expected.set(id, { seen, tried: NONE_TRIED });
    };
  }

  /** A write of `id` is about to put `bodyHash` there: until it is `written`, the file may be either. */
  tries(id: string, bodyHash: string): void {
    this.#changed(id);
    const expected = this.#expected.get(id);
    if (expected === undefined) return;
    this.#expected.set(id, { ...expected, tried: new Set([...expected.tried, bodyHash]) });
  }

  written(id: string, seen: Seen): void {
    this.#changed(id);
    this.#expected.set(id, { seen, tried: NONE_TRIED });
  }

  /** `seen` has another first line than the file it replaced, and the same body, whoever wrote that. */
  renamed(id: string, seen: Seen): void {
    const expected = this.#expected.get(id);
    if (expected !== undefined && expected.seen?.bodyHash !== seen.bodyHash) return;
    this.#expected.set(id, { seen, tried: NONE_TRIED });
  }

  /** This run took the file away. */
  gone(id: string): void {
    this.#changed(id);
    this.#expected.set(id, { seen: null, tried: NONE_TRIED });
  }

  /** There is no file where a new one is made; one that a try told as failed made may still come. */
  missed(id: string): void {
    this.#expected.set(id, { seen: null, tried: this.#expected.get(id)?.tried ?? NONE_TRIED });
  }

  hasTried(id: string, bodyHash: string | null): boolean {
    return bodyHash !== null && this.#expected.get(id)?.tried.has(bodyHash) === true;
  }

  /** The open file `handle` of `id`, as `info` describes it, when it is as expected; else null. */
  async look(id: string, info: Stats, handle: FileHandle): Promise<Found | null> {
    const expected = this.#expected.get(id);
    const found = { size: info.size, modifiedMs: info.mtimeMs };
    if (expected === undefined) return { ...found, bodyHash: null };
    const { seen } = expected;
    if (seen !== null && hasSizeAndTimeOf(seen, info)) return { ...found, bodyHash: seen.bodyHash };
    const bodyHash = await readBodyHash(handle, info);
    const own = bodyHash !== null && bodyHash === seen?.bodyHash;
    return own || this.hasTried(id, bodyHash) ? { ...found, bodyHash } : null;
  }

  /** Whether the open file is still what an earlier look `found` (null: no file), or a try since. */
  async isStill(
    id: string,
    found: Found | null,
    info: Stats,
    handle: FileHandle,
  ): Promise<boolean> {
    if (hasSizeAndTimeOf(found, info)) return true;
    const bodyHash = await readBodyHash(handle, info);
    return (bodyHash !== null && bodyHash === found?.bodyHash) || this.hasTried(id, bodyHash);
  }
}
