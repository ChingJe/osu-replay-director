/**
 * Star ratings and pp of the library, computed by the .NET helper with osu!'s own calculators.
 *
 * In the background (after `update`, which the application calls once the library is open and
 * whenever a scan or an import changed it), every difficulty's star rating with no mods is
 * computed, then every replay's star rating under its mods and its pp; the values are kept in
 * the cache folder (see `cache.ts`) and added to the lists when they are listed. The player's
 * `pp.difficulty` and `pp.play` go to the helper directly.
 *
 * Without the helper nothing is computed and the values stay null; the next `update` tries
 * again.
 */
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
import { computeBatch, probeHelper } from './batches.ts';
import type { ItemFailure, ItemOutcome } from './batches.ts';
import { PerformanceCache } from './cache.ts';
import { DifficultyCache, difficultyKey } from './difficulty-cache.ts';
import type { StarsValue } from './cache.ts';
import { isUnfinishedPlay, scoreInput } from './inputs.ts';
import { PhaseReporter } from './reporter.ts';

/** The helper's methods the service uses. */
export type PerformanceHelper = Pick<
  HelperClient,
  'ppInfo' | 'ppStars' | 'ppScores' | 'ppDifficulty' | 'ppPlay'
>;

/** The library's lists without the computed values (the library hands them over, see `attach`). */
export interface PerformanceLists {
  listBeatmapSets(): Promise<BeatmapSetInfo[]>;
  listReplays(): Promise<ReplayInfo[]>;
}

export interface PerformanceOptions {
  helper: PerformanceHelper;
  /** Where the computed values are kept (a file in the cache folder). */
  cacheFile: string;
  /** The file an `ord://` URL names, or null when there is none (see `resolveOrdUrl`). */
  resolveFile(url: string): Promise<string | null>;
  onProgress?: (progress: PerformanceProgress) => void;
  /** The lists of these kinds have new values (see `PerformanceProgress` for the pacing). */
  onChange?: (kinds: LibraryKind[]) => void;
  /** Receives problems worth logging; they may name files and stay on this machine. */
  log?: (message: string, error?: unknown) => void;
  /** The clock that paces the events, for tests. */
  now?: () => number;
  /**
   * Items per helper request (8): the helper answers one request at a time and does not stop
   * one, so this bounds how long the player's request waits behind a batch (about 0.15 s of star
   * ratings; 32 made it about 0.6 s with no gain in speed).
   */
  batchSize?: number;
  /** Larger replay files are not read (32 MB, as imports). */
  maxReplayBytes?: number;
  /** How many `pp.difficulty` results are kept in memory (see `DEFAULT_DIFFICULTY_CACHE_ENTRIES`). */
  difficultyCacheEntries?: number;
}

/** A difficulty of the library: where its `.osu` file is, and how many objects it has. */
interface DifficultyEntry {
  /** The sets listing it (the listed id first, then `alsoIn`); the file is in each of them. */
  setIds: string[];
  filename: string;
  objectCount: number;
}

/** Where the application keeps the computed values: a file in its cache folder (see `resolveCacheDir`). */
export function performanceCacheFile(cacheDir: string): string {
  return path.join(cacheDir, 'performance', 'values.json');
}

