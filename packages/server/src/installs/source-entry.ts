/**
 * One local osu! installation as `LocalSources` keeps it: where it was found,
 * its index and state, and the scans that read it.
 *
 * Finding the folder (a detection) follows one rule: every detection is
 * numbered when it starts, and its result (a folder, none, or an error) is
 * installed only if no detection started after it; any other result is
 * dropped. A new setting drops the old folder at once (nothing of it is
 * listed, served or read any more) and starts its own detection, so that
 * one begun before it (a check still waiting on a slow disk, say) installs
 * nothing. A request waits for the first result installed from a detection
 * that started after it was made (or for a new setting, or closing), so it
 * never acts on an older answer.
 *
 * Each installation is read by one scan at a time (scans of one share a
 * cache folder): a new scan waits for the previous one, which is cancelled
 * first when the new one supersedes it (new settings, or a full rescan
 * replacing a light check).
 */

import path from 'node:path';
import type { LibraryKind, LocalSource, LocalSourceProblem, LocalSourceStatus } from '@ord/core';
import type { HelperClient } from '../helper/client.ts';
import { detectLazer, detectStable } from './detect.ts';
import type { DetectHost } from './detect.ts';
import { overlapsAny } from './folder-overlap.ts';
import type { LazerIndex } from './lazer/lazer-index.ts';
import { cachedLazerIndex, lazerCacheDir, scanLazer } from './lazer/lazer-scan.ts';
import type { LazerScanResult } from './lazer/lazer-scan.ts';
import type { ScanProgress } from './scan-progress.ts';
import type { LocalSourceSettings } from './settings.ts';
import { cachedStableIndex, scanStable } from './stable/stable-index.ts';
import type { StableIndex } from './stable/stable-index.ts';

/** What an entry needs from the `LocalSources` that holds it. */
export interface EntryContext {
  readonly host: DetectHost;
  /** The application's cache folder. */
  readonly cacheDir: string;
  readonly helper: HelperClient | null;
  /** How long a lazer index with unreadable replays is kept before they are tried again. */
  readonly lazerRetryMs: number;
  readonly warn: (message: string, error?: unknown) => void;
  /** The current settings (they change with every configuration). */
  settings(): LocalSourceSettings;
  /** stable's Songs folder when the user picked one, else null. */
  songsPath(): string | null;
  /** True once the sources are closed: nothing is found or scanned any more. */
  closed(): boolean;
  /** An index changed: drop the listings for serving files and recompute the lists. */
  indexChanged(): LibraryKind[];
  emitStatus(): void;
  emitChange(kinds: LibraryKind[]): void;
  emitProgress(source: LocalSource, progress: ScanProgress): void;
}

interface Running {
  controller: AbortController;
  /** A full rescan (`force`) rather than a check for changes. */
  force: boolean;
  /**
   * A check of an installation already listed: not shown as scanning (no
   * state, no progress) unless it takes longer than {@link QUIET_SCAN_MS},
   * so that the periodic checks that find nothing new do not flash.
   */
  quiet: boolean;
}

/** How long a check of a listed installation runs before it is shown as scanning. */
const QUIET_SCAN_MS = 500;

/** lazer's index as a scan made it, and when its unreadable replays are tried again. */
interface KeptLazerIndex {
  index: LazerIndex;
  readAt: number;
  retryAt: number;
}

/** A request waiting for a detection's result (see {@link SourceEntry.redetect}). */
interface DetectionWaiter {
  /** Answered by the first result installed from a detection numbered this or later. */
  from: number;
  resolve: (answered: boolean) => void;
}

interface Outcome {
  stable: StableIndex | null;
  lazer: LazerIndex | null;
  problem: LocalSourceProblem | null;
  scannedAt: number | null;
  state: LocalSourceStatus['state'];
}

export class SourceEntry {
  #path: string | null = null;
  #state: LocalSourceStatus['state'] = 'notFound';
  #problem: LocalSourceProblem | null = null;
  #scannedAt: number | null = null;
  #stable: StableIndex | null = null;
  #lazer: LazerIndex | null = null;
  #running: Running | null = null;
  /** The folder found overlaps the cache folder: it is neither read nor served. */
  #blocked = false;
  /** The last detection installed failed: the folder is not read until one succeeds. */
  #detectionFailed = false;
  /**
   * A full read (a rescan) was cancelled by a failed detection: the next
   * scan is a full read too, so the rescan is not lost.
   */
  #rescanOwed = false;
  /**
   * lazer's index as the last scan without a problem made it; kept while
   * nothing changes, until `retryAt` when some replay headers could not be
   * read (they are tried again then, or at any earlier change or rescan).
   * `retryAt` is on the monotonic clock (`performance.now()`), so a change of
   * the system time neither delays nor hastens it.
   */
  #lazerScanned: KeptLazerIndex | null = null;
  /** The lazer replays already reported as unreadable (see `LazerReplaysOptions.reported`). */
  #lazerReported = new Set<string>();
  /** The scans of this installation, one after the other. */
  #queue: Promise<void> = Promise.resolve();
  /**
   * Raised by every new setting, so that the start can tell that one came
   * while it read the cached index (the new setting then reads its folder
   * itself). Detections do not need it: see the module comment.
   */
  #generation = 0;
  /** Whether a detection of the current setting was installed (see {@link reconfigure}). */
  #settingFound = true;
  /** The number of the newest detection started; detections are numbered from 1. */
  #started = 0;
  /** The newest detection while it runs (the next one queued waits for it). */
  #detecting: Promise<void> | null = null;
  /** The requests waiting for a result. */
  #waiters: DetectionWaiter[] = [];

