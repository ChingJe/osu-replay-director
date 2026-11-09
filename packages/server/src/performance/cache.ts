/**
 * The computed star ratings and pp, kept in the cache folder so that they are computed once:
 * star ratings by the MD5 of the `.osu` file, replays by their content (the id after the source,
 * the same in every source). Everything is stored under the calculator's version; values of
 * another version are dropped, since osu!'s formulas change between versions.
 *
 * The file is a cache: anything unreadable in it is ignored and computed again.
 */
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { isFiniteNumber, isRecord } from '../fs/json-guards.ts';

/**
 * Raised when the meaning of the stored values changes; older files are then ignored. 2: lazer
 * replays' pp against their own maximum statistics. 3: beatmaps before format v5 read as
 * osu!'s difficulty calculation reads them.
 */
const CACHE_FORMAT = 3;

export interface StarsValue {
  starRating: number;
  maxCombo: number;
}

export interface ScoreValue {
  starRating: number;
  /** Null for a play that ended early (osu! gives it no pp). */
  pp: number | null;
}

interface CacheFile {
  format: typeof CACHE_FORMAT;
  calculatorVersion: string;
  /** MD5 → [star rating, max combo], or null when the beatmap cannot be computed. */
  stars: Record<string, [number, number] | null>;
  /** Replay content id → [star rating, pp or null], or null when the play cannot be computed. */
  scores: Record<string, [number, number | null] | null>;
}

export class PerformanceCache {
  readonly #file: string;
  #version: string | null = null;
  readonly #stars = new Map<string, StarsValue | null>();
  readonly #scores = new Map<string, ScoreValue | null>();
  #dirty = false;

  constructor(file: string) {
    this.#file = file;
  }

  /** The calculator version of the stored values; null when there are none. */
  get calculatorVersion(): string | null {
    return this.#version;
  }

  /** Reads the file; a missing or unreadable one leaves the cache empty. */
  async load(): Promise<void> {
    let data: unknown;
    try {
      data = JSON.parse(await readFile(this.#file, 'utf8'));
    } catch {
      return;
    }
    if (!isRecord(data) || data.format !== CACHE_FORMAT) return;
    if (typeof data.calculatorVersion !== 'string') return;
    this.#version = data.calculatorVersion;
    if (isRecord(data.stars)) {
      for (const [md5, value] of Object.entries(data.stars)) {
        if (value === null) this.#stars.set(md5, null);
        else if (isPair(value) && isFiniteNumber(value[1])) {
          this.#stars.set(md5, { starRating: value[0], maxCombo: value[1] });
        }
      }
    }
    if (isRecord(data.scores)) {
      for (const [key, value] of Object.entries(data.scores)) {
        if (value === null) this.#scores.set(key, null);
        else if (isPair(value) && (value[1] === null || isFiniteNumber(value[1]))) {
          this.#scores.set(key, { starRating: value[0], pp: value[1] });
        }
      }
    }
  }

  /**
   * Makes `version` the cache's calculator version, dropping every value of another version.
   * Returns whether values were dropped.
   */
  useVersion(version: string): boolean {
    if (this.#version === version) return false;
    const hadValues = this.#stars.size > 0 || this.#scores.size > 0;
    this.#version = version;
    this.#stars.clear();
    this.#scores.clear();
    this.#dirty = true;
    return hadValues;
  }

  /** The star rating of the `.osu` file with this MD5: undefined when not computed, null when it cannot be. */
  stars(md5: string): StarsValue | null | undefined {
    return this.#stars.get(md5);
  }

  setStars(md5: string, value: StarsValue | null): void {
    this.#stars.set(md5, value);
    this.#dirty = true;
  }

  /** The values of the replay with this content id; undefined when not computed, null when they cannot be. */
  score(key: string): ScoreValue | null | undefined {
    return this.#scores.get(key);
  }

  setScore(key: string, value: ScoreValue | null): void {
    this.#scores.set(key, value);
    this.#dirty = true;
  }

  /** Writes the file when something changed since the last save. */
  async save(): Promise<void> {
    if (!this.#dirty || this.#version === null) return;
    this.#dirty = false;
    const file: CacheFile = {
      format: CACHE_FORMAT,
      calculatorVersion: this.#version,
      stars: Object.fromEntries(
        [...this.#stars].map(([md5, value]) => [md5, value && [value.starRating, value.maxCombo]]),
      ),
      scores: Object.fromEntries(
        [...this.#scores].map(([key, value]) => [key, value && [value.starRating, value.pp]]),
      ),
    };
    try {
      await mkdir(path.dirname(this.#file), { recursive: true });
      await writeFileAtomic(this.#file, JSON.stringify(file));
    } catch (error) {
      this.#dirty = true;
      throw error;
    }
  }
}

function isPair(value: unknown): value is [number, unknown] {
  return Array.isArray(value) && value.length === 2 && isFiniteNumber(value[0]);
}
