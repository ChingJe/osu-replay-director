/**
 * How a spinner turns under stable's rules, following the documented
 * behaviour of stable and confirmed against its replays (see the replay
 * verification tool).
 *
 * The spinner does not follow the cursor directly: it has a speed of its
 * own that moves towards the cursor's angular speed by a limited amount per
 * millisecond, and turns by that speed at every frame. In order:
 *
 * - Only frames strictly between the spinner's start and end (both in whole
 *   milliseconds) turn it. The first such frame only notes the cursor's
 *   angle (builds before 2019-05-10 measure it from angle 0 instead).
 * - At a frame the spinner first turns by its current speed times the time
 *   since the previous frame (beatmap milliseconds), then updates its
 *   speed: the cursor's turn since the previous frame (the shorter way
 *   round) over the measuring interval is the target, and the speed moves
 *   towards it by at most `0.00008 + max(0, (5000 - duration) / 2,000,000)`
 *   rad/ms per real millisecond, up to 0.05 rad per real millisecond.
 * - The measuring interval is 1000/60 real milliseconds, as if the game ran
 *   at 60 frames a second, unless frames come slower than that: when the
 *   running average of the real frame intervals is more than 1.04 times it,
 *   the frame's own real interval is used.
 * - A frame at which the cursor's angle has not changed divides the
 *   previous target by 3; a second such frame in a row makes it 0. Without
 *   a key held the target is 0 and the spinner does not count its turn.
 * - The turns add up (in single precision, as stable keeps them) to the
 *   counted rotation; every time it passes another multiple of pi, a half
 *   rotation is counted.
 * - With Spun Out the speed is fixed at 0.03 rad/ms and no key is needed.
 */

import type { Spinner } from '../../objects/types.ts';
import type { Vec2 } from '../../types.ts';
import type { BaseResult } from '../results.ts';
import type { SpinnerModel, SpinnerSample, SpinnerSpin } from '../types.ts';
import { SPINNER_BONUS_SCORE, halfSpinScore, spinnerDuration } from './spinner.ts';
import type { SpinnerRequirement } from './spinner.ts';

/** Fastest the spinner turns, in radians per real millisecond. */
export const SPINNER_MAX_SPEED = 0.05;

/** The fixed speed of Spun Out, in radians per millisecond. */
export const SPUN_OUT_SPEED = 0.03;

/** The interval over which the cursor's speed is measured: one frame at 60 fps. */
const MEASURING_INTERVAL = 1000 / 60;

/** Frames slower than this many measuring intervals (on average) are measured over their own. */
const SLOW_FRAME_FACTOR = 1.04;

/** Weight of a new real frame interval in the running average of them. */
const FRAME_AVERAGE_WEIGHT = 0.3;

/** The least the speed may change per real millisecond, in rad/ms. */
const BASE_ACCELERATION = 0.00008;

/** Spinners shorter than this (ms) may change their speed faster. */
const SHORT_SPINNER = 5000;

/** Per millisecond a spinner is shorter than `SHORT_SPINNER`, its speed may change this much more. */
const SHORT_SPINNER_ACCELERATION = 1 / 2_000_000;

/** A still frame divides the target speed by this; a second one in a row stops it. */
const STILL_FRAME_DIVISOR = 3;

const PI32 = Math.fround(Math.PI);

export interface StableSpinnerOptions {
  /** How fast beatmap time runs against real time (1.5 under DT). */
  readonly clockRate: number;
  /** Spun Out: a fixed speed, no input needed. */
  readonly spunOut: boolean;
  /** Builds before 2019-05-10: the first frame's turn is measured from angle 0. */
  readonly oldFirstFrame: boolean;
}

/** The cursor's angle around `centre`; growing angles turn clockwise on screen. */
function angleAround(centre: Readonly<Vec2>, cursor: Readonly<Vec2>): number {
  return Math.atan2(cursor.y - centre.y, cursor.x - centre.x);
}

/** `angle` brought into [-pi, pi): the shorter way round. */
function shortestTurn(angle: number): number {
  const turn = (angle + Math.PI) % (2 * Math.PI);
  return (turn < 0 ? turn + 2 * Math.PI : turn) - Math.PI;
}

export class StableSpinnerModel implements SpinnerModel {
  readonly requiredSpins: number;

  private readonly centre: Readonly<Vec2>;
  /** Start and end in whole milliseconds. */
  private readonly startTime: number;
  private readonly endTime: number;
  private readonly requirement: SpinnerRequirement;
  private readonly options: StableSpinnerOptions;
  /** Most the speed may change per real millisecond. */
  private readonly acceleration: number;