  readonly source: LocalSource;
  readonly #context: EntryContext;

  constructor(source: LocalSource, context: EntryContext) {
    this.source = source;
    this.#context = context;
  }

  /** The folder found; null when none was. */
  get path(): string | null {
    return this.#path;
  }

  get problem(): LocalSourceProblem | null {
    return this.#problem;
  }

  get scannedAt(): number | null {
    return this.#scannedAt;
  }

  get stable(): StableIndex | null {
    return this.#stable;
  }

  get lazer(): LazerIndex | null {
    return this.#lazer;
  }

  /** The index of this installation, if any. */
  get index(): StableIndex | LazerIndex | null {
    return this.source === 'stable' ? this.#stable : this.#lazer;
  }

  /** See {@link reconfigure}. */
  get generation(): number {
    return this.#generation;
  }

  /** The scans queued and running; it changes whenever a scan is scheduled. */
  get scans(): Promise<void> {
    return this.#queue;
  }

  /**
   * A new setting: the requests waiting are answered false, the old folder
   * is dropped (its scan cancelled, its index and listings forgotten), and
   * the new setting's detection starts, which drops those begun before.
   * Resolves like {@link redetect} for that detection.
   */
  reconfigure(): Promise<boolean> {
    this.#generation++;
    this.#settingFound = false;
    this.answerWaiters(Infinity, false);
    this.forgetFolder(null);
    return this.redetect({ fresh: true });
  }

  /**
   * For closing: cancels the scan in progress (it still ends in the queue)
   * and answers the requests waiting for a detection; none starts any more.
   */
  close(): void {
    this.cancel();
    this.answerWaiters(Infinity, false);
    // No detection will end the wait for a new setting's folder any more.
    this.#settingFound = true;
  }

  /** Whether the installation was found and may be read. */
  readable(): boolean {
    return this.#path !== null && !this.#blocked && !this.#detectionFailed;
  }

  /**
   * Cancels the scan in progress; it is no longer the current one (the next
   * scan still waits in the queue until it has ended).
   */
  private cancel(): void {
    this.#running?.controller.abort();
    this.#running = null;
  }

