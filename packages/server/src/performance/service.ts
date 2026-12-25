// Star ratings and pp of the library, computed in the background by the .NET helper with osu!'s
// own calculators; the player's `pp.difficulty` and `pp.play` go to the helper directly.
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { findListed, ordUrl, parseLibraryId, readOsrHeader, replayUrl } from '@ord/core';
import type {
  BeatmapKey,
  BeatmapSetInfo,
  DifficultyPerformance,
  DifficultyPerformanceRequest,
  LibraryKind,
  PerformanceProgress,
  PlayPerformance,
  PlayPerformanceRequest,
  ReplayInfo,
} from '@ord/core';
import { OrdError } from '../errors.ts';
import type { HelperClient } from '../helper/client.ts';
import { HelperError } from '../helper/client.ts';
import type { HelperRequestOptions } from '../helper/pp-requests.ts';
import type { PpScore } from '../helper/protocol.ts';
import { DEFAULT_DIFFICULTY_CACHE_ENTRIES } from '../model/limits.ts';
import { readReplayFile } from '../model/replay-file.ts';
import { computeAlone, computeBatch, probeHelper } from './batches.ts';
import type { BatchAnswer, BatchOutcome, HelperWork, ItemFailure } from './batches.ts';
import { PerformanceCache } from './cache.ts';
import { DifficultyCache, difficultyKey } from './difficulty-cache.ts';
import { isUnfinishedPlay, scoreInput } from './inputs.ts';
import { PhaseReporter } from './reporter.ts';

export type PerformanceHelper = Pick<
  HelperClient,
  'ppInfo' | 'ppStars' | 'ppScores' | 'ppDifficulty' | 'ppPlay'
>;

export interface PerformanceLists {
  listBeatmapSets(): Promise<BeatmapSetInfo[]>;
  listReplays(): Promise<ReplayInfo[]>;
}

export interface PerformanceOptions {
  helper: PerformanceHelper;
  cacheFile: string;
  /** The file an `ord://` URL names, or null when there is none (see `resolveOrdUrl`). */
  resolveFile(url: string): Promise<string | null>;
  onProgress?: (progress: PerformanceProgress) => void;
  onChange?: (kinds: LibraryKind[]) => void;
  /** Receives problems worth logging; they may name files and stay on this machine. */
  log?: (message: string, error?: unknown) => void;
  now?: () => number;
  /**
   * Items per helper request (8): the helper answers one request at a time and does not stop
   * one, so this bounds how long the player's request waits behind a batch (about 0.15 s of star
   * ratings; 32 made it about 0.6 s with no gain in speed).
   */
  batchSize?: number;
  maxReplayBytes?: number;
  difficultyCacheEntries?: number;
}

interface DifficultyEntry {
  /** The sets listing it (the listed id first, then `alsoIn`); the file is in each of them. */
  setIds: string[];
  filename: string;
  objectCount: number;
}

interface Phase<E, I extends { file: string }, V> {
  name: PerformanceProgress['phase'];
  entries: readonly E[];
  calculatorVersion: string;
  /** Entries that the answer leaves out are not computed now. */
  prepare(entries: readonly E[]): Promise<I[]>;
  ask(items: readonly I[], options: HelperRequestOptions): Promise<BatchAnswer<V>>;
  describe(item: I): string;
  /** Null when the value cannot be computed. */
  keep(item: I, value: V | null): void;
}

export function performanceCacheFile(cacheDir: string): string {
  return path.join(cacheDir, 'performance', 'values.json');
}

const DEFAULT_BATCH_SIZE = 8;
// The same as the import limit, `DEFAULT_IMPORT_LIMITS.maxReplayBytes`.
const DEFAULT_MAX_REPLAY_BYTES = 32 * 1024 * 1024;
const SAVE_INTERVAL_MS = 30_000;

const HELPER_UNAVAILABLE_MESSAGE =
  'The helper program that computes star ratings and pp is missing or does not work.';

/**
 * The error the page gets for a failed `pp.difficulty` or `pp.play`; helper messages are not
 * passed on (they are for logs).
 */