  private signedAngle = 0;
  /** Counted rotation, kept in single precision. */
  private rotation = 0;
  private halfSpins = 0;
  /** Bonus rotations so far: the game's bonus counter shows 1000 for each. */
  private bonusRotations = 0;
  /** The spinner's own speed, rad per real millisecond (signed). */
  private speed = 0;
  /** What the speed moves towards (signed). */
  private target = 0;
  /** Frames in a row at which the cursor's angle stayed the same. */
  private stillFrames = 0;
  /** The cursor's angle at the last frame inside the spinner; null before the first. */
  private cursorAngle: number | null;
  /** Time of the last sample. */
  private lastTime: number | null = null;
  /** Running average of the real frame intervals. */
  private averageInterval = MEASURING_INTERVAL;

  constructor(spinner: Spinner, requirement: SpinnerRequirement, options: StableSpinnerOptions) {
    this.centre = spinner.stackedPosition;
    this.startTime = Math.trunc(spinner.time);
    this.endTime = Math.trunc(spinner.endTime);
    this.requirement = requirement;
    this.options = options;
    this.requiredSpins = requirement.clearAt / 2;
    const duration = spinnerDuration(spinner);
    this.acceleration =
      BASE_ACCELERATION + Math.max(0, SHORT_SPINNER - duration) * SHORT_SPINNER_ACCELERATION;
    this.cursorAngle = options.oldFirstFrame ? 0 : null;
  }

  get angle(): number {
    return this.signedAngle;
  }

  get totalRotation(): number {
    return this.rotation;
  }

  get spins(): number {
    return this.halfSpins / 2;
  }

  get progress(): number {
    const { clearAt } = this.requirement;
    return clearAt === 0 ? 1 : Math.min(1, this.halfSpins / clearAt);
  }

  get cleared(): boolean {
    return this.halfSpins >= this.requirement.clearAt;
  }

  start(sample: SpinnerSample): readonly SpinnerSpin[] {
    return this.update(sample);
  }

  update(sample: SpinnerSample): readonly SpinnerSpin[] {
    const previous = sample.previousFrameTime ?? this.lastTime;
    this.lastTime = sample.time;
    // Only frames turn the spinner, and only strictly inside it.
    if (sample.previousFrameTime === undefined) return [];
    if (sample.time <= this.startTime || sample.time >= this.endTime) return [];
    const interval = previous === null ? 0 : sample.time - previous;
    if (this.options.spunOut) return this.turn(SPUN_OUT_SPEED * interval);

    const turned = this.speed * interval;
    const cursorAngle = angleAround(this.centre, sample.cursor);
    const lastAngle = this.cursorAngle;
    this.cursorAngle = cursorAngle;
    const realInterval = interval / this.options.clockRate;
    if (lastAngle !== null && realInterval > 0) this.measure(cursorAngle - lastAngle, realInterval);
    if (!sample.held) this.target = 0;
    this.accelerate(realInterval);
    return sample.held ? this.turn(turned) : [];
  }

  result(): BaseResult {
    return this.requirement.result(this.halfSpins);
  }

  /** Sets the target speed from the cursor's turn `delta` over the last `realInterval` ms. */
  private measure(delta: number, realInterval: number): void {
    this.averageInterval += (realInterval - this.averageInterval) * FRAME_AVERAGE_WEIGHT;
    const over =
      this.averageInterval > MEASURING_INTERVAL * SLOW_FRAME_FACTOR
        ? realInterval
        : MEASURING_INTERVAL;
    const turn = shortestTurn(delta);
    if (turn === 0) {
      this.stillFrames++;
      this.target = this.stillFrames >= 2 ? 0 : this.target / STILL_FRAME_DIVISOR;
    } else {
      this.stillFrames = 0;
      this.target = turn / over;
    }
  }

  /** Moves the speed towards the target over `realInterval` ms, within the cap. */
  private accelerate(realInterval: number): void {
    const step = this.acceleration * realInterval;
    const change = Math.max(-step, Math.min(step, this.target - this.speed));
    this.speed = Math.max(-SPINNER_MAX_SPEED, Math.min(SPINNER_MAX_SPEED, this.speed + change));
  }

  /** Turns the spinner by `amount` radians (signed) and counts the half rotations it completes. */
  private turn(amount: number): readonly SpinnerSpin[] {
    if (amount === 0) return [];
    this.signedAngle += amount;
    this.rotation = Math.fround(this.rotation + Math.fround(Math.abs(amount)));
    const counted = Math.trunc(Math.fround(this.rotation / PI32));
    const spins: SpinnerSpin[] = [];
    while (this.halfSpins < counted) {
      this.halfSpins++;
      const score = halfSpinScore(this.halfSpins, this.requirement.halfSpins);
      if (score === 'bonus') this.bonusRotations++;
      spins.push({
        spins: this.halfSpins / 2,
        cleared: this.halfSpins === this.requirement.clearAt,
        bonus: score === 'bonus',
        result: score === 'bonus' ? 'largeBonus' : score === 'spin' ? 'smallBonus' : 'ignoreHit',
        bonusScore: score === 'bonus' ? this.bonusRotations * SPINNER_BONUS_SCORE : 0,
        bonusMax: false,
      });
    }
    return spins;
  }
}
