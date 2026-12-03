/**
 * The progress an export reports (`ExportProgress`): its phase, the frames drawn, the drawing
 * speed over the last few seconds and the time left at that speed. Reports go out at most 4
 * times a second (`due`), as `exportWorker.progress` asks. Pure: the time is given.
 */

import type { ExportProgress } from '@ord/core';

/** The drawing speed is measured over this long, ms. */
const SPEED_WINDOW_MS = 3000;
/** At most 4 reports a second. */
const REPORT_INTERVAL_MS = 250;

export class ProgressMeter {
  private readonly frames: number;
  private readonly softwareRetry: boolean;
  private phase: ExportProgress['phase'] = 'preparing';
  private frame = 0;
  /** Recent (time, frames drawn) samples, oldest first, covering the speed window. */
  private samples: { time: number; frame: number }[] = [];
  private lastReport = Number.NEGATIVE_INFINITY;

  /** `softwareRetry`: the export started again with software encoding; every report says so. */
  constructor(frames: number, softwareRetry = false) {
    this.frames = frames;
    this.softwareRetry = softwareRetry;
  }

  /** Enters `phase`; the next `due` reports it at once. */
  enter(phase: ExportProgress['phase']): void {
    this.phase = phase;
    this.lastReport = Number.NEGATIVE_INFINITY;
  }

  /** `frame` frames are drawn at `now` (ms). */
  drawn(frame: number, now: number): void {
    this.frame = frame;
    this.samples.push({ time: now, frame });
    while (this.samples.length > 2 && now - this.samples[1]!.time >= SPEED_WINDOW_MS) {
      this.samples.shift();
    }
  }

  /** Whether a report is due at `now`; when it is, the next one is counted from `now`. */
  due(now: number): boolean {
    if (now - this.lastReport < REPORT_INTERVAL_MS) return false;
    this.lastReport = now;
    return true;
  }

  /** The progress as of the last `drawn`. */
  progress(): ExportProgress {
    const first = this.samples[0];
    const last = this.samples[this.samples.length - 1];
    let renderFps: number | null = null;
    if (first && last && last.time > first.time) {
      renderFps = ((last.frame - first.frame) * 1000) / (last.time - first.time);
    }
    const etaSeconds =
      renderFps !== null && renderFps > 0 ? (this.frames - this.frame) / renderFps : null;
    return {
      phase: this.phase,
      frame: this.frame,
      frames: this.frames,
      renderFps,
      etaSeconds,
      ...(this.softwareRetry ? { softwareRetry: true as const } : {}),
    };
  }
}