function toOrdError(error: unknown): unknown {
  if (!(error instanceof HelperError)) return error;
  switch (error.code) {
    case 'UNAVAILABLE':
    case 'EXITED':
      return new OrdError('HELPER_UNAVAILABLE', HELPER_UNAVAILABLE_MESSAGE, error);
    case 'NOT_FOUND':
      return new OrdError('NOT_FOUND', 'The beatmap file was not found.', error);
    case 'INVALID_BEATMAP':
      return new OrdError('INTERNAL', 'The beatmap file cannot be read.', error);
    case 'BAD_REQUEST':
      return new OrdError('BAD_REQUEST', 'The mods or judgements do not fit this beatmap.', error);
    default:
      return new OrdError('INTERNAL', 'Computing the pp failed.', error);
  }
}

export class PerformanceService {
  readonly #options: PerformanceOptions;
  readonly #cache: PerformanceCache;
  readonly #loaded: Promise<void>;
  readonly #now: () => number;
  readonly #difficulties: DifficultyCache;
  readonly #inFlight = new Map<string, Promise<DifficultyPerformance>>();
  /** The calculator's version as the helper last said it; null until it has. */
  #calculatorVersion: string | null = null;
  #abort = new AbortController();
  #lists: PerformanceLists | null = null;
  #running: Promise<void> | null = null;
  #again = false;
  #closed = false;
  /** How many {@link pause} calls are not resumed yet; nothing is computed while any is. */
  #paused = 0;
  #helperProblemLogged = false;
  #lastSave = Number.NEGATIVE_INFINITY;

