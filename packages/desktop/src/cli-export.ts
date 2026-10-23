/**
 * The command line's export run (`--export`, see `cli.ts`): reads the inputs (importing replays),
 * queues one job per input in the application's export queue, ahead of anything the queue
 * already held, and waits for them while the render window works; it reports progress and the
 * written files and ends with an exit code of `CLI_EXIT_CODES`.
 *
 * The queue is the desktop application's own (one instance runs at a time), so jobs the user
 * left queued stay queued: the render window is only handed this run's jobs (see
 * {@link CliExport.allowsNext}), and the queue's pause is restored at the end.
 */
import path from 'node:path';
import {
  DEFAULT_AUDIO_MIX,
  DEFAULT_FILE_NAME_TEMPLATE,
  DEFAULT_PROGRAM_SETTINGS,
  DEFAULT_SCENE_STYLE,
  DEFAULT_SKIN_ID,
  DEFAULT_VIDEO_SETTINGS,
  EXPORT_JOB_VERSION,
  checkExportJob,
} from '@ord/core';
import type {
  ExportBeatmap,
  ExportJob,
  ExportProgress,
  ExportQueueItem,
  ExportQueueState,
  ReplayInfo,
} from '@ord/core';
import type { ExportQueue, LibraryService } from '@ord/server';
import { NotInLibraryError, OrdError } from '@ord/server';
import { CLI_EXIT_CODES } from './cli.ts';
import type { CliOverrides } from './cli.ts';

export interface CliExportContext {
  library: Pick<LibraryService, 'importPaths' | 'listReplays' | 'listBeatmapSets'>;
  exports: Pick<ExportQueue, 'enqueue' | 'state' | 'cancel' | 'move' | 'setPaused' | 'outputPath'>;
  readFile(file: string): Promise<string>;
  /** The job of a replay of the library (for now always {@link defaultReplayJob}'s). */
  replayJob(replay: ReplayInfo, beatmap: ExportBeatmap): Promise<ExportJob>;
  /** Starts rendering (the render window); rejects when it cannot. */
  startRenderer(): Promise<void>;
  stdout(line: string): void;
  stderr(line: string): void;
  now?: () => number;
}

/** Longest gap between progress lines without `--json`, ms. */
const PROGRESS_INTERVAL_MS = 1000;
/** How long the first Ctrl+C waits for the run to end before it is ended anyway, ms. */
export const CANCEL_GRACE_MS = 10_000;

/** A failure that ends the run before anything is exported. */
class InputError extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

/** `job` with the command line's options: only `out` for a job file (`ownSettings`), else all. */
export function applyOverrides(
  job: ExportJob,
  overrides: CliOverrides,
  ownSettings: boolean,
): ExportJob {
  const result: ExportJob = structuredClone(job);
  if (overrides.out !== undefined) result.output.folder = overrides.out;
  if (ownSettings) return result;
  if (overrides.name !== undefined) result.output.fileNameTemplate = overrides.name;
  const { video } = result;
  if (overrides.resolution) {
    video.width = overrides.resolution.width;
    video.height = overrides.resolution.height;
  }
  if (overrides.fps !== undefined) video.fps = overrides.fps as ExportJob['video']['fps'];
  if (overrides.quality !== undefined) {
    video.quality = overrides.quality as ExportJob['video']['quality'];
  }
  if (overrides.motionBlur !== undefined) {
    video.motionBlur.enabled = overrides.motionBlur > 0;
    if (overrides.motionBlur > 0) video.motionBlur.frames = overrides.motionBlur;
  }
  const current = video.encoder;
  const kind =
    overrides.encoder ??
    (overrides.codec !== undefined
      ? 'webcodecs'
      : overrides.ffmpegEncoder !== undefined
        ? 'ffmpeg'
        : current.kind);
  if (kind === 'webcodecs') {
    const codec = overrides.codec ?? (current.kind === 'webcodecs' ? current.codec : 'h264');
    video.encoder = { kind, codec: codec as 'h264' };
  } else {
    const encoder =
      overrides.ffmpegEncoder ?? (current.kind === 'ffmpeg' ? current.encoder : 'libx264');
    const audioBitrate = current.kind === 'ffmpeg' ? current.audioBitrate : 256_000;
    video.encoder = { kind, encoder: encoder as 'libx264', audioBitrate };
  }
  return result;
}

