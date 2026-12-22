/**
 * Moving the selected element with the arrow keys, in the studio's layout and in its thumbnail:
 * the moves of keys held down (or pressed in quick succession) show live and become one step of
 * the history once they stop (a key of another kind, a click, the key released, or a pause).
 */

import { holdHalfDone } from '../project/half-done.ts';

/** How long after the last arrow key its moves become one step of the history, ms. */
const NUDGE_IDLE_MS = 500;

export interface NudgeConfig<T> {
  /** Shows the element `id`, which was at `start` when the run began, moved by `dx`, `dy`. */
  show(id: string, start: T, dx: number, dy: number): void;
  /** Keeps the run of moves of the element `id` as one step. */
  finish(id: string): void;
  /** Takes the run of moves back. */
  cancel(): void;
}

interface Run<T> {
  readonly id: string;
  readonly start: T;
  dx: number;
  dy: number;
  timer: number;
  readonly release: () => void;
}

export class Nudge<T> {
  private readonly config: NudgeConfig<T>;
  private run: Run<T> | null = null;

  constructor(config: NudgeConfig<T>) {
    this.config = config;
  }

  /** Whether moves are being shown that are not kept yet. */
  get active(): boolean {
    return this.run !== null;
  }

  /**
   * Moves the element `id` by `dx`, `dy` more; `start` tells where it is when a run begins
   * (undefined: it cannot be moved). Moving another element first keeps the run of this one.
   */
  move(id: string, dx: number, dy: number, start: () => T | undefined): void {
    if (this.run !== null && this.run.id !== id) this.end();
    let run = this.run;
    if (run === null) {
      const from = start();
      if (from === undefined) return;
      const release = holdHalfDone({ drop: () => this.take(), leave: () => this.end() });
      run = { id, start: from, dx: 0, dy: 0, timer: 0, release };
      this.run = run;
    }
    run.dx += dx;
    run.dy += dy;
    window.clearTimeout(run.timer);
    run.timer = window.setTimeout(() => this.end(), NUDGE_IDLE_MS);
    this.config.show(id, run.start, run.dx, run.dy);
  }

  /** Keeps the moves shown as one step. */
  end(): void {
    const run = this.take();
    if (run !== null) this.config.finish(run.id);
  }

  /** Takes the moves shown back (Esc); returns whether there were any. */
  cancel(): boolean {
    if (this.take() === null) return false;
    this.config.cancel();
    return true;
  }

  /** Ends the run with nothing kept or taken back; returns it. */
  private take(): Run<T> | null {
    const run = this.run;
    if (run === null) return null;
    this.run = null;
    window.clearTimeout(run.timer);
    run.release();
    return run;
  }
}