  constructor(options: PerformanceOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
    this.#cache = new PerformanceCache(options.cacheFile);
    this.#difficulties = new DifficultyCache(
      options.difficultyCacheEntries ?? DEFAULT_DIFFICULTY_CACHE_ENTRIES,
    );
    this.#loaded = this.#cache.load();
  }

  attach(lists: PerformanceLists): void {
    this.#lists = lists;
  }

  async annotateBeatmapSets(sets: readonly BeatmapSetInfo[]): Promise<BeatmapSetInfo[]> {
    await this.#loaded;
    return sets.map((set) => ({
      ...set,
      difficulties: set.difficulties.map((difficulty) => ({
        ...difficulty,
        starRating: this.#cache.stars(difficulty.md5)?.starRating ?? null,
      })),
    }));
  }

  async annotateReplays(replays: readonly ReplayInfo[]): Promise<ReplayInfo[]> {
    await this.#loaded;
    return replays.map((replay) => {
      const key = contentKey(replay.id);
      const value = key === null ? undefined : this.#cache.score(key);
      return { ...replay, starRating: value?.starRating ?? null, pp: value?.pp ?? null };
    });
  }

  update(): void {
    if (this.#closed) return;
    this.#again = true;
    if (this.#paused === 0) this.#running ??= this.#loop();
  }

  /**
   * Stops the background computation until the function this resolves to is called (a library
   * move runs meanwhile, during which the library's files come and go). The helper request in
   * flight, if any, is aborted and its answer dropped; it is sent again on resume.
   */
  async pause(): Promise<() => void> {
    this.#paused++;
    if (this.#running !== null) this.#again = true;
    this.#abort.abort();
    await this.idle();
    if (!this.#closed) this.#abort = new AbortController();
    let resumed = false;
    return () => {
      if (resumed) return;
      resumed = true;
      this.#paused--;
      if (this.#paused === 0 && this.#again && !this.#closed) this.#running ??= this.#loop();
    };
  }

  async idle(): Promise<void> {
    while (this.#running !== null) await this.#running;
  }

  async close(): Promise<void> {
    this.#closed = true;
    this.#abort.abort();
    await this.idle();
    await this.#save(true);
  }

  async difficulty(request: DifficultyPerformanceRequest): Promise<DifficultyPerformance> {
    const key = difficultyKey(request.beatmap.md5, request.mods);
    const kept = this.#difficulties.get(key, this.#calculatorVersion);
    if (kept !== undefined) {
      // As without the cache: a beatmap that left the library is not found.
      if (!(await this.#isListed(request.beatmap))) {
        throw new OrdError('NOT_FOUND', 'The beatmap was not found.');
      }
      return kept;
    }
    let running = this.#inFlight.get(key);
    if (running === undefined) {
      running = this.#computeDifficulty(request, key).finally(() => this.#inFlight.delete(key));
      this.#inFlight.set(key, running);
    }
    return running;
  }

  async #isListed(key: BeatmapKey): Promise<boolean> {
    const set = findListed((await this.#lists?.listBeatmapSets()) ?? [], key.setId);
    return set?.difficulties.some((item) => item.md5 === key.md5) ?? false;
  }

  async #computeDifficulty(
    request: DifficultyPerformanceRequest,
    key: string,
  ): Promise<DifficultyPerformance> {
    const { file, objectCount } = await this.#beatmapFileOf(request.beatmap);
    try {
      const result = await this.#options.helper.ppDifficulty(
        { path: file, mods: request.mods },
        { objectCount },
      );
      this.#calculatorVersion = result.calculatorVersion;
      this.#difficulties.set(key, result);
      return result;
    } catch (error) {
      throw toOrdError(error);
    }
  }

  async play(request: PlayPerformanceRequest): Promise<PlayPerformance> {
    const { file, objectCount } = await this.#beatmapFileOf(request.beatmap);
    try {
      return await this.#options.helper.ppPlay(
        { path: file, mods: request.mods, snapshots: request.snapshots },
        { objectCount },
      );
    } catch (error) {
      throw toOrdError(error);
    }
  }

  async #loop(): Promise<void> {
    while (this.#again && !this.#stopping()) {
      this.#again = false;
      try {
        await this.#pass();
      } catch (error) {
        this.#log('Computing star ratings and pp failed', error);
      }
    }
    this.#running = null;
  }

  async #pass(): Promise<void> {
    const lists = this.#lists;
    if (lists === null) return;
    await this.#loaded;
    let version: string;
    try {
      version = (
        await this.#options.helper.ppInfo({ signal: this.#abort.signal, background: true })
      ).calculatorVersion;
    } catch (error) {
      this.#helperFailed(error);
      return;
    }
    this.#calculatorVersion = version;
    if (this.#cache.useVersion(version)) this.#options.onChange?.(['songs', 'replays']);
    const difficulties = difficultyEntries(await lists.listBeatmapSets());
    if (!(await this.#computeStars(difficulties, version))) return;
    const replays = await lists.listReplays();
    await this.#computeScores(replays, difficulties, version);
    await this.#save(true);
  }

  /** Computes the missing star ratings; false when the phase ended early. */
  async #computeStars(
    difficulties: Map<string, DifficultyEntry>,
    version: string,
  ): Promise<boolean> {
    const pending = [...difficulties].filter(([md5]) => this.#cache.stars(md5) === undefined);
    // osu!.db can list difficulties whose files are gone: counted, and logged once per run.
    let missing = 0;
    const completed = await this.#phase({
      name: 'difficulties',
      entries: pending,
      calculatorVersion: version,
      prepare: async (entries) => {
        const items = await Promise.all(
          entries.map(async ([md5, entry]) => ({ md5, file: await this.#fileOf(entry) })),
        );
        const found = items.filter(
          (item): item is { md5: string; file: string } => item.file !== null,
        );
        missing += items.length - found.length;
        return found;
      },
      ask: (items, options) =>
        this.#options.helper.ppStars(
          { beatmaps: items.map((item) => ({ path: item.file, mods: [] })) },
          options,
        ),
      describe: ({ md5 }) => `The star rating of ${md5}`,
      keep: ({ md5 }, value) =>
        this.#cache.setStars(
          md5,
          value && { starRating: value.starRating, maxCombo: value.maxCombo },
        ),
    });
    if (missing > 0) this.#log(`${missing} beatmap files were not found; tried again next time`);
    return completed;
  }

  async #computeScores(
    replays: readonly ReplayInfo[],
    difficulties: Map<string, DifficultyEntry>,
    version: string,
  ): Promise<void> {
    const pending = new Map<string, { replay: ReplayInfo; entry: DifficultyEntry }>();
    for (const replay of replays) {
      const key = contentKey(replay.id);
      const md5 = replay.beatmapMd5;
      const entry = md5 === null ? undefined : difficulties.get(md5);
      if (key === null || md5 === null || entry === undefined) continue;
      if (this.#cache.score(key) !== undefined || !this.#cache.stars(md5)) continue;
      pending.set(key, { replay, entry });
    }
    await this.#phase({
      name: 'replays',
      entries: [...pending],
      calculatorVersion: version,
      prepare: async (entries) => {
        const items = await Promise.all(
          entries.map(async ([key, { replay, entry }]) => {
            const score = await this.#scoreInput(replay, entry);
            if (score === 'none') this.#cache.setScore(key, null);
            if (score === null || score === 'none') return null;
            return { key, replay, entry, score, file: score.path };
          }),
        );
        return items.filter((item) => item !== null);
      },
      ask: (items, options) =>
        this.#options.helper.ppScores({ scores: items.map((item) => item.score) }, options),
      describe: ({ replay }) => `The pp of replay ${replay.id}`,
      keep: ({ key, replay, entry }, value) => {
        const unfinished = isUnfinishedPlay(replay, entry.objectCount);
        this.#cache.setScore(
          key,
          value && { starRating: value.starRating, pp: unfinished ? null : value.pp },
        );
      },
    });
  }

  /**
   * What a batch leaves open may take the helper's whole time limit, so it is asked for at the end.
   * False when the phase ended early: the helper stopped working, another version of it answered,
   * or the computation is to stop.
   */
  async #phase<E, I extends { file: string }, V>(phase: Phase<E, I, V>): Promise<boolean> {
    const { entries } = phase;
    if (entries.length === 0) return true;
    const reporter = this.#reporter(phase.name, entries.length);
    const batchSize = this.#options.batchSize ?? DEFAULT_BATCH_SIZE;
    const open: I[] = [];
    /** The work of a request before which `done` entries were finished. */
    const work = (done: number): HelperWork<I, V> => ({
      calculatorVersion: phase.calculatorVersion,
      ask: (items) =>
        phase.ask(
          items,
          this.#batchOptions((count) => reporter.progress(done + count)),
        ),
      probe: () => this.#probe(),
    });
    try {
      for (let start = 0; start < entries.length; start += batchSize) {
        if (this.#stopping()) return false;
        const batch = entries.slice(start, start + batchSize);
        const items = await phase.prepare(batch);
        const skipped = batch.length - items.length;
        const outcomes =
          items.length === 0 ? [] : await computeBatch(work(start + skipped - open.length), items);
        if (!this.#goesOn(outcomes)) return false;
        open.push(...items.filter((_, index) => outcomes[index] === 'open'));
        reporter.progress(start + batch.length - open.length);
        await this.#keep(phase, reporter, items, outcomes);
      }
      for (const [index, item] of open.entries()) {
        if (this.#stopping()) return false;
        const done = entries.length - open.length + index;
        const outcome = await computeAlone(work(done), item);
        const outcomes = outcome && [outcome];
        if (!this.#goesOn(outcomes)) return false;
        reporter.progress(done + 1);
        await this.#keep(phase, reporter, [item], outcomes);
      }
      return !this.#stopping();
    } catch (error) {
      this.#helperFailed(error);
      return false;
    } finally {
      reporter.finish();
    }
  }

  /** Whether a phase goes on with the outcomes it got (null: from another calculator). */
  #goesOn<T>(outcomes: T[] | null): outcomes is T[] {
    // Paused while the answer came: it may have read files a move is taking away.
    if (this.#stopping()) return false;
    if (outcomes === null) this.#again = true;
    return outcomes !== null;
  }

  /** Keeps the values of the items that have an outcome; one that failed for good has null. */
  async #keep<E, I extends { file: string }, V>(
    phase: Phase<E, I, V>,
    reporter: PhaseReporter,
    items: readonly I[],
    outcomes: readonly BatchOutcome<V>[],
  ): Promise<void> {
    let added = false;
    for (const [index, item] of items.entries()) {
      const outcome = outcomes[index]!;
      if (outcome === 'open') continue;
      if (outcome.ok) {
        phase.keep(item, outcome);
        added = true;
        continue;
      }
      // A file that is gone by now was removed or moved while the helper read it (a delete, or a
      // library move), which says nothing about the beatmap: it is tried again.
      const remembered = outcome.lasting && (await isFile(item.file));
      if (remembered) phase.keep(item, null);
      this.#logFailure(phase.describe(item), outcome, remembered);
    }
    if (added) reporter.added();
    await this.#save(false);
  }

  /**
   * What `pp.scores` needs for a replay: null when its files cannot be read now (tried again
   * next time), 'none' when it can never be computed (a lazer replay without its statistics).
   */
  async #scoreInput(replay: ReplayInfo, entry: DifficultyEntry): Promise<PpScore | 'none' | null> {
    const file = await this.#fileOf(entry);
    if (file === null) return null;
    if (replay.client === 'stable') return scoreInput(replay, file, null);
    // A lazer replay's header holds approximate counts; the statistics are in its score data.
    const replayFile = await this.#firstFile(
      [replay.id, ...(replay.alsoIn ?? [])].map((id) => replayUrl(id)),
    );
    if (replayFile === null) return null;
    try {
      const bytes = await readReplayFile(replayFile, this.#maxReplayBytes());
      const { lazer } = readOsrHeader(bytes);
      return lazer === null ? 'none' : scoreInput(replay, file, lazer);
    } catch (error) {
      this.#log(`Replay ${replay.id} could not be read`, error);
      return null;
    }
  }

  async #beatmapFileOf(key: BeatmapKey): Promise<{ file: string; objectCount: number }> {
    const lists = this.#lists;
    if (lists !== null) {
      const sets = await lists.listBeatmapSets();
      const set = findListed(sets, key.setId);
      const difficulty = set?.difficulties.find((item) => item.md5 === key.md5);
      if (set && difficulty) {
        const setIds = [key.setId, set.id, ...(set.alsoIn ?? [])];
        const file = await this.#fileOf({
          setIds: [...new Set(setIds)],
          filename: difficulty.filename,
          objectCount: difficulty.objectCount,
        });
        if (file !== null) return { file, objectCount: difficulty.objectCount };
      }
    }
    throw new OrdError('NOT_FOUND', 'The beatmap was not found.');
  }

  #fileOf(entry: DifficultyEntry): Promise<string | null> {
    return this.#firstFile(entry.setIds.map((setId) => ordUrl('songs', setId, entry.filename)));
  }

  async #firstFile(urls: readonly string[]): Promise<string | null> {
    for (const url of urls) {
      const file = await this.#options.resolveFile(url);
      if (file !== null) return file;
    }
    return null;
  }

  /**
   * How a batch is asked for. An extreme beatmap can end the helper; that is no reason to stop
   * using it, since the batch goes on without the beatmap (see `computeBatch`).
   */
  #batchOptions(onDone: (done: number) => void): HelperRequestOptions {
    return {
      signal: this.#abort.signal,
      background: true,
      inputMayCrash: true,
      onProgress: (update) => onDone(update.done),
    };
  }

  #probe(): Promise<void> {
    return probeHelper(this.#options.helper, path.dirname(this.#options.cacheFile), {
      signal: this.#abort.signal,
      background: true,
    });
  }

  #reporter(phase: PerformanceProgress['phase'], total: number): PhaseReporter {
    return new PhaseReporter(phase, total, {
      onProgress: (progress) => this.#options.onProgress?.(progress),
      onChange: (kinds) => this.#options.onChange?.(kinds),
      now: this.#now,
    });
  }

  #helperFailed(error: unknown): void {
    if (this.#stopping()) return;
    // A missing helper is logged once, not at every update.
    const unavailable = error instanceof HelperError && error.code === 'UNAVAILABLE';
    if (unavailable && this.#helperProblemLogged) return;
    this.#helperProblemLogged = unavailable;
    this.#log('Star ratings and pp cannot be computed now', error);
  }

  async #save(force: boolean): Promise<void> {
    const now = this.#now();
    if (!force && now - this.#lastSave < SAVE_INTERVAL_MS) return;
    this.#lastSave = now;
    try {
      await this.#cache.save();
    } catch (error) {
      this.#log('The computed star ratings and pp could not be saved', error);
    }
  }

  #maxReplayBytes(): number {
    return this.#options.maxReplayBytes ?? DEFAULT_MAX_REPLAY_BYTES;
  }

  #stopping(): boolean {
    return this.#closed || this.#paused > 0;
  }

  #logFailure(what: string, { error }: ItemFailure, remembered: boolean): void {
    if (error.code === 'INVALID_BEATMAP' && remembered) return;
    this.#log(`${what} could not be computed: ${error.message}`);
  }

  #log(message: string, error?: unknown): void {
    try {
      this.#options.log?.(message, error);
    } catch {}
  }
}

function difficultyEntries(sets: readonly BeatmapSetInfo[]): Map<string, DifficultyEntry> {
  const entries = new Map<string, DifficultyEntry>();
  for (const set of sets) {
    for (const difficulty of set.difficulties) {
      if (entries.has(difficulty.md5)) continue;
      entries.set(difficulty.md5, {
        setIds: [set.id, ...(set.alsoIn ?? [])],
        filename: difficulty.filename,
        objectCount: difficulty.objectCount,
      });
    }
  }
  return entries;
}

/** A replay's id without its source: the start of its file's SHA-256, the same in every source. */
function contentKey(libraryId: string): string | null {
  return parseLibraryId(libraryId)?.id ?? null;
}

async function isFile(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}
