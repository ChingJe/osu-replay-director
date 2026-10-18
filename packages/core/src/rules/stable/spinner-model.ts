/**
 * How a spinner turns under the rules the engine models for stable: the
 * spinner follows the cursor's angle while a key is held, at no more than a
 * speed cap, and its rotations are counted in one direction at a time.
 *
 * Counting follows osu!lazer's `SpinnerSpinHistory` (Copyright (c) ppy Pty
 * Ltd, MIT Licence): the angle is signed, and within the current rotation
 * only progress beyond the furthest point reached so far counts. Wiggling
 * back and forth therefore earns nothing, and after a change of direction
 * the partial rotation has to be undone before the new direction makes
 * progress. Stable itself counts half rotations with a smoothed speed; this
 * model is a known approximation of it.
 */

import type { Spinner } from '../../objects/types.ts';
import type { Vec2 } from '../../types.ts';
import type { BaseResult } from '../results.ts';
import { spinnerProgress } from '../spinner.ts';
import type { SpinnerModel, SpinnerSample, SpinnerSpin } from '../types.ts';
import type { SpinnerRequirement } from './spinner.ts';

/** Fastest rotation that is counted, in radians per millisecond (about 477 RPM). */
export const SPINNER_MAX_SPEED = 0.05;

/**
 * How far (in radians) the cursor may get ahead of the spinner before the
 * excess is dropped. The spinner turns at most `SPINNER_MAX_SPEED`; a cursor
 * that is faster pulls it along at that speed, and once the cursor stops the
 * spinner coasts for at most this lead.
 */
export const SPINNER_MAX_LEAD = Math.PI;

const TWO_PI = Math.PI * 2;

function cursorAngleAround(cursor: Readonly<Vec2>, centre: Readonly<Vec2>): number {
  return Math.atan2(cursor.y - centre.y, cursor.x - centre.x);
}

export class StableSpinnerModel implements SpinnerModel {
  readonly requiredSpins: number;
  angle = 0;
  totalRotation = 0;
  spins = 0;
  progress: number;
  cleared: boolean;

  private readonly spinner: Spinner;
  private readonly requirement: SpinnerRequirement;
  /** Angle of the cursor around the centre at its last sample. */
  private cursorAngle = 0;
  /**
   * Angle the spinner (`angle`) is turning towards: where the cursor has led
   * it, in the same unwrapped radians.
   */
  private target = 0;
  /** Time up to which the spinner has been turned. */
  private lastUpdate: number;
  /** Whether a key has been held since `lastUpdate`. */
  private held = false;
  /** `angle` at the completion of the last full rotation. */
  private angleAtLastSpin = 0;
  /** Furthest the current rotation has got from `angleAtLastSpin`, 0 to 2π. */
  private currentSpinMax = 0;

  constructor(spinner: Spinner, requirement: SpinnerRequirement) {
    this.spinner = spinner;
    this.requirement = requirement;
    this.requiredSpins = requirement.requiredSpins;
    this.progress = spinnerProgress(0, this.requiredSpins);
    this.cleared = this.requiredSpins === 0;
    this.lastUpdate = spinner.time;
  }

  start(sample: SpinnerSample): void {
    this.held = sample.held;
    this.resetReference(sample.cursor, sample.time);
  }

  /**
   * Turns towards the target up to `sample.time` with the holding since the
   * last sample. Then, when the holding changes, measuring starts again from
   * the new cursor (rotation only counts while held, and letting go drops
   * whatever lead the cursor had); otherwise, while held, the cursor's
   * angle change leads the target along.
   */
  update(sample: SpinnerSample): SpinnerSpin[] {
    const spins = this.turn(sample.time);
    if (sample.held !== this.held) {
      this.held = sample.held;
      this.resetReference(sample.cursor, sample.time);
    } else {
      this.follow(sample.cursor);
    }
    return spins;
  }

  /** The fraction of the required rotations completed decides. */
  result(): BaseResult {
    return this.requirement.result(
      spinnerProgress(this.totalRotation / TWO_PI, this.requiredSpins),
    );
  }

  /**
   * While a key is held, the cursor's angle change (the shortest way round)
   * leads the spinner's target along, at most `SPINNER_MAX_LEAD` ahead of
   * the spinner.
   */
  private follow(cursor: Readonly<Vec2>): void {
    const angle = cursorAngleAround(cursor, this.spinner.stackedPosition);
    let delta = angle - this.cursorAngle;
    this.cursorAngle = angle;
    if (!this.held) return;

    if (delta > Math.PI) delta -= TWO_PI;
    else if (delta < -Math.PI) delta += TWO_PI;
    const centre = this.angle;
    this.target = Math.min(
      centre + SPINNER_MAX_LEAD,
      Math.max(centre - SPINNER_MAX_LEAD, this.target + delta),
    );
  }

  /**
   * Turns towards the target for the time since the last turn, at no more
   * than the speed cap, and counts the rotation.
   */
  private turn(time: number): SpinnerSpin[] {
    const spins: SpinnerSpin[] = [];
    const elapsed = time - this.lastUpdate;
    this.lastUpdate = time;
    if (!this.held || !(elapsed > 0)) return spins;

    const cap = SPINNER_MAX_SPEED * elapsed;
    const delta = Math.min(cap, Math.max(-cap, this.target - this.angle));
    if (delta === 0) return spins;
    this.angle += delta;

    let current = this.angle - this.angleAtLastSpin;
    if (Math.abs(current) <= this.currentSpinMax) return spins;
    this.currentSpinMax = Math.abs(current);
    while (this.currentSpinMax >= TWO_PI) {
      this.angleAtLastSpin += current < 0 ? -TWO_PI : TWO_PI;
      current = this.angle - this.angleAtLastSpin;
      this.currentSpinMax = Math.abs(current);

      this.spins++;
      const bonus = this.requirement.isBonusSpin(this.spins);
      const cleared = this.spins === this.requiredSpins;
      if (cleared) this.cleared = true;
      spins.push({
        spins: this.spins,
        cleared,
        bonus,
        result: bonus ? 'largeBonus' : 'smallBonus',
      });
    }

    this.totalRotation = TWO_PI * this.spins + this.currentSpinMax;
    this.progress = Math.min(1, spinnerProgress(this.totalRotation / TWO_PI, this.requiredSpins));
    return spins;
  }

  /** Starts measuring from where the cursor and the spinner are now. */
  private resetReference(cursor: Readonly<Vec2>, time: number): void {
    this.cursorAngle = cursorAngleAround(cursor, this.spinner.stackedPosition);
    this.target = this.angle;
    this.lastUpdate = time;
  }
}
