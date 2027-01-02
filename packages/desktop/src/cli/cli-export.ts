// The `--export` run queues its jobs ahead in the application's own export queue. The render window
// is handed only this run's jobs, so the jobs the user left queued stay queued.
import {
  applyLayoutPresetToJob,
  builtInEncoder,
  checkExportJob,
  findListed,
  formatClockTime,
  isFinishedItem,
  jobStyles,
  outputSize,
  skinByName,
} from '@ord/core';
import type {
  ExportBeatmap,
  ExportJob,
  ExportProgress,
  ExportQueueItem,
  ExportQueueState,
  LayoutPreset,
  ReplayInfo,
  SkinInfo,
} from '@ord/core';
import { MAX_SKIN_ENVIRONMENTS, SKIN_LIMIT, shapeOf, usedSkinEnvironments } from '@ord/core/edit';
import type { SkinEnvironment } from '@ord/core/edit';
import type { ExportQueue, LibraryService, LayoutPresetService } from '@ord/server';
import { NotInLibraryError, OrdError } from '@ord/server';
import { CLI_EXIT_CODES } from './cli.ts';
import { readQueueableJob } from '../validate/validate-export.ts';
import type { CliOverrides } from './cli.ts';

/**
 * Why a job made with a layout preset is refused when it uses the skin environments `used` (more
 * than a time line can): the studio's rule, and the skins by their names in `skins`.
 */
function tooManySkins(used: readonly SkinEnvironment[], skins: readonly SkinInfo[]): string {
  const named = used.map((environment) => {
    const name = `“${skins.find(({ id }) => id === environment.skinId)?.name ?? environment.skinId}”`;
    if (used.filter(({ skinId }) => skinId === environment.skinId).length === 1) return name;
    const ignored = [
      ...(environment.ignoreBeatmapSkin ? ['skin'] : []),
      ...(environment.ignoreBeatmapColours ? ['colours'] : []),
    ];
    return ignored.length === 0 ? name : `${name} ignoring the beatmap’s ${ignored.join(' and ')}`;
  });
  const list = `${named.slice(0, -1).join(', ')} and ${named.at(-1)!}`;
  return `${SKIN_LIMIT} With the layout preset it would use ${used.length}: ${list}.`;
}

export interface CliExportContext {
  library: Pick<LibraryService, 'importPaths' | 'listReplays' | 'listBeatmapSets' | 'listSkins'>;
  layoutPresets: Pick<LayoutPresetService, 'forCommandLine'>;
  exports: Pick<ExportQueue, 'enqueue' | 'state' | 'cancel' | 'move' | 'setPaused' | 'outputPath'>;
  readFile(file: string): Promise<string>;
  /**
   * The job of a replay of the library with the user's settings, as the export dialog would make
   * it (the render window's page makes it: the settings are the page's): `{ job, notes }`, or
   * `{ error }` when it cannot. Unchecked: the run checks it.
   */
  replayJob(
    replay: ReplayInfo,
    beatmap: ExportBeatmap,
    layoutPreset?: LayoutPreset,
    fps?: ExportJob['video']['fps'],
  ): Promise<unknown>;
  refuseNewFolder?(): Promise<void>;
  /** Starts rendering (the render window); rejects when it cannot. */
  startRenderer(): Promise<void>;
  stdout(line: string): void;
  stderr(line: string): void;
  now?: () => number;
}

const PROGRESS_INTERVAL_MS = 1000;
export const CANCEL_GRACE_MS = 10_000;

interface ReadInput {
  job: ExportJob;
  notes: string[];
}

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
    Object.assign(video, outputSize(overrides.resolution, shapeOf(result.timeline)));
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
    // The hardware choice of the settings stays with the built-in encoder.
    const hardware = current.kind === 'webcodecs' ? current.hardware : undefined;
    video.encoder = builtInEncoder(codec as 'h264', hardware);
  } else {
    const encoder =
      overrides.ffmpegEncoder ?? (current.kind === 'ffmpeg' ? current.encoder : 'libx264');
    const audioBitrate = current.kind === 'ffmpeg' ? current.audioBitrate : 256_000;
    video.encoder = { kind, encoder: encoder as 'libx264', audioBitrate };
  }
  return result;
}

/** What to tell when `--resolution` is of the other shape than the job it was applied to; else null. */
function turnedSizeNote(asked: CliOverrides['resolution'], { video }: ExportJob): string | null {
  if (asked === undefined || asked.width === video.width) return null;
  const [own, other] = video.height > video.width ? ['9:16', '16:9'] : ['16:9', '9:16'];
  return `--resolution ${asked.width}x${asked.height} is ${other} and the project is ${own}: exported at ${video.width}x${video.height}.`;
}

