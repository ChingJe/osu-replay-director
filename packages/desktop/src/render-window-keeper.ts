/**
 * Who may call what from the render window, and when it exists: it is made when the export
 * queue has work, closed a minute after it ran out of work, and a window that crashed or closed
 * with a job running fails that job. Electron is reached only through `RenderWindowLike`, so
 * this is tested without it.
 */
import type { ExportQueueState, IpcChannel } from '@ord/core';

/** The channels besides `exportWorker.*` the render window may call: what an export reads. */
const RENDER_WINDOW_READS: ReadonlySet<string> = new Set<IpcChannel>([
  'app.info',
  'library.listBeatmapSets',
  'library.listSkins',
  'library.beatmapSetManifest',
  'library.skinManifest',
  'library.listReplays',
  'pp.difficulty',
  'pp.play',
  'osuApi.status',
  'osuApi.beatmap',
  'osuApi.leaderboard',
  'osuApi.user',
  'osuApi.userBest',
  'osuApi.avatar',
]);

/** Whether `channel` is one of the render window's own (`exportWorker.*`), which only it may call. */
export function isWorkerChannel(channel: unknown): boolean {
  return typeof channel === 'string' && channel.startsWith('exportWorker.');
}

/** Whether the render window may call `channel`. */
export function isRenderWindowChannel(channel: unknown): boolean {
  return (
    isWorkerChannel(channel) || (typeof channel === 'string' && RENDER_WINDOW_READS.has(channel))
  );
}

/** Whether the queue has work for the render window: a job running, or one due to start. */
export function queueHasWork(state: ExportQueueState): boolean {
  return isRunning(state) || (!state.paused && state.items.some((item) => item.state === 'queued'));
}

function isRunning(state: ExportQueueState): boolean {
  return state.items.some((item) => item.state === 'running' || item.state === 'cancelling');
}

/** How long the render window stays after the queue ran out of work, ms. */
export const RENDER_WINDOW_IDLE_MS = 60_000;

/** What the keeper uses of a `BrowserWindow`. */
export interface RenderWindowLike {
  isDestroyed(): boolean;
  destroy(): void;
  on(event: 'closed', listener: () => void): unknown;
  readonly webContents: { on(event: 'render-process-gone', listener: () => void): unknown };
}

export interface RenderWindowKeeperOptions<W extends RenderWindowLike> {
  create(): W;
  /** The window went away (closed or crashed) with a job running: that job has failed. */
  lost(): void;
  /** Calls `callback` after `ms`; returns the function that cancels it. */
  setTimer?(callback: () => void, ms: number): () => void;
}

function defaultTimer(callback: () => void, ms: number): () => void {
  const timer = setTimeout(callback, ms);
  return () => clearTimeout(timer);
}

/** Keeps the render window while the queue has work (see the file's header). */
export class RenderWindowKeeper<W extends RenderWindowLike> {
  private readonly options: RenderWindowKeeperOptions<W>;
  private window: W | null = null;
  private cancelIdle: (() => void) | null = null;
  /** The queue as last seen. */
  private state: ExportQueueState = { items: [], paused: false };

  constructor(options: RenderWindowKeeperOptions<W>) {
    this.options = options;
  }

  /** The render window, when there is one. */
  get current(): W | null {
    return this.window !== null && !this.window.isDestroyed() ? this.window : null;
  }

  /** The render window, made when there is none. */
  ensure(): W {
    this.stopIdle();
    const existing = this.current;
    if (existing) return existing;
    const window = this.options.create();
    this.window = window;
    const gone = () => {
      if (this.window !== window) return;
      this.window = null;
      this.stopIdle();
      // A running job died with the window (its failure changes the queue, which brings a new
      // window for what is left); jobs only waiting get a new window at once.
      if (isRunning(this.state)) this.options.lost();
      else if (queueHasWork(this.state)) this.ensure();
    };
    window.on('closed', gone);
    window.webContents.on('render-process-gone', () => {
      gone();
      if (!window.isDestroyed()) window.destroy();
    });
    return window;
  }

  /** Follows the queue (`export.changed`): a window while it has work, none a minute after. */
  queueChanged(state: ExportQueueState): void {
    this.state = state;
    if (queueHasWork(state)) {
      this.ensure();
      return;
    }
    if (this.current === null || this.cancelIdle !== null) return;
    this.cancelIdle = (this.options.setTimer ?? defaultTimer)(() => {
      this.cancelIdle = null;
      this.close();
    }, RENDER_WINDOW_IDLE_MS);
  }

  /** Closes the window now. */
  close(): void {
    this.stopIdle();
    const window = this.current;
    this.window = null;
    window?.destroy();
  }

  private stopIdle(): void {
    this.cancelIdle?.();
    this.cancelIdle = null;
  }
}
