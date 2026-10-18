/**
 * Stable's health bar while the engine plays: judgements change it, and
 * between them it drains, except in breaks and outside the objects. Health
 * reaching 0 fails the player, unless NF is on.
 */

import type { ProcessedBeatmap } from '../../objects/types.ts';
import { drainRanges, timeAfterWithinRanges, timeWithinRanges } from '../drain-ranges.ts';
import type { TimeRange } from '../drain-ranges.ts';
import { hasMod } from '../mods.ts';
import type { AppliedMod } from '../mods.ts';
import { isHit } from '../results.ts';
import type { HealthProcessor, Judgement } from '../types.ts';
import {
  HEALTH_CONSTANTS,
  healthChangeForResult,
  healthChangeForSliderPoint,
  healthDrainPerMs,
} from './health.ts';

/**
 * Health is always derived from its value at the last judgement (the
 * anchor) and the drain time since, never accumulated call by call, so it
 * does not depend on how often the engine is advanced.
 */
export class StableHealthProcessor implements HealthProcessor {
  private readonly hp: number;
  private readonly noFail: boolean;
  private readonly drainPerMs: number;
  private readonly drainRanges: readonly TimeRange[];
  private current: number = HEALTH_CONSTANTS.initial;
  /** Health right after the last judgement that changed it, and when that was. */
  private anchor: number = HEALTH_CONSTANTS.initial;
  private anchorTime = Number.NEGATIVE_INFINITY;

  constructor(beatmap: ProcessedBeatmap, mods: readonly AppliedMod[]) {
    const objects = beatmap.hitObjects;
    const first = objects[0];
    let lastEnd = Number.NEGATIVE_INFINITY;
    for (const object of objects) lastEnd = Math.max(lastEnd, object.endTime);
    this.hp = beatmap.difficulty.hpDrainRate;
    this.noFail = hasMod(mods, 'NF');
    this.drainPerMs = healthDrainPerMs(this.hp);
    this.drainRanges = first ? drainRanges(first.time, lastEnd, beatmap.breaks) : [];
  }

  get value(): number {
    return this.current;
  }

  /**
   * The 300s, 100s, 50s and misses of circles, sliders and spinners and
   * every slider scoring point but the tail change health; spinner
   * rotations do not.
   */
  apply(judgement: Judgement, time: number): boolean {
    switch (judgement.type) {
      case 'object':
        if (typeof judgement.result !== 'number') return false;
        this.change(healthChangeForResult(judgement.result, this.hp), time);
        break;
      case 'sliderPoint':
        if (judgement.point.kind === 'tail') return false;
        this.change(healthChangeForSliderPoint(isHit(judgement.result), this.hp), time);
        break;
      case 'spinnerSpin':
        return false;
    }
    return this.current <= 0 && !this.noFail;
  }

  /**
   * With NF the health stays at 0 when it runs out, and null is returned.
   */
  drainTo(time: number, notBefore: number): number | null {
    const drainTime = timeWithinRanges(this.drainRanges, this.anchorTime, time);
    const health = this.anchor - drainTime * this.drainPerMs;
    if (health > 0 || drainTime <= 0) {
      this.current = health;
      return null;
    }
    if (this.noFail) {
      this.set(0, time);
      return null;
    }
    const emptyTime =
      timeAfterWithinRanges(this.drainRanges, this.anchorTime, this.anchor / this.drainPerMs) ??
      time;
    const failTime = Math.min(time, Math.max(emptyTime, notBefore));
    this.set(0, failTime);
    return failTime;
  }

  /** Sets the health at `time`; draining goes on from there. */
  private set(health: number, time: number): void {
    this.current = health;
    this.anchor = health;
    this.anchorTime = time;
  }

  /** Changes the health by `delta` at `time`, within 0 to 1. */
  private change(delta: number, time: number): void {
    this.set(Math.min(1, Math.max(0, this.current + delta)), time);
  }
}