/**
 * The job of a replay with the application's default settings (the built-in skin, the default
 * look, volumes and export settings). The command line uses it for every replay: the settings
 * the user saved are kept by the page, which the command line cannot read yet.
 */
export function defaultReplayJob(replay: ReplayInfo, beatmap: ExportBeatmap): ExportJob {
  return structuredClone({
    version: EXPORT_JOB_VERSION,
    source: { kind: 'replay', replayId: replay.id, beatmap },
    look: {
      skinId: DEFAULT_SKIN_ID,
      backgroundDim: 0.7,
      cursorSize: 1,
      automaticCursorSize: false,
      hideHit300: true,
      skipIntro: true,
      elements: {},
      scenes: { ...DEFAULT_SCENE_STYLE },
    },
    program: { ...DEFAULT_PROGRAM_SETTINGS, segments: [] },
    video: DEFAULT_VIDEO_SETTINGS,
    audio: { music: 80, effects: 80, ...DEFAULT_AUDIO_MIX },
    output: { folder: null, fileNameTemplate: DEFAULT_FILE_NAME_TEMPLATE },
  });
}

/**
 * The Ctrl+C (SIGINT) listener of `run`: the first cancels it, and `run.run()` then resolves to
 * `cancelled` once the running export stopped. A second Ctrl+C, or the first's run not ending
 * within {@link CANCEL_GRACE_MS} (a render window that stopped answering), calls `forceExit`
 * (once), which ends the process without waiting for the run.
 */
export function interruptListener(
  run: Pick<CliExport, 'cancel'>,
  forceExit: () => void,
  setTimer: (callback: () => void, ms: number) => void = (callback, ms) => {
    setTimeout(callback, ms);
  },
): () => void {
  let interrupted = false;
  let forced = false;
  const force = () => {
    if (forced) return;
    forced = true;
    forceExit();
  };
  return () => {
    if (interrupted) {
      force();
      return;
    }
    interrupted = true;
    run.cancel().catch(() => {});
    setTimer(force, CANCEL_GRACE_MS);
  };
}

/**
 * The exit code when queueing a job failed: `beatmapMissing` for its beatmap, `usage` for a
 * replay or skin it names that is not in the library (a job file's mistake), else `failed`.
 */
function queueFailureCode(error: unknown): number {
  if (error instanceof NotInLibraryError) {
    return error.missing === 'beatmap' ? CLI_EXIT_CODES.beatmapMissing : CLI_EXIT_CODES.usage;
  }
  return CLI_EXIT_CODES.failed;
}

function isFinished(item: ExportQueueItem): boolean {
  return item.state === 'done' || item.state === 'failed' || item.state === 'cancelled';
}

