/**
 * The `pp.difficulty` results kept in memory, so that asking again for the same beatmap under the
 * same mods (the detail panel, then the player) does not wait for the helper again. A result is
 * a pure function of the beatmap's file (named by its MD5), the mods with their settings, and the
 * calculator's version, so those are the whole key; a result of another version is never given
 * out (see {@link DifficultyCache.get}).
 */
import type { AppliedMod, DifficultyPerformance } from '@ord/core';

/**
 * The key of a request: the beatmap's MD5 and the mods in the order given (acronyms in upper case), with their settings
 * in name order (the order of a mod's settings means nothing, that of the mods is not assumed
 * to). Equal keys always mean equal inputs; unequal keys may still mean equal inputs, which only
 * costs a second computation.
 */
export function difficultyKey(md5: string, mods: readonly AppliedMod[]): string {
  const mine = mods.map((mod) => [
    mod.acronym.toUpperCase(),
    Object.entries(mod.settings ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  ]);
  return JSON.stringify([md5.toLowerCase(), mine]);
}

export class DifficultyCache {
  readonly #limit: number;
  /** Least recently used first (a Map iterates in insertion order). */
  readonly #entries = new Map<string, DifficultyPerformance>();

  /** `limit` results at most; 0 keeps none. */
  constructor(limit: number) {
    this.#limit = Math.max(0, Math.floor(limit));
  }

  get size(): number {
    return this.#entries.size;
  }

  /** The result for `key`, if it was computed by `calculatorVersion`. */
  get(key: string, calculatorVersion: string | null): DifficultyPerformance | undefined {
    const result = this.#entries.get(key);
    if (result === undefined) return undefined;
    if (calculatorVersion === null || result.calculatorVersion !== calculatorVersion) {
      // Another calculator (the helper was replaced): this result is not valid any more.
      this.#entries.delete(key);
      return undefined;
    }
    this.#entries.delete(key);
    this.#entries.set(key, result);
    return result;
  }

  set(key: string, result: DifficultyPerformance): void {
    if (this.#limit === 0) return;
    this.#entries.delete(key);
    this.#entries.set(key, result);
    while (this.#entries.size > this.#limit) {
      const oldest = this.#entries.keys().next();
      if (oldest.done) break;
      this.#entries.delete(oldest.value);
    }
  }
}