  /**
   * Finds the installation again and installs what it finds (see the module
   * comment for which result is installed). Resolves true once a result
   * from a detection started after this request is installed, so the
   * caller may act on the entry as it is then; false when a new setting
   * came first (its own request answers it) or the entry was closed.
   *
   * A `fresh` request (a new setting, a rescan the user asked for) starts a
   * detection at once. Any other request starts one only when none runs;
   * otherwise one detection is queued to start when the newest running one
   * ends, so that requests do not pile up detections while one hangs.
   */
  redetect(options: { fresh?: boolean } = {}): Promise<boolean> {
    if (this.#context.closed()) return Promise.resolve(false);
    const from = this.#started + 1;
    const answered = new Promise<boolean>((resolve) => this.#waiters.push({ from, resolve }));
    const running = this.#detecting;
    if (options.fresh || running === null) {
      this.startDetection();
    } else {
      void running.then(() => {
        // The requests made while it ran share one detection; none is needed
        // when one started since (a rescan's, or another such request's).
        if (this.#started < from) this.startDetection();
      });
    }
    return answered;
  }

  private startDetection(): void {
    // Closed: nothing is looked at any more, queued requests included.
    if (this.#context.closed()) return;
    const number = ++this.#started;
    const detecting = this.detect(number);
    this.#detecting = detecting;
    void detecting.then(() => {
      if (this.#detecting === detecting) this.#detecting = null;
    });
  }

  /** Answers the waiting requests that `number` answers (all of them for Infinity). */
  private answerWaiters(number: number, answered: boolean): void {
    const waiting: DetectionWaiter[] = [];
    for (const waiter of this.#waiters) {
      if (waiter.from <= number) waiter.resolve(answered);
      else waiting.push(waiter);
    }
    this.#waiters = waiting;
  }

  private async detect(number: number): Promise<void> {
    let found: string | null = null;
    let blocked = false;
    let failure: { error: unknown } | null = null;
    try {
      const settings = this.#context.settings();
      found =
        this.source === 'stable'
          ? await detectStable(settings.stable, this.#context.host)
          : await detectLazer(settings.lazer, this.#context.host);
      blocked = found !== null && (await this.overlapsCache(found));
    } catch (error) {
      failure = { error };
    }
    // Only the newest detection is installed (a new setting starts a newer one).
    const installed = number === this.#started && !this.#context.closed();
    if (failure !== null) {
      // Logged even when dropped, and told apart then.
      const dropped = installed ? '' : ' (a newer search replaced it)';
      this.#context.warn(`Finding osu! ${this.source} failed${dropped}.`, failure.error);
    }
    if (!installed) return;
    if (failure !== null) {
      this.installFailure();
    } else {
      this.install(found, blocked);
    }
    this.#settingFound = true;
    this.answerWaiters(number, true);
  }

  /** Installs a detection that found `found` (null: nothing). */
  private install(found: string | null, blocked: boolean): void {
    this.#detectionFailed = false;
    if (found !== this.#path || (blocked && !this.#blocked)) this.forgetFolder(found);
    this.#blocked = blocked;
    if (found === null) {
      this.#state = this.#context.settings()[this.source].mode === 'off' ? 'off' : 'notFound';
      this.#problem = null;
    } else if (blocked) {
      this.#state = 'error';
      this.#problem = 'overlapsCache';
    } else if (this.#problem === 'overlapsCache') {
      // No longer refused: the scan that follows sets the state.
      this.#state = 'notFound';
      this.#problem = null;
    }
  }

  /**
   * Installs a detection that failed: the folder is not read until a
   * detection succeeds. A folder found before keeps its index, shown as
   * stale (like a failed scan); a new setting's folder has none.
   */
  private installFailure(): void {
    if (this.#running?.force) this.#rescanOwed = true;
    // A scan under way must not end in a state that hides the failure.
    this.cancel();
    this.#detectionFailed = true;
    this.#state = this.index !== null ? 'stale' : 'error';
    this.#problem = 'unreadable';
  }

  /** Takes `path` as the folder: the old one's scan, index and listings are dropped. */
  private forgetFolder(path: string | null): void {
    // A scan of the old folder must not install its result.
    this.cancel();
    this.#path = path;
    this.#stable = null;
    this.#lazer = null;
    this.#lazerScanned = null;
    this.#lazerReported = new Set();
    this.#scannedAt = null;
    this.#problem = null;
    // Nothing of this folder was read yet.
    this.#state = 'notFound';
    this.#context.emitChange(this.#context.indexChanged());
  }

  /**
   * Whether the installation's folders (and stable's Songs folder) and the
   * cache folder overlap: the cache is written and cleaned, so it must never
   * be inside them, nor they inside it.
   */
  private overlapsCache(root: string): Promise<boolean> {
    const folders =
      this.source === 'stable'
        ? [root, this.#context.songsPath() ?? path.join(root, 'Songs')]
        : [root];
    return overlapsAny(folders, this.#context.cacheDir);
  }

  /** Finds the installation and takes its cached index, if any. */
  async loadCached(): Promise<void> {
    const { generation } = this;
    if (!(await this.redetect()) || !this.readable() || this.#path === null) return;
    const { cacheDir } = this.#context;
    // A new setting meanwhile makes the cached index stale. Nothing else
    // scans before the start ends (checks and rescans wait for it).
    const current = (): boolean => this.#generation === generation && !this.#context.closed();
    try {
      if (this.source === 'stable') {
        const cached = await cachedStableIndex({
          root: this.#path,
          songsPath: this.#context.songsPath(),
          cacheDir,
        });
        if (!current()) return;
        this.#stable = cached?.index ?? null;
        this.#scannedAt = cached?.scannedAt ?? null;
      } else {
        const cached = await cachedLazerIndex({
          root: this.#path,
          cacheDir: lazerCacheDir(cacheDir),
          warn: this.#context.warn,
        });
        if (!current()) return;
        this.#lazer = cached?.index ?? null;
        this.#scannedAt = cached?.readAt ?? null;
      }
    } catch (error) {
      this.#context.warn(`The cached index of osu! ${this.source} could not be read.`, error);
    }
  }

  /**
   * Starts a scan after the ones queued. A check (`force` false) joins any
   * scan in progress; a rescan joins a rescan but replaces a check. A
   * rescan that is owed (see `#rescanOwed`) makes a check a rescan.
   */
  schedule(asked: boolean): void {
    if (this.#context.closed()) return;
    const force = asked || this.#rescanOwed;
    const running = this.#running;
    if (running !== null && (running.force || !force)) return;
    running?.controller.abort();
    this.#rescanOwed = false;
    const quiet = !force && this.index !== null;
    const current: Running = { controller: new AbortController(), force, quiet };
    this.#running = current;
    this.#queue = this.#queue
      .then(() => this.scan(current))
      .catch((error: unknown) => this.#context.warn(`Scanning osu! ${this.source} failed.`, error));
  }

  /**
   * The state to show: scanning while a scan runs that is not quiet (the
   * state itself stays that of the last scan, for when one is cancelled).
   */
  shownState(): LocalSourceStatus['state'] {
    // Until the folder of a new setting is found (nothing of it is known yet).
    if (!this.#settingFound) return 'scanning';
    return this.#running !== null && !this.#running.quiet ? 'scanning' : this.#state;
  }

  private async scan(running: Running): Promise<void> {
    const { signal } = running.controller;
    const root = this.#path;
    if (signal.aborted || root === null) return this.finish(running, null);
    let timer: NodeJS.Timeout | undefined;
    if (running.quiet) {
      timer = setTimeout(() => {
        if (this.#running !== running) return;
        running.quiet = false;
        this.#context.emitStatus();
      }, QUIET_SCAN_MS);
    } else {
      this.#context.emitStatus();
    }
    const onProgress = (progress: ScanProgress): void => {
      if (signal.aborted || running.quiet) return;
      this.#context.emitProgress(this.source, progress);
    };
    try {
      await this.read(running, root, onProgress);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Reads the installation at `root` for {@link scan}. */
  private async read(
    running: Running,
    root: string,
    onProgress: (progress: ScanProgress) => void,
  ): Promise<void> {
    const { signal } = running.controller;
    const { warn } = this.#context;
    const options = { root, force: running.force, signal, onProgress, warn };
    let outcome: Outcome;
    try {
      if (this.source === 'stable') {
        const result = await scanStable({
          ...options,
          songsPath: this.#context.songsPath(),
          cacheDir: this.#context.cacheDir,
        });
        outcome = {
          stable: result.index,
          lazer: null,
          problem: result.problem,
          scannedAt: Date.now(),
          // A locked osu!.db means the sets are the cached ones.
          state: result.problem === 'busy' ? 'stale' : 'ready',
        };
      } else {
        // A rescan reports every replay that cannot be read again; its list
        // replaces the old one only when it ends.
        const reported = running.force ? new Set<string>() : this.#lazerReported;
        const kept = this.#lazerScanned;
        const previous = kept !== null && performance.now() < kept.retryAt ? kept : null;
        const result = await scanLazer({
          ...options,
          cacheDir: lazerCacheDir(this.#context.cacheDir),
          client: this.#context.helper,
          previous,
          reported,
        });
        if (!signal.aborted) {
          this.keepLazer(result, previous);
          this.#lazerReported = reported;
        }
        outcome = {
          stable: null,
          lazer: result.index,
          problem: result.problem,
          scannedAt: result.readAt,
          state: result.problem === null ? 'ready' : result.index === null ? 'error' : 'stale',
        };
      }
    } catch (error) {
      if (signal.aborted) return this.finish(running, null);
      warn(`Reading osu! ${this.source} failed.`, error);
      outcome = {
        stable: this.#stable,
        lazer: this.#lazer,
        problem: 'unreadable',
        scannedAt: this.#scannedAt,
        state: this.index !== null ? 'stale' : 'error',
      };
    }
    this.finish(running, signal.aborted ? null : outcome);
  }

  /** Keeps lazer's index for the next checks (see `#lazerScanned`). */
  private keepLazer(result: LazerScanResult, previous: KeptLazerIndex | null): void {
    if (result.problem !== null || result.index === null || result.readAt === null) {
      this.#lazerScanned = null;
    } else if (previous !== null && result.index === previous.index) {
      // Kept as it was: so is the time its unreadable replays are tried again.
    } else {
      const retryAt = result.complete ? Infinity : performance.now() + this.#context.lazerRetryMs;
      this.#lazerScanned = { index: result.index, readAt: result.readAt, retryAt };
    }
  }

  /** Takes a scan's outcome (null: it was cancelled) and tells the listeners. */
  private finish(running: Running, outcome: Outcome | null): void {
    if (this.#running === running) this.#running = null;
    if (outcome === null) {
      this.#context.emitStatus();
      return;
    }
    this.#stable = outcome.stable;
    this.#lazer = outcome.lazer;
    this.#problem = outcome.problem;
    this.#scannedAt = outcome.scannedAt;
    this.#state = outcome.state;
    const kinds = this.#context.indexChanged();
    this.#context.emitStatus();
    this.#context.emitChange(kinds);
  }
}
