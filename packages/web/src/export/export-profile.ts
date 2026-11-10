/**
 * The render window's side of the export's measuring mode (`ORD_EXPORT_PROFILE=1`): the time of
 * each step of every frame (draw, read-back, hand-over to the main process, waiting for the
 * frame before), and exact counters of what was sent. Off, every call does nothing but run
 * the work it is given, so the export is the same with or without it.
 */

import type { ProfileSide } from '@ord/core';

export interface ExportProfiler {
  readonly enabled: boolean;
  /** Frame `index` starts; the time since the frame before started is that frame's `frame` step. */
  beginFrame(index: number): void;
  /**
   * Runs `work` and records its time as `step` of frame `index` (default: the frame being
   * drawn). Work on another frame's behalf (the read-back and send of an earlier frame) says
   * whose.
   */
  time<T>(step: string, work: () => T, index?: number): T;
  /** The same for work that finishes later (the time includes the wait). */
  timeAsync<T>(step: string, work: () => Promise<T>, index?: number): Promise<T>;
  /** Adds `ms` to `step` of frame `index` (for a step that ends after its frame has moved on). */
  record(index: number, step: string, ms: number): void;
  /** `bytes` are handed to the main process; pairs with `sendEnded` when it has answered. */
  sendStarted(bytes: number): void;
  sendEnded(): void;
  /** The index of the frame being drawn. */
  readonly frame: number;
  /** What was recorded, or null when off. */
  report(): ProfileSide | null;
}

class Recording implements ExportProfiler {
  readonly enabled = true;
  frame = -1;
  private readonly steps = new Map<string, number[]>();
  private frames = 0;
  private frameStart = 0;
  private bytes = 0;
  private sent = 0;
  private inFlight = 0;
  private maxInFlight = 0;

  beginFrame(index: number): void {
    const now = performance.now();
    if (this.frame >= 0) this.record(this.frame, 'frame', now - this.frameStart);
    this.frame = index;
    this.frameStart = now;
    this.frames = Math.max(this.frames, index + 1);
  }

  time<T>(step: string, work: () => T, index = this.frame): T {
    const started = performance.now();
    try {
      return work();
    } finally {
      this.record(index, step, performance.now() - started);
    }
  }

  async timeAsync<T>(step: string, work: () => Promise<T>, index = this.frame): Promise<T> {
    const started = performance.now();
    try {
      return await work();
    } finally {
      this.record(index, step, performance.now() - started);
    }
  }

  record(index: number, step: string, ms: number): void {
    let series = this.steps.get(step);
    if (!series) {
      series = [];
      this.steps.set(step, series);
    }
    series[index] = (series[index] ?? 0) + ms;
  }

  sendStarted(bytes: number): void {
    this.sent++;
    this.bytes += bytes;
    this.inFlight++;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
  }

  sendEnded(): void {
    this.inFlight--;
  }

  report(): ProfileSide {
    // The last frame has no successor to end it.
    if (this.frame >= 0) this.record(this.frame, 'frame', performance.now() - this.frameStart);
    const series: Record<string, number[]> = {};
    for (const [step, values] of this.steps) {
      series[step] = Array.from({ length: this.frames }, (_, index) => values[index] ?? 0);
    }
    return {
      series,
      counters: {
        frames: this.frames,
        sends: this.sent,
        bytes: this.bytes,
        maxInFlight: this.maxInFlight,
      },
    };
  }
}

/** Does nothing (the measuring mode is off). */
const OFF: ExportProfiler = {
  enabled: false,
  frame: -1,
  beginFrame: () => {},
  time: (_step, work) => work(),
  timeAsync: (_step, work) => work(),
  record: () => {},
  sendStarted: () => {},
  sendEnded: () => {},
  report: () => null,
};

/** A profiler that records, or one that does nothing. */
export function createProfiler(enabled: boolean): ExportProfiler {
  return enabled ? new Recording() : OFF;
}