/**
 * The first Ctrl+C cancels `run`. A second one, or the run not ending within
 * {@link CANCEL_GRACE_MS} (a render window that stopped answering), calls `forceExit` once.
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

function queueFailureCode(error: unknown): number {
  if (error instanceof NotInLibraryError) {
    return error.missing === 'beatmap' ? CLI_EXIT_CODES.beatmapMissing : CLI_EXIT_CODES.usage;
  }
  return CLI_EXIT_CODES.failed;
}

function isJobFile(input: string): boolean {
  return input.toLowerCase().endsWith('.json');
}

export function progressLine(progress: ExportProgress): string {
  const parts: string[] = [progress.phase];
  if (progress.frames > 0) {
    const percent = Math.floor((progress.frame / progress.frames) * 100);
    parts.push(`${progress.frame}/${progress.frames} frames (${percent}%)`);
  }
  if (progress.renderFps !== null) parts.push(`${progress.renderFps.toFixed(1)} fps`);
  if (progress.etaSeconds !== null)
    parts.push(`${formatClockTime(progress.etaSeconds, 'round')} left`);
  return parts.join(', ');
}

export class CliExport {
  private readonly inputs: readonly string[];
  private readonly overrides: CliOverrides;
  private readonly json: boolean;
  private readonly context: CliExportContext;
  private readonly now: () => number;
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

  async run(): Promise<number> {
    let jobs: ReadInput[];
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
      for (const [index, { job, notes }] of jobs.entries()) {
        queueing = index;
        const item = await exports.enqueue(job, notes);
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

  async cancel(): Promise<void> {
    this.cancelled = true;
    await this.cancelAll();
  }

  changed(state: ExportQueueState): void {
    this.update(state);
  }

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

  /**
   * Throws a usage error when the layout preset does not exist, cannot be read, or names a skin the
   * library lacks (checked before a file's files are added to the library); `skinId` is '' when it
   * names none (then unused). Null without `--layout-preset`, and when every input is a job file.
   */
  private async layoutPresetLook(): Promise<{ layoutPreset: LayoutPreset; skinId: string } | null> {
    const wanted = this.overrides.layoutPreset;
    if (wanted === undefined) return null;
    if (this.inputs.every(isJobFile)) {
      this.context.stderr(`--layout-preset ${wanted} is ignored: job files keep their own look.`);
      return null;
    }
    let skinId = '';
    const skinOf = async (layoutPreset: LayoutPreset): Promise<void> => {
      const name = layoutPreset.parts.skin?.name;
      if (name === undefined) return;
      const skin = skinByName(await this.context.library.listSkins(), name);
      if (skin === null) {
        throw new InputError(
          CLI_EXIT_CODES.usage,
          `--layout-preset ${wanted}: its skin "${name}" is not in the library.`,
        );
      }
      skinId = skin.id;
    };
    let layoutPreset: LayoutPreset;
    try {
      layoutPreset = await this.context.layoutPresets.forCommandLine(wanted, skinOf);
    } catch (error) {
      if (error instanceof InputError) throw error;
      const message = error instanceof OrdError ? error.message : 'it could not be read.';
      throw new InputError(CLI_EXIT_CODES.usage, `--layout-preset ${wanted}: ${message}`);
    }
    return { layoutPreset, skinId };
  }

  /**
   * `layoutPreset` with the job's frame rate: `--fps` wins over the layout preset's, and the page already
   * made the job at it (its time line is cut at that rate), so the layout preset must not change it.
   */
  private layoutPresetAtJobRate(layoutPreset: LayoutPreset, job: ExportJob): LayoutPreset {
    const parts = layoutPreset.parts.export;
    if (this.overrides.fps === undefined || parts === undefined) return layoutPreset;
    return {
      ...layoutPreset,
      parts: {
        ...layoutPreset.parts,
        export: { ...parts, video: { ...parts.video, fps: job.video.fps } },
      },
    };
  }

  private async readInputs(): Promise<ReadInput[]> {
    if (this.overrides.out !== undefined) {
      await this.context.refuseNewFolder?.().catch((error: unknown) => {
        if (!(error instanceof OrdError)) throw error;
        throw new InputError(CLI_EXIT_CODES.usage, `--out: ${error.message}`);
      });
    }
    const jobs: ReadInput[] = [];
    const look = await this.layoutPresetLook();
    for (const input of this.inputs) {
      if (this.cancelled) break;
      const replayJob = async (): Promise<ReadInput> => {
        const made = await this.replayJob(input, look?.layoutPreset);
        if (look === null) return made;
        try {
          const job = applyLayoutPresetToJob(
            made.job,
            this.layoutPresetAtJobRate(look.layoutPreset, made.job),
            look.skinId,
          );
          const used = usedSkinEnvironments(
            job.timeline,
            shapeOf(job.timeline),
            jobStyles(job.look.stylePacks),
          );
          if (used.length > MAX_SKIN_ENVIRONMENTS) {
            throw new RangeError(tooManySkins(used, await this.context.library.listSkins()));
          }
          return { job, notes: made.notes };
        } catch (error) {
          if (!(error instanceof RangeError)) throw error;
          throw new InputError(
            CLI_EXIT_CODES.usage,
            `${input}: --layout-preset ${this.overrides.layoutPreset}: ${error.message}`,
          );
        }
      };
      const read = isJobFile(input)
        ? { job: applyOverrides(await this.readJobFile(input), this.overrides, true), notes: [] }
        : await replayJob();
      const job = isJobFile(input) ? read.job : applyOverrides(read.job, this.overrides, false);
      const problem = checkExportJob(job);
      if (problem !== null) {
        throw new InputError(CLI_EXIT_CODES.usage, `${input}: ${problem}`);
      }
      const turned = isJobFile(input) ? null : turnedSizeNote(this.overrides.resolution, job);
      const notes = turned === null ? read.notes : [...read.notes, turned];
      for (const note of notes) this.warn(input, note);
      jobs.push({ job, notes });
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
    const read = readQueueableJob(data);
    if ('error' in read) throw new InputError(CLI_EXIT_CODES.usage, `${input}: ${read.error}`);
    return read.job;
  }

  private async replayJob(input: string, layoutPreset?: LayoutPreset): Promise<ReadInput> {
    const { library } = this.context;
    const [result] = await library.importPaths([input]);
    if (!result?.ok) {
      const reason = result?.ok === false ? result.error.message : 'it could not be imported.';
      throw new InputError(CLI_EXIT_CODES.usage, `${input}: ${reason}`);
    }
    const replays = await library.listReplays();
    const replay = findListed(replays, result.id);
    const md5 = replay?.beatmapMd5 ?? null;
    const sets = md5 === null ? [] : await library.listBeatmapSets();
    const set = sets.find((candidate) => candidate.difficulties.some((d) => d.md5 === md5));
    if (!replay || md5 === null || !set) {
      throw new InputError(
        CLI_EXIT_CODES.beatmapMissing,
        `${input}: its beatmap is not in the library.`,
      );
    }
    let answer: unknown;
    try {
      answer = await this.context.replayJob(
        replay,
        { setId: set.id, md5 },
        layoutPreset,
        this.overrides.fps as ExportJob['video']['fps'] | undefined,
      );
    } catch (error) {
      console.error('The replay job could not be made:', error);
      throw new InputError(CLI_EXIT_CODES.failed, `${input}: the settings could not be read.`);
    }
    if (typeof answer === 'object' && answer !== null && 'error' in answer) {
      throw new InputError(CLI_EXIT_CODES.failed, `${input}: ${String(answer.error)}`);
    }
    const job =
      typeof answer === 'object' && answer !== null && 'job' in answer ? answer.job : null;
    const problem = checkExportJob(job);
    if (problem !== null) throw new InputError(CLI_EXIT_CODES.failed, `${input}: ${problem}`);
    const notes =
      typeof answer === 'object' &&
      answer !== null &&
      'notes' in answer &&
      Array.isArray(answer.notes)
        ? answer.notes.filter((note): note is string => typeof note === 'string')
        : [];
    return { job: job as ExportJob, notes };
  }

  private warn(input: string, message: string): void {
    if (this.json) this.context.stdout(JSON.stringify({ type: 'warning', input, message }));
    else this.context.stderr(`${input}: ${message}`);
  }

  private async cancelAll(): Promise<void> {
    for (const id of this.jobs.keys()) {
      await this.context.exports.cancel(id).catch(() => {});
    }
    this.update(this.context.exports.state());
  }

  private update(state: ExportQueueState): void {
    for (const item of state.items) {
      const job = this.jobs.get(item.id);
      if (!job || job.state === item.state) continue;
      job.state = item.state;
      if (item.state === 'running') this.started(item, job.index);
    }
    const items = state.items.filter((item) => this.jobs.has(item.id));
    if (this.jobs.size > 0 && items.length === this.jobs.size && items.every(isFinishedItem)) {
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

  private async report(): Promise<number> {
    const items = this.context.exports.state().items.filter((item) => this.jobs.has(item.id));
    let failed = false;
    for (const item of items) {
      const input = this.jobs.get(item.id)?.input;
      if (item.state === 'done') {
        const file = await this.context.exports.outputPath(item.id);
        for (const warning of item.warnings) this.warn(input ?? item.title, warning);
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
