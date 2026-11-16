/**
 * Lazer's spinners: how many rotations they ask for and give a bonus for,
 * how the cursor turns them, and their result.
 *
 * Ported from osu!lazer's `Spinner`, `DrawableSpinner`,
 * `SpinnerRotationTracker`, `SpinnerSpinHistory` and `OsuModSpunOut`
 * (Copyright (c) ppy Pty Ltd <contact@ppy.sh>, MIT Licence).
 */

import type { Spinner } from '../../objects/types.ts';
import type { Vec2 } from '../../types.ts';
import { difficultyRange } from '../../beatmap/difficulty.ts';
import type { BaseResult } from '../results.ts';
import type { SpinnerModel, SpinnerSample, SpinnerSpin } from '../types.ts';

/** Rotations per minute needed to clear a spinner at OD 0, 5 and 10. */
const CLEAR_RPM = [90, 150, 225] as const;
/** Rotations per minute that also collect every bonus at OD 0, 5 and 10. */
const COMPLETE_RPM = [250, 380, 430] as const;
/** Rotations between clearing a spinner and the first bonus rotation. */
const BONUS_SPINS_GAP = 2;
/** What one bonus rotation is worth: the base score of a large bonus in lazer's `ScoreProcessor`. */
const LARGE_BONUS_SCORE = 50;
/** Allowance for floating-point error in the duration. */
const DURATION_ERROR = 0.0001;

/** The rotations a spinner asks for and rewards. */
export interface LazerSpinnerRequirement {
  /** Full rotations needed for a 300 (0: the spinner is hit by itself). */
  readonly spinsRequired: number;
  /** Rotations, from the first, that each give a small bonus (`smallBonus`). */
  readonly smallBonusSpins: number;
  /** Rotations after those that each give a large bonus (`largeBonus`). */
  readonly largeBonusSpins: number;
}

/** What `spinner` asks for at the given OD. */
export function lazerSpinnerRequirement(
  spinner: Pick<Spinner, 'time' | 'endTime'>,
  overallDifficulty: number,
): LazerSpinnerRequirement {
  const od = Math.fround(overallDifficulty);
  const minRps = difficultyRange(od, ...CLEAR_RPM) / 60;
  const maxRps = difficultyRange(od, ...COMPLETE_RPM) / 60;
  const seconds = (spinner.endTime - spinner.time) / 1000;
  const spinsRequired = Math.trunc(minRps * seconds + DURATION_ERROR);
  const maximumBonusSpins = Math.max(
    0,
    Math.trunc(maxRps * seconds + DURATION_ERROR) - spinsRequired - BONUS_SPINS_GAP,
  );
  return {
    spinsRequired,
    smallBonusSpins: spinsRequired + BONUS_SPINS_GAP,
    largeBonusSpins: maximumBonusSpins,
  };
}

/** The bonus rotations of a spinner: one tick each (`SpinnerTick`, `SpinnerBonusTick`). */
export function lazerSpinnerTicks(requirement: LazerSpinnerRequirement): number {
  return requirement.smallBonusSpins + requirement.largeBonusSpins;
}

/**
 * `SpinnerSpinHistory`: counts full rotations of 360 degrees, each from 0
 * in one direction. Turning back does not count, and neither does turning
 * forward again over ground already covered, so wiggling gains nothing.
 * Kept in single precision, as lazer does.
 */
class SpinHistory {
  private completed = 0;
  private accumulated = 0;
  private accumulatedAtCompletion = 0;
  /** The furthest the current rotation has gone, 0 to 360. */
  private currentMax = 0;

  /** Degrees counted: 360 per completed rotation plus the current one. */
  get total(): number {
    return Math.fround(360 * this.completed + this.currentMax);
  }

  report(delta: number): void {
    if (delta === 0) return;
    this.accumulated = Math.fround(this.accumulated + delta);
    const current = (): number => Math.fround(this.accumulated - this.accumulatedAtCompletion);
    this.currentMax = Math.max(this.currentMax, Math.abs(current()));
    while (this.currentMax >= 360) {
      const direction = Math.sign(current());
      this.completed++;
      this.accumulatedAtCompletion = Math.fround(this.accumulatedAtCompletion + direction * 360);
      this.currentMax = Math.abs(current());
    }
  }
}

export interface LazerSpinnerOptions {
  /** How fast beatmap time runs against real time (1.5 under DT). */
  readonly clockRate: number;
  /** Spun Out: the spinner turns by itself, a little faster than it asks for; the cursor does not turn it. */
  readonly spunOut: boolean;
}

/** The cursor's angle around `centre` in degrees, single precision: clockwise on screen is positive. */
function angleAround(centre: Readonly<Vec2>, cursor: Readonly<Vec2>): number {
  const dx = Math.fround(cursor.x - centre.x);
  const dy = Math.fround(cursor.y - centre.y);
  return Math.fround(-((Math.atan2(dx, dy) * 180) / Math.PI));
}

/** `delta` (degrees) brought into -180 to 180, the shorter way round. */
function shortestTurn(delta: number): number {
  if (delta > 180) return Math.fround(delta - 360);
  if (delta < -180) return Math.fround(delta + 360);
  return delta;
}

const PI32 = Math.fround(Math.PI);