/** `1:05` */
function formatSeconds(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export function progressLine(progress: ExportProgress): string {
  const parts: string[] = [progress.phase];
  if (progress.frames > 0) {
    const percent = Math.floor((progress.frame / progress.frames) * 100);
    parts.push(`${progress.frame}/${progress.frames} frames (${percent}%)`);
  }
  if (progress.renderFps !== null) parts.push(`${progress.renderFps.toFixed(1)} fps`);
  if (progress.etaSeconds !== null) parts.push(`${formatSeconds(progress.etaSeconds)} left`);
  return parts.join(', ');
}

export class CliExport {
  private readonly inputs: readonly string[];
  private readonly overrides: CliOverrides;
  private readonly json: boolean;
  private readonly context: CliExportContext;
  private readonly now: () => number;
  /** This run's queue items by id, with the input each came from, in input order. */
  private readonly jobs = new Map<string, { input: string; index: number; state: string }>();
  private lastProgressLine = Number.NEGATIVE_INFINITY;
  private cancelled = false;
  private settle: (() => void) | null = null;

  constructor(
    command: { inputs: readonly string[]; overrides: CliOverrides; json: boolean },
    context: CliExportContext,
  ) {
    this.inputs = command.inputs;
    this.overrides = command.overrides;
    this.json = command.json;
    this.context = context;
    this.now = context.now ?? Date.now;
  }

  /** Runs the export; resolves to the exit code. */
  async run(): Promise<number> {
    let jobs: ExportJob[];
    try {
      jobs = await this.readInputs();
    } catch (error) {
      if (!(error instanceof InputError)) throw error;
      this.fail(error.message);
      return error.code;
    }
    // Ctrl+C while the inputs were read (an import can take a while): nothing was queued.
    if (this.cancelled) return CLI_EXIT_CODES.cancelled;
    const { exports } = this.context;
    const wasPaused = exports.state().paused;
    const settled = new Promise<void>((resolve) => {
      this.settle = resolve;
    });
    let queueing = 0;
    try {
      for (const [index, job] of jobs.entries()) {
        queueing = index;
        const item = await exports.enqueue(job);
        this.jobs.set(item.id, { input: this.inputs[index] as string, index, state: item.state });
        await exports.move(item.id, index);
        // Ctrl+C meanwhile cancelled the jobs queued by then; this one and those before go too.
        if (this.cancelled) {
          await this.cancelAll();
          return CLI_EXIT_CODES.cancelled;
        }
      }
    } catch (error) {
      await this.cancelAll();
      const message = error instanceof OrdError ? error.message : 'The export could not be queued.';
      this.fail(`${this.inputs[queueing]}: ${message}`);
      return queueFailureCode(error);
    }
    await exports.setPaused(false);
    try {
      await this.context.startRenderer();
    } catch {
      this.fail('Rendering could not be started.');
      await this.cancelAll();
    }
    this.update(exports.state());
    await settled;
    if (wasPaused) await exports.setPaused(true);
    return this.report();
  }

  /**
   * Whether the render window may be handed the next queued job: only when it is one of this
   * run's, so that the jobs the user left queued wait for the application.
   */
  allowsNext(): boolean {
    const next = this.context.exports.state().items.find((item) => item.state === 'queued');
    return next === undefined || this.jobs.has(next.id);
  }

  /** Ctrl+C: cancels this run's jobs; `run` then resolves to `cancelled`. */
  async cancel(): Promise<void> {
    this.cancelled = true;
    await this.cancelAll();
  }

  /** `export.changed`. */
  changed(state: ExportQueueState): void {
    this.update(state);
  }

  /** `export.progress`. */
  progress(id: string, progress: ExportProgress): void {
    const job = this.jobs.get(id);
    if (!job) return;
    if (this.json) {
      this.context.stdout(JSON.stringify({ type: 'progress', input: job.input, ...progress }));
      return;
    }
    const now = this.now();
    if (now - this.lastProgressLine < PROGRESS_INTERVAL_MS) return;
    this.lastProgressLine = now;
    this.context.stderr(`[${job.index + 1}/${this.jobs.size}] ${progressLine(progress)}`);
  }

  // -------------------------------------------------------------------------

  private async readInputs(): Promise<ExportJob[]> {
    const jobs: ExportJob[] = [];
    for (const input of this.inputs) {
      if (this.cancelled) break;
      const job = input.toLowerCase().endsWith('.json')
        ? applyOverrides(await this.readJobFile(input), this.overrides, true)
        : applyOverrides(await this.replayJob(input), this.overrides, false);
      const problem = checkExportJob(job);
      if (problem !== null) {
        throw new InputError(CLI_EXIT_CODES.usage, `${input}: ${problem}`);
      }
      jobs.push(job);
    }
    return jobs;
  }

  private async readJobFile(input: string): Promise<ExportJob> {
    let data: unknown;
    try {
      data = JSON.parse(await this.context.readFile(input));
    } catch {
      throw new InputError(CLI_EXIT_CODES.usage, `${input}: not a readable JSON file.`);
    }
    const problem = checkExportJob(data);
    if (problem !== null) throw new InputError(CLI_EXIT_CODES.usage, `${input}: ${problem}`);
    const job = data as ExportJob;
    if (job.output.folder !== null && !path.isAbsolute(job.output.folder)) {
      throw new InputError(CLI_EXIT_CODES.usage, `${input}: output.folder must be absolute.`);
    }
    return job;
  }

  private async replayJob(input: string): Promise<ExportJob> {
    const { library } = this.context;
    const [result] = await library.importPaths([input]);
    if (!result?.ok) {
      const reason = result?.ok === false ? result.error.message : 'it could not be imported.';
      throw new InputError(CLI_EXIT_CODES.usage, `${input}: ${reason}`);
    }
    const replays = await library.listReplays();
    const replay = replays.find(
      (candidate) => candidate.id === result.id || candidate.alsoIn?.includes(result.id),
    );
    const md5 = replay?.beatmapMd5 ?? null;
    const sets = md5 === null ? [] : await library.listBeatmapSets();
    const set = sets.find((candidate) => candidate.difficulties.some((d) => d.md5 === md5));
    if (!replay || md5 === null || !set) {
      throw new InputError(
        CLI_EXIT_CODES.beatmapMissing,
        `${input}: its beatmap is not in the library.`,
      );
    }
    return this.context.replayJob(replay, { setId: set.id, md5 });
  }

  private async cancelAll(): Promise<void> {
    for (const id of this.jobs.keys()) {
      await this.context.exports.cancel(id).catch(() => {});
    }
    this.update(this.context.exports.state());
  }

  /** Follows this run's items: tells when one starts or ends, and settles when all ended. */
  private update(state: ExportQueueState): void {
    for (const item of state.items) {
      const job = this.jobs.get(item.id);
      if (!job || job.state === item.state) continue;
      job.state = item.state;
      if (item.state === 'running') this.started(item, job.index);
    }
    const items = state.items.filter((item) => this.jobs.has(item.id));
    if (this.jobs.size > 0 && items.length === this.jobs.size && items.every(isFinished)) {
      this.settle?.();
      this.settle = null;
    }
  }

  private started(item: ExportQueueItem, index: number): void {
    if (this.json) {
      const input = this.jobs.get(item.id)?.input;
      this.context.stdout(JSON.stringify({ type: 'started', input, fileName: item.fileName }));
    } else {
      this.context.stderr(`[${index + 1}/${this.jobs.size}] ${item.title} → ${item.fileName}`);
    }
  }

  private fail(message: string): void {
    if (this.json) this.context.stdout(JSON.stringify({ type: 'error', message }));
    else this.context.stderr(message);
  }

  /** Prints the outcome of every job; resolves to the exit code. */
  private async report(): Promise<number> {
    const items = this.context.exports.state().items.filter((item) => this.jobs.has(item.id));
    let failed = false;
    for (const item of items) {
      const input = this.jobs.get(item.id)?.input;
      if (item.state === 'done') {
        const file = await this.context.exports.outputPath(item.id);
        if (this.json) {
          this.context.stdout(JSON.stringify({ type: 'done', input, file, bytes: item.bytes }));
        } else {
          this.context.stdout(file ?? item.fileName);
        }
        continue;
      }
      failed = true;
      if (this.json) {
        this.context.stdout(
          JSON.stringify({ type: item.state, input, ...(item.error ? { error: item.error } : {}) }),
        );
      } else {
        this.context.stderr(
          item.state === 'failed' ? `${input}: ${item.error ?? 'failed.'}` : `${input}: cancelled.`,
        );
      }
    }
    if (this.cancelled) return CLI_EXIT_CODES.cancelled;
    return failed ? CLI_EXIT_CODES.failed : CLI_EXIT_CODES.ok;
  }
}
