import { foldName } from '@ord/core';

/** Reported when loading a folder whose name differs from an already loaded one only in case. */
export const DUPLICATE_ID_MESSAGE = 'Another folder has the same name in a different case.';

/**
 * A map from library ids to values in which ids are compared like file names
 * on Windows and macOS: `Song` and `song` (or a decomposed and a composed
 * spelling of the same text) are one id. Each entry remembers the spelling it
 * was stored under, which is also the name of its folder on disk.
 */
export class IdMap<V> {
  private readonly entries = new Map<string, { id: string; value: V }>();

  get(id: string): V | undefined {
    return this.entries.get(foldName(id))?.value;
  }

  /** The entry for `id` together with the spelling it is stored under. */
  entry(id: string): { id: string; value: V } | undefined {
    return this.entries.get(foldName(id));
  }

  has(id: string): boolean {
    return this.entries.has(foldName(id));
  }

  /** Stores `value` under `id`, replacing any entry whose id differs only in case or normalisation. */
  set(id: string, value: V): void {
    this.entries.set(foldName(id), { id, value });
  }

  /** Removes the entry for `id` (in any case); false when there was none. */
  delete(id: string): boolean {
    return this.entries.delete(foldName(id));
  }

  clear(): void {
    this.entries.clear();
  }

  /** Every entry as `[id, value]`, ids in their stored spelling. */
  *[Symbol.iterator](): IterableIterator<[string, V]> {
    for (const { id, value } of this.entries.values()) yield [id, value];
  }
}
