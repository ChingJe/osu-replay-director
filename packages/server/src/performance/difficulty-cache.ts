// A `pp.difficulty` result depends only on the beatmap's MD5, the mods with their settings and
// the calculator's version, so those are the whole key.
import type { AppliedMod, DifficultyPerformance } from '@ord/core';

/**
 * A mod's settings are sorted, since their order means nothing; the mods keep their order, since
 * it may mean something. Unequal keys may still mean equal inputs, which costs one computation.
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

  get(key: string, calculatorVersion: string | null): DifficultyPerformance | undefined {
    const result = this.#entries.get(key);
    if (result === undefined) return undefined;
    if (calculatorVersion === null || result.calculatorVersion !== calculatorVersion) {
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
