// The render window is made when the export queue has work and closed a minute after it ran out;
// a window that crashed or closed with a job running fails that job.
import type { ExportQueueState } from '@ord/core';
import { guardedCalls } from '@ord/server';
import type { Guarded } from '@ord/server';

export function queueHasWork(state: ExportQueueState): boolean {
  return isRunning(state) || (!state.paused && state.items.some((item) => item.state === 'queued'));
}

function doneCount(state: ExportQueueState): number {
  return state.items.filter((item) => item.state === 'done').length;
}

function isRunning(state: ExportQueueState): boolean {
  return state.items.some((item) => item.state === 'running' || item.state === 'cancelling');
}

/** A window that went away is made again after this, doubled for each time in a row, ms. */
export const RENDER_WINDOW_RESTART_MS = 1000;
/** How many times in a row the window may go away before the waiting job fails. */
export const RENDER_WINDOW_MAX_RESTARTS = 3;

/** How long the render window stays after the queue ran out of work, ms. */
export const RENDER_WINDOW_IDLE_MS = 60_000;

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
  /**
   * The window went away {@link RENDER_WINDOW_MAX_RESTARTS} times in a row before it could take
   * a job: the first waiting job is to fail (with a message saying so), so that the next one
   * gets its chance and nothing loops.
   */
  gaveUp(): void;
  warn(message: string, error: unknown): void;
  /** Calls `callback` after `ms`; returns the function that cancels it. */
  setTimer?(callback: () => void, ms: number): () => void;
}

function defaultTimer(callback: () => void, ms: number): () => void {
  const timer = setTimeout(callback, ms);
  return () => clearTimeout(timer);
}

export class RenderWindowKeeper<W extends RenderWindowLike> {
  private readonly options: RenderWindowKeeperOptions<W>;
  private readonly guarded: Guarded;
  private window: W | null = null;
  private cancelIdle: (() => void) | null = null;
  private state: ExportQueueState = { items: [], paused: false };
  /** Windows that went away unasked since a job last finished. */
  private losses = 0;
  /** Cancels the pending remake of a window that went away; null when none is pending. */
  private cancelRestart: (() => void) | null = null;

  constructor(options: RenderWindowKeeperOptions<W>) {
    this.options = options;
    this.guarded = guardedCalls((message, error) => options.warn(message, error));
  }

  get current(): W | null {
    return this.window !== null && !this.window.isDestroyed() ? this.window : null;
  }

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
      this.losses++;
      if (isRunning(this.state)) {
        // The running job died with the window; its failure changes the queue, which asks for
        // a new window for what is left, after the delay.
        this.restartLater();
        this.options.lost();
      } else if (queueHasWork(this.state)) {
        if (this.losses >= RENDER_WINDOW_MAX_RESTARTS) {
          this.losses = 0;
          this.options.gaveUp();
        } else {
          this.restartLater();
        }
      }
    };
    window.on('closed', gone);
    window.webContents.on('render-process-gone', () => {
      gone();
      if (!window.isDestroyed()) window.destroy();
    });
    return window;
  }

  queueChanged(state: ExportQueueState): void {
    if (doneCount(state) > doneCount(this.state)) this.losses = 0;
    this.state = state;
    if (queueHasWork(state)) {
      this.tryWake();
      return;
    }
    if (this.current === null || this.cancelIdle !== null) return;
    this.cancelIdle = (this.options.setTimer ?? defaultTimer)(() => {
      this.cancelIdle = null;
      this.close();
    }, RENDER_WINDOW_IDLE_MS);
  }

  /** Makes the window when there is work and none; throws when it cannot be made. */
  wake(): void {
    // After a window went away, the next one waits for its delay.
    if (queueHasWork(this.state) && this.cancelRestart === null) this.ensure();
  }

  private tryWake(): void {
    this.guarded('The render window could not be made.', () => this.wake());
  }

  close(): void {
    this.stopIdle();
    this.cancelRestart?.();
    this.cancelRestart = null;
    const window = this.current;
    this.window = null;
    window?.destroy();
  }

  private restartLater(): void {
    this.cancelRestart?.();
    const delay = RENDER_WINDOW_RESTART_MS * 2 ** Math.max(0, this.losses - 1);
    this.cancelRestart = (this.options.setTimer ?? defaultTimer)(() => {
      this.cancelRestart = null;
      this.tryWake();
    }, delay);
  }

  private stopIdle(): void {
    this.cancelIdle?.();
    this.cancelIdle = null;
  }
}
