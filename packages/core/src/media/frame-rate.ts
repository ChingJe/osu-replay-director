/**
 * The frame rate of a video from the time between its frames: the average over the whole video
 * and the extremes, and whether the time varies by more than a rounding of the file's clock
 * (a variable frame rate, as phones and screen recorders make). The last frame's duration is
 * left out of the extremes: it is often only the rest of the file.
 */

import type { FrameRateFacts } from './facts.ts';

/** The variation, as a share of the average time between frames, up to which a rate is constant. */
const STEADY_SHARE = 0.1;

export class FrameRateCounter {
  #count = 0;
  #ticks = 0;
  #min = Number.POSITIVE_INFINITY;
  #max = 0;
  /** The duration of the latest frame, not yet part of the extremes. */
  #last: number | null = null;

  /** Adds `many` frames of `delta` ticks each. */
  add(delta: number, many = 1): void {
    if (many <= 0 || !(delta >= 0)) return;
    if (delta === 0) {
      // A frame of no duration still is a frame (a count of packets includes it).
      this.#count += many;
      return;
    }
    if (this.#last !== null) this.#extreme(this.#last);
    if (many > 1) this.#extreme(delta);
    this.#last = delta;
    this.#count += many;
    this.#ticks += delta * many;
  }

  #extreme(delta: number): void {
    this.#min = Math.min(this.#min, delta);
    this.#max = Math.max(this.#max, delta);
  }

  get frames(): number {
    return this.#count;
  }

  /** How long the frames lasted together, ticks. */
  get ticks(): number {
    return this.#ticks;
  }

  /**
   * The rates, for a clock of `ticksPerSecond`; `quantum` is the rounding of the clock in
   * ticks (a time given in whole milliseconds is off by one). Null when there are no frames.
   */
  result(ticksPerSecond: number, quantum = 1): FrameRateFacts | null {
    if (this.#count === 0 || this.#ticks <= 0) return null;
    const mean = this.#ticks / this.#count;
    const average = ticksPerSecond / mean;
    if (!Number.isFinite(this.#min))
      return { average, min: average, max: average, variable: false };
    return {
      average,
      min: ticksPerSecond / this.#max,
      max: ticksPerSecond / this.#min,
      variable: this.#max - this.#min > Math.max(quantum, STEADY_SHARE * mean),
    };
  }
}