const DEFAULT_BATCH_SIZE = 8;
const DEFAULT_MAX_REPLAY_BYTES = 32 * 1024 * 1024;
/** The cache file is written at most this often during a phase (and at the end of each). */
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
  /** The `pp.difficulty` results of this run, by request (see `difficultyKey`). */
  readonly #difficulties: DifficultyCache;
  /** The requests of `pp.difficulty` being computed, so that equal ones share the answer. */
  readonly #inFlight = new Map<string, Promise<DifficultyPerformance>>();
  /** The calculator's version as the helper last said it; null until it has. */
  #calculatorVersion: string | null = null;
  /** Ends the helper request in flight: on close, and on pause (see {@link pause}). */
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

  /** Connects the service to the library's lists (the library does this when it opens). */
  attach(lists: PerformanceLists): void {
    this.#lists = lists;
  }

  /** The sets with each difficulty's computed star rating (null when there is none yet). */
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

  /** The replays with their computed star rating and pp (null when there are none yet). */
  async annotateReplays(replays: readonly ReplayInfo[]): Promise<ReplayInfo[]> {
    await this.#loaded;
    return replays.map((replay) => {
      const key = contentKey(replay.id);
      const value = key === null ? undefined : this.#cache.score(key);
      return { ...replay, starRating: value?.starRating ?? null, pp: value?.pp ?? null };
    });
  }

  /**
   * Computes what is missing, in the background: now, or after the computation that runs (the
   * library changed while it ran). Never fails; problems are logged.
   */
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

  /** Resolves when no computation runs (for tests and shutdown). */
  async idle(): Promise<void> {
    while (this.#running !== null) await this.#running;
  }

  /** Stops the background computation and saves what was computed. */
  async close(): Promise<void> {
    this.#closed = true;
    this.#abort.abort();
    await this.idle();
    await this.#save(true);
  }

  /**
   * `pp.difficulty`: NOT_FOUND for a difficulty not in the library, HELPER_UNAVAILABLE. Answers
   * from the results kept in memory when the same beatmap was asked for under the same mods
   * (and the calculator is the same one); the player's request goes ahead of the background
   * computation either way.
   */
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

  /** `pp.play`: errors as {@link difficulty}; BAD_REQUEST for snapshots beyond the beatmap. */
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

  // ---- The background computation -------------------------------------------------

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

  /** Computes the missing star ratings; false when the helper stopped working. */
  async #computeStars(
    difficulties: Map<string, DifficultyEntry>,
    version: string,
  ): Promise<boolean> {
    const pending = [...difficulties].filter(([md5]) => this.#cache.stars(md5) === undefined);
    if (pending.length === 0) return true;
    const reporter = this.#reporter('difficulties', pending.length);
    const batchSize = this.#options.batchSize ?? DEFAULT_BATCH_SIZE;
    // osu!.db can list difficulties whose files are gone: counted, and logged once per run.
    let missing = 0;
    for (let start = 0; start < pending.length; start += batchSize) {
      if (this.#stopping()) break;
      const batch = await Promise.all(
        pending.slice(start, start + batchSize).map(async ([md5, entry]) => ({
          md5,
          file: await this.#fileOf(entry),
        })),
      );
      const found = batch.filter(
        (item): item is { md5: string; file: string } => item.file !== null,
      );
      const skipped = batch.length - found.length;
      missing += skipped;
      let outcomes: ItemOutcome<StarsValue>[] | null = [];
      if (found.length > 0) {
        try {
          outcomes = await computeBatch({
            items: found,
            calculatorVersion: version,
            ask: (items) =>
              this.#options.helper.ppStars(
                { beatmaps: items.map((item) => ({ path: item.file, mods: [] })) },
                this.#batchOptions((done) => reporter.progress(start + skipped + done)),
              ),
            probe: () => this.#probe(),
          });
        } catch (error) {
          reporter.finish();
          this.#helperFailed(error);
          return false;
        }
        // Paused while the answer came: it may have read files a move is taking away.
        if (this.#stopping()) {
          reporter.finish();
          return false;
        }
        if (outcomes === null) {
          // Another helper answered (it was updated and restarted): start over with its version.
          reporter.finish();
          this.#again = true;
          return false;
        }
      }
      let added = false;
      const gone = await this.#vanished(found, outcomes);
      outcomes.forEach((outcome, index) => {
        const { md5 } = found[index]!;
        if (outcome.ok) {
          const { starRating, maxCombo } = outcome;
          this.#cache.setStars(md5, { starRating, maxCombo });
          added = true;
          return;
        }
        const remembered = outcome.lasting && !gone.has(index);
        if (remembered) this.#cache.setStars(md5, null);
        this.#logFailure(`The star rating of ${md5}`, outcome, remembered);
      });
      reporter.progress(start + batch.length);
      if (added) reporter.added();
      await this.#save(false);
    }
    reporter.finish();
    if (missing > 0) this.#log(`${missing} beatmap files were not found; tried again next time`);
    return !this.#stopping();
  }

  /** Computes the missing values of the replays whose beatmap has a star rating. */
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
    if (pending.size === 0) return;
    const reporter = this.#reporter('replays', pending.size);
    const items = [...pending];
    const batchSize = this.#options.batchSize ?? DEFAULT_BATCH_SIZE;
    for (let start = 0; start < items.length; start += batchSize) {
      if (this.#stopping()) break;
      const batch = await Promise.all(
        items.slice(start, start + batchSize).map(async ([key, { replay, entry }]) => ({
          key,
          replay,
          entry,
          input: await this.#scoreInput(replay, entry),
        })),
      );
      const ready = batch.filter((item) => item.input !== null && item.input !== 'none');
      for (const item of batch) {
        if (item.input === 'none') this.#cache.setScore(item.key, null);
      }
      const skipped = batch.length - ready.length;
      let outcomes: ItemOutcome<{ starRating: number; pp: number }>[] | null = [];
      if (ready.length > 0) {
        try {
          outcomes = await computeBatch({
            items: ready,
            calculatorVersion: version,
            ask: (items) =>
              this.#options.helper.ppScores(
                { scores: items.map((item) => item.input as PpScore) },
                this.#batchOptions((done) => reporter.progress(start + skipped + done)),
              ),
            probe: () => this.#probe(),
          });
        } catch (error) {
          reporter.finish();
          this.#helperFailed(error);
          return;
        }
        if (this.#stopping()) {
          reporter.finish();
          return;
        }
        if (outcomes === null) {
          reporter.finish();
          this.#again = true;
          return;
        }
      }
      let added = false;
      const gone = await this.#vanished(
        ready.map((item) => ({ file: (item.input as PpScore).path })),
        outcomes,
      );
      outcomes.forEach((outcome, index) => {
        const { key, replay, entry } = ready[index]!;
        if (outcome.ok) {
          const unfinished = isUnfinishedPlay(replay, entry.objectCount);
          const pp = unfinished ? null : outcome.pp;
          this.#cache.setScore(key, { starRating: outcome.starRating, pp });
          added = true;
          return;
        }
        const remembered = outcome.lasting && !gone.has(index);
        if (remembered) this.#cache.setScore(key, null);
        this.#logFailure(`The pp of replay ${replay.id}`, outcome, remembered);
      });
      reporter.progress(start + batch.length);
      if (added) reporter.added();
      await this.#save(false);
    }
    reporter.finish();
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

  // ---- Files ------------------------------------------------------------------------

  /**
   * The indexes of the items that failed for good whose file is gone by now: it was removed or
   * moved while the helper read it (a delete, or a library move), which says nothing about the
   * beatmap, so they are tried again rather than remembered.
   */
  async #vanished(
    items: readonly { file: string }[],
    outcomes: readonly ItemOutcome<object>[],
  ): Promise<Set<number>> {
    const gone = new Set<number>();
    await Promise.all(
      items.map(async (item, index) => {
        const outcome = outcomes[index];
        if (outcome === undefined || outcome.ok || !outcome.lasting) return;
        if (!(await isFile(item.file))) gone.add(index);
      }),
    );
    return gone;
  }

  /**
   * The `.osu` file of a difficulty of the library and its number of hit objects (which sets
   * the helper's time limit); NOT_FOUND when there is none.
   */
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

  // ---- Helpers ----------------------------------------------------------------------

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
    // Aborted by close or pause: no problem of the helper.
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

  /** The computation is to stop at the next batch (closing, or paused). */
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

/** Every difficulty of the lists by MD5 (the first set listing an MD5 gives its file name). */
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