/**
 * How one spinner turns under lazer's rules. At every frame from its start
 * to before its end, while a key is held, the cursor's turn around the
 * centre since the frame before (the shorter way round) counts, times the
 * clock rate: there is no speed limit, and rotations count in beatmap
 * time. The result: 300 once the required rotations are done, 100 past
 * 90 % of them, 50 past 75 %. Every full rotation gives a bonus tick until
 * they run out.
 */
export class LazerSpinnerModel implements SpinnerModel {
  readonly requiredSpins: number;
  private readonly centre: Readonly<Vec2>;
  private readonly startTime: number;
  private readonly endTime: number;
  private readonly requirement: LazerSpinnerRequirement;
  private readonly options: LazerSpinnerOptions;
  private readonly history = new SpinHistory();
  /** Rotations already rewarded with a tick. */
  private rewarded = 0;
  private signedDegrees = 0;
  /** The cursor's angle at the last frame; null before the first. */
  private lastAngle: number | null = null;

  constructor(
    spinner: Spinner,
    requirement: LazerSpinnerRequirement,
    options: LazerSpinnerOptions,
  ) {
    this.centre = spinner.stackedPosition;
    this.startTime = spinner.time;
    this.endTime = spinner.endTime;
    this.requirement = requirement;
    this.options = options;
    this.requiredSpins = requirement.spinsRequired;
  }

  get angle(): number {
    return (this.signedDegrees * Math.PI) / 180;
  }

  get totalRotation(): number {
    return (this.history.total * Math.PI) / 180;
  }

  get spins(): number {
    return Math.trunc(Math.fround(this.history.total / 360));
  }

  get progress(): number {
    return Math.min(1, this.unclampedProgress());
  }

  get cleared(): boolean {
    return this.unclampedProgress() >= 1;
  }

  /**
   * The spinner starts: a frame (at or after its start) turns it from where
   * the cursor was at the frame before.
   */
  start(sample: SpinnerSample): readonly SpinnerSpin[] {
    if (sample.previousCursor !== undefined) {
      this.lastAngle = angleAround(this.centre, sample.previousCursor);
    }
    return this.update(sample);
  }

  update(sample: SpinnerSample): readonly SpinnerSpin[] {
    // Only frames turn the spinner; the sample at its end comes after its last one.
    if (sample.previousFrameTime === undefined) return [];
    const angle = angleAround(this.centre, sample.cursor);
    const turn = this.lastAngle === null ? 0 : shortestTurn(Math.fround(angle - this.lastAngle));
    this.lastAngle = angle;
    if (sample.time < this.startTime || sample.time >= this.endTime) return [];
    if (this.options.spunOut) {
      // Spun Out stops the spinner from receiving the cursor: only the
      // automatic turn counts.
      if (sample.previousFrameTime !== null) {
        this.turn(this.spunOutTurn(sample.time - sample.previousFrameTime));
      }
    } else if (sample.held) {
      this.turn(turn);
    }
    return this.reward();
  }

  result(): BaseResult {
    const progress = this.unclampedProgress();
    if (progress >= 1) return 300;
    if (progress > 0.9) return 100;
    if (progress > 0.75) return 50;
    return 0;
  }

  private unclampedProgress(): number {
    const required = this.requirement.spinsRequired;
    if (required === 0) return 1;
    return Math.fround(Math.fround(this.history.total / 360) / required);
  }

  /**
   * Spun Out's own turn over `interval` beatmap milliseconds, in degrees
   * before the clock rate: 1.01 times the required rotations over the
   * spinner's length, at real-time speed.
   */
  private spunOutTurn(interval: number): number {
    const duration = this.endTime - this.startTime;
    const speed = Math.fround((1.01 * this.requirement.spinsRequired) / duration);
    const realInterval = Math.fround(interval / this.options.clockRate);
    const radians = Math.fround(Math.fround(Math.fround(realInterval * speed) * PI32) * 2);
    return Math.fround((radians * 180) / Math.PI);
  }

  /** Adds a turn of `degrees`, scaled by the clock rate. */
  private turn(degrees: number): void {
    const delta = Math.fround(degrees * Math.abs(this.options.clockRate));
    this.signedDegrees += delta;
    this.history.report(delta);
  }

  /** The ticks of the rotations completed since the last call. */
  private reward(): readonly SpinnerSpin[] {
    const spins = Math.trunc(Math.fround(this.history.total / 360));
    const ticks = lazerSpinnerTicks(this.requirement);
    const rewarded: SpinnerSpin[] = [];
    while (this.rewarded < spins && this.rewarded < ticks) {
      this.rewarded++;
      const bonus = this.rewarded > this.requirement.smallBonusSpins;
      // `DrawableSpinner.CurrentBonusScore`: the bonus rotations so far, each worth a large bonus.
      const bonusSpins = bonus ? this.rewarded - this.requirement.smallBonusSpins : 0;
      rewarded.push({
        spins: this.rewarded,
        cleared: this.rewarded === this.requirement.spinsRequired,
        bonus,
        result: bonus ? 'largeBonus' : 'smallBonus',
        bonusScore: bonusSpins * LARGE_BONUS_SCORE,
        bonusMax: bonus && bonusSpins === this.requirement.largeBonusSpins,
      });
    }
    return rewarded;
  }
}

/**
 * The window (ms) of lazer's RPM display (`SpinnerSpmCalculator.spm_count_duration`, Copyright
 * (c) ppy Pty Ltd, MIT Licence; see THIRD_PARTY_NOTICES.md).
 */
export const LAZER_RPM_WINDOW = 595;
