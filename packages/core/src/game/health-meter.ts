/**
 * The health bar while the engine plays: judgements change it, and between
 * them it drains, except in breaks and outside the objects.
 */

import type { ProcessedBeatmap } from '../objects/types.ts';
import {
  HEALTH_CONSTANTS,
  drainRanges,
  healthDrainPerMs,
  timeAfterWithinRanges,
  timeWithinRanges,
} from '../rules/health.ts';
import type { TimeRange } from '../rules/health.ts';

/**
 * Health is always derived from its value at the last judgement (the
 * anchor) and the drain time since, never accumulated call by call, so it
 * does not depend on how often the engine is advanced.
 */
export class HealthMeter {
  private readonly drainPerMs: number;
  private readonly drainRanges: readonly TimeRange[];
  private current: number = HEALTH_CONSTANTS.initial;
  /** Health right after the last judgement that changed it, and when that was. */
  private anchor: number = HEALTH_CONSTANTS.initial;
  private anchorTime = Number.NEGATIVE_INFINITY;

  constructor(beatmap: ProcessedBeatmap) {
    const objects = beatmap.hitObjects;
    const first = objects[0];
    let lastEnd = Number.NEGATIVE_INFINITY;
    for (const object of objects) lastEnd = Math.max(lastEnd, object.endTime);
    this.drainPerMs = healthDrainPerMs(beatmap.difficulty.hpDrainRate);
    this.drainRanges = first ? drainRanges(first.time, lastEnd, beatmap.breaks) : [];
  }

  /** 0 to 1. */
  get value(): number {
    return this.current;
  }

  /** Sets the health at `time`; draining goes on from there. */
  set(health: number, time: number): void {
    this.current = health;
    this.anchor = health;
    this.anchorTime = time;
  }

  /** Changes the health by `delta` at `time`, within 0 to 1. */
  change(delta: number, time: number): void {
    this.set(Math.min(1, Math.max(0, this.current + delta)), time);
  }

  /**
   * Drains up to `time`. Returns null, or, when the health runs out on the
   * way and `noFail` is off, the time it does (the health is then left for
   * the caller to set). With `noFail` it stays at 0.
   */
  drainTo(time: number, noFail: boolean): number | null {
    const drainTime = timeWithinRanges(this.drainRanges, this.anchorTime, time);
    const health = this.anchor - drainTime * this.drainPerMs;
    if (health > 0 || drainTime <= 0) {
      this.current = health;
      return null;
    }
    if (noFail) {
      this.set(0, time);
      return null;
    }
    return (
      timeAfterWithinRanges(this.drainRanges, this.anchorTime, this.anchor / this.drainPerMs) ??
      time
    );
  }
}
