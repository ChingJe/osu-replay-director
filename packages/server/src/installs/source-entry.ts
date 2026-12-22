/**
 * One local osu! installation as `LocalSources` keeps it: where it was found,
 * its state, and the scans that read it. What depends on the kind of
 * installation (finding it, reading it, its index) is its `SourceAdapter`.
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

import type { LibraryKind, LocalSource, LocalSourceProblem, LocalSourceStatus } from '@ord/core';
import { provenHeld } from '../model/skin-record.ts';
import { overlapsAny } from './folder-overlap.ts';
import type { ScanProgress } from './scan-progress.ts';
import type { ScanOutcome, SourceAdapter, SourceItems, SourcesContext } from './source-adapter.ts';

/** What an entry needs from the `LocalSources` that holds it. */
export interface EntryContext extends SourcesContext {
  /** True once the sources are closed: nothing is found or scanned any more. */
  closed(): boolean;
  /** An index changed: drop the listings for serving files and recompute the lists. */
  indexChanged(): LibraryKind[];
  folderChanged(): void;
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

/** A request waiting for a detection's result (see {@link SourceEntry.redetect}). */
interface DetectionWaiter {
  /** Answered by the first result installed from a detection numbered this or later. */
  from: number;
  resolve: (answered: boolean) => void;
}

export class SourceEntry {
  #path: string | null = null;
  #state: LocalSourceStatus['state'] = 'notFound';
  #problem: LocalSourceProblem | null = null;
  #scannedAt: number | null = null;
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
   * The index listed is a partial one (see `ScanRequest.partial`): what a scan found so far,
   * not an index that was ever complete. It is replaced by the scan's outcome, and dropped when
   * no scan gets that far.
   */
  #partial = false;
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
  readonly #adapter: SourceAdapter;
  readonly #context: EntryContext;

  constructor(adapter: SourceAdapter, context: EntryContext) {
    this.source = adapter.source;
    this.#adapter = adapter;
    this.#context = context;
  }

  /** What sets this installation apart (see `SourceAdapter`). */
  get adapter(): SourceAdapter {
    return this.#adapter;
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

  /** The items of this installation's index; null when it has none. */
  get items(): SourceItems | null {
    return this.#adapter.items;
  }

  /** Whether the index listed comes from a full read of the installation in this run. */
  get readFully(): boolean {
    return this.#state === 'ready' && this.items !== null && !this.#partial;
  }

  /** The skins the folder was found to hold when it was read fully in this run (see `SourceItems`). */
  heldSkins(): ReadonlySet<string> | null {
    const { items } = this;
    if (!this.readFully || items === null) return null;
    return provenHeld(items.counts.skins, items.heldSkins());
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
    // Closed: nothing is announced to the listeners any more.
    this.dropPartial(false);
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
      found = await this.#adapter.detect();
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
    const moved = found !== this.#path;
    if (moved || (blocked && !this.#blocked)) this.forgetFolder(found);
    this.#blocked = blocked;
    if (moved) this.#context.folderChanged();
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
    this.dropPartial();
    this.#detectionFailed = true;
    this.#state = this.items !== null ? 'stale' : 'error';
    this.#problem = 'unreadable';
  }

  /** Stops listing a partial index (its scan did not end with an index to replace it). */
  private dropPartial(announce = true): void {
    if (!this.#partial) return;
    this.#partial = false;
    this.#adapter.forget();
    if (announce) this.#context.emitChange(this.#context.indexChanged());
  }

  /** Takes `path` as the folder: the old one's scan, index and listings are dropped. */
  private forgetFolder(path: string | null): void {
    // A scan of the old folder must not install its result.
    this.cancel();
    this.#path = path;
    this.#adapter.forget();
    this.#partial = false;
    this.#scannedAt = null;
    this.#problem = null;
    // Nothing of this folder was read yet.
    this.#state = 'notFound';
    this.#context.emitChange(this.#context.indexChanged());
  }

  /**
   * Whether the folders read from the installation (see
   * `SourceAdapter.readFolders`) and the cache folder overlap: the cache is
   * written and cleaned, so it must never be inside them, nor they inside it.
   */
  private overlapsCache(root: string): Promise<boolean> {
    return overlapsAny(this.#adapter.readFolders(root), this.#context.cacheDir);
  }

  /** Finds the installation and takes its cached index, if any. */
  async loadCached(): Promise<void> {
    const { generation } = this;
    if (!(await this.redetect()) || !this.readable() || this.#path === null) return;
    // A new setting meanwhile makes the cached index stale. Nothing else
    // scans before the start ends (checks and rescans wait for it).
    const current = (): boolean => this.#generation === generation && !this.#context.closed();
    try {
      const cached = await this.#adapter.readCached(this.#path);
      if (!current()) return;
      cached.apply();
      this.#scannedAt = cached.scannedAt;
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
    const quiet = !force && this.items !== null;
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
    let outcome: ScanOutcome;
    // Only a scan that finds the installation without an index has nothing to show yet.
    const showPartial = this.items === null || this.#partial;
    const partial = (apply: () => void): void => {
      if (signal.aborted || !showPartial || this.#running !== running) return;
      apply();
      this.#partial = true;
      this.#context.emitChange(this.#context.indexChanged());
    };
    try {
      outcome = await this.#adapter.scan({
        root,
        force: running.force,
        signal,
        onProgress,
        partial,
      });
    } catch (error) {
      if (signal.aborted) return this.finish(running, null);
      this.#context.warn(`Reading osu! ${this.source} failed.`, error);
      this.dropPartial();
      outcome = {
        // The index stays as it was.
        apply: () => {},
        problem: 'unreadable',
        scannedAt: this.#scannedAt,
        state: this.items !== null ? 'stale' : 'error',
      };
    }
    if (signal.aborted || outcome.refine === undefined) {
      this.finish(running, signal.aborted ? null : outcome);
      return;
    }
    // The index is listed at once; the scan goes on (and shows as running) while it is refined.
    this.finish(running, outcome, false);
    try {
      await outcome.refine({
        signal,
        onProgress,
        changed: () => {
          if (!signal.aborted) this.#context.emitChange(this.#context.indexChanged());
        },
      });
    } catch (error) {
      if (!signal.aborted) this.#context.warn(`Reading osu! ${this.source} failed.`, error);
    }
    this.finish(running, null);
  }

  /**
   * Takes a scan's outcome (null: it was cancelled, or it was taken already) and tells the
   * listeners; the scan has ended unless `ended` is false.
   */
  private finish(running: Running, outcome: ScanOutcome | null, ended = true): void {
    if (ended && this.#running === running) this.#running = null;
    if (outcome === null) {
      this.#context.emitStatus();
      return;
    }
    outcome.apply();
    this.#partial = false;
    this.#problem = outcome.problem;
    this.#scannedAt = outcome.scannedAt;
    this.#state = outcome.state;
    const kinds = this.#context.indexChanged();
    this.#context.emitStatus();
    this.#context.emitChange(kinds);
  }
}
