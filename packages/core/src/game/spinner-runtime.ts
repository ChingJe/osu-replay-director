/**
 * A spinner while the engine plays it: how the cursor turns it, how its
 * rotations are counted and its RPM display. What it asks for and gives
 * comes from the rule set (`SpinnerRequirement`); scoring stays with the
 * engine.
 */

import type { Spinner } from '../objects/types.ts';
import { SPINNER_MAX_SPEED, spinnerProgress } from '../rules/spinner.ts';
import type { HitResult, SpinnerRequirement } from '../rules/types.ts';
import type { Vec2 } from '../types.ts';
import type { SpinnerSpinEvent, SpinnerState } from './types.ts';

/**
 * How far (in radians) the cursor may get ahead of the spinner before the
 * excess is dropped. The spinner turns at most `SPINNER_MAX_SPEED`; a cursor
 * that is faster pulls it along at that speed, and once the cursor stops the
 * spinner coasts for at most this lead.
 */
export const SPINNER_MAX_LEAD = Math.PI;

/** Length of the window over which a spinner's RPM is averaged. */
export const SPINNER_RPM_WINDOW = 600;

const TWO_PI = Math.PI * 2;

type MutableSpinnerState = { -readonly [K in keyof SpinnerState]: SpinnerState[K] };

/** A full rotation a spinner completed; the engine scores it and makes it an event. */
export type CompletedSpin = Omit<SpinnerSpinEvent, 'scoreGained'>;

export interface SpinnerRuntime {
  readonly spinner: Spinner;
  readonly requirement: SpinnerRequirement;
  readonly state: MutableSpinnerState;
  /** Angle of the cursor around the centre at its last sample. */
  cursorAngle: number;
  /**
   * Angle the spinner (`state.angle`) is turning towards: where the cursor
   * has led it, in the same unwrapped radians.
   */
  target: number;
  /** Time up to which the spinner has been turned. */
  lastUpdate: number;
  /** Next time on the update grid, `Infinity` once past the spinner's end. */
  nextUpdate: number;
  /** `state.angle` at the completion of the last full rotation. */
  angleAtLastSpin: number;
  /** Furthest the current rotation has got from `angleAtLastSpin`, 0 to 2π. */
  currentSpinMax: number;
  /** History of `totalRotation` for the RPM display, oldest first. */
  readonly history: { time: number; rotation: number }[];
}

export function createSpinnerRuntime(
  spinner: Spinner,
  requirement: SpinnerRequirement,
): SpinnerRuntime {
  const requiredSpins = requirement.requiredSpins;
  return {
    spinner,
    requirement,
    state: {
      kind: 'spinner',
      result: null,
      judgedTime: null,
      requiredSpins,
      angle: 0,
      totalRotation: 0,
      spins: 0,
      progress: spinnerProgress(0, requiredSpins),
      cleared: requiredSpins === 0,
      rpm: 0,
    },
    cursorAngle: 0,
    target: 0,
    lastUpdate: spinner.time,
    nextUpdate: Number.POSITIVE_INFINITY,
    angleAtLastSpin: 0,
    currentSpinMax: 0,
    history: [],
  };
}

function cursorAngleAround(cursor: Readonly<Vec2>, centre: Readonly<Vec2>): number {
  return Math.atan2(cursor.y - centre.y, cursor.x - centre.x);
}

/** Starts measuring from where the cursor and the spinner are now. */
export function resetSpinnerReference(
  spinner: SpinnerRuntime,
  cursor: Readonly<Vec2>,
  time: number,
): void {
  spinner.cursorAngle = cursorAngleAround(cursor, spinner.spinner.stackedPosition);
  spinner.target = spinner.state.angle;
  spinner.lastUpdate = time;
}

/**
 * The spinner starts at `time`: the RPM history begins, and with a
 * `gridInterval` the update grid. A spinner turns towards the cursor at
 * every input and on that grid, counted from its start (see
 * `RuleSet.evaluation`).
 */
export function startSpinner(
  spinner: SpinnerRuntime,
  cursor: Readonly<Vec2>,
  time: number,
  gridInterval: number | null,
): void {
  resetSpinnerReference(spinner, cursor, time);
  const firstUpdate = gridInterval === null ? Number.POSITIVE_INFINITY : time + gridInterval;
  spinner.nextUpdate =
    firstUpdate < spinner.spinner.endTime ? firstUpdate : Number.POSITIVE_INFINITY;
  spinner.history.push({ time, rotation: 0 });
}

/** Moves on to the next time on the update grid. */
export function advanceUpdateGrid(spinner: SpinnerRuntime, gridInterval: number): void {
  spinner.nextUpdate += gridInterval;
  if (spinner.nextUpdate >= spinner.spinner.endTime) {
    spinner.nextUpdate = Number.POSITIVE_INFINITY;
  }
}

/**
 * The spinner has ended (after its last turn): it stops, and the result is
 * the fraction of the required rotations completed.
 */
export function endSpinner(spinner: SpinnerRuntime): HitResult {
  spinner.nextUpdate = Number.POSITIVE_INFINITY;
  spinner.state.rpm = 0;
  spinner.history.length = 0;
  const progress = spinnerProgress(
    spinner.state.totalRotation / TWO_PI,
    spinner.state.requiredSpins,
  );
  return spinner.requirement.result(progress);
}

/**
 * Accounts for a new cursor position on an active spinner: while a key is
 * held, the cursor's angle change (the shortest way round) leads the
 * spinner's target along, at most `SPINNER_MAX_LEAD` ahead of the spinner.
 */
export function leadSpinner(spinner: SpinnerRuntime, cursor: Readonly<Vec2>, held: boolean): void {
  const angle = cursorAngleAround(cursor, spinner.spinner.stackedPosition);
  let delta = angle - spinner.cursorAngle;
  spinner.cursorAngle = angle;
  if (!held) return;

  if (delta > Math.PI) delta -= TWO_PI;
  else if (delta < -Math.PI) delta += TWO_PI;
  const centre = spinner.state.angle;
  spinner.target = Math.min(
    centre + SPINNER_MAX_LEAD,
    Math.max(centre - SPINNER_MAX_LEAD, spinner.target + delta),
  );
}

/**
 * Turns an active spinner towards its target for the time since it was last
 * turned, at no more than the speed cap, and counts the rotation. Returns
 * the full rotations completed (the caller scores them).
 *
 * Counting follows osu!lazer's `SpinnerSpinHistory` (Copyright (c) ppy Pty
 * Ltd, MIT Licence): the angle is signed, and within the current rotation
 * only progress beyond the furthest point reached so far counts. Wiggling back and forth therefore earns nothing,
 * and after a change of direction the partial rotation has to be undone
 * before the new direction makes progress.
 */
export function turnSpinner(spinner: SpinnerRuntime, time: number, held: boolean): CompletedSpin[] {
  const spins: CompletedSpin[] = [];
  const elapsed = time - spinner.lastUpdate;
  spinner.lastUpdate = time;
  if (!held || !(elapsed > 0)) return spins;

  const state = spinner.state;
  const cap = SPINNER_MAX_SPEED * elapsed;
  const delta = Math.min(cap, Math.max(-cap, spinner.target - state.angle));
  if (delta === 0) return spins;
  state.angle += delta;

  let current = state.angle - spinner.angleAtLastSpin;
  if (Math.abs(current) <= spinner.currentSpinMax) return spins;
  spinner.currentSpinMax = Math.abs(current);
  while (spinner.currentSpinMax >= TWO_PI) {
    spinner.angleAtLastSpin += current < 0 ? -TWO_PI : TWO_PI;
    current = state.angle - spinner.angleAtLastSpin;
    spinner.currentSpinMax = Math.abs(current);

    state.spins++;
    const bonus = spinner.requirement.isBonusSpin(state.spins);
    const cleared = state.spins === state.requiredSpins;
    if (cleared) state.cleared = true;
    spins.push({
      type: 'spinnerSpin',
      time,
      objectIndex: spinner.spinner.index,
      spins: state.spins,
      requiredSpins: state.requiredSpins,
      cleared,
      bonus,
    });
  }

  state.totalRotation = TWO_PI * state.spins + spinner.currentSpinMax;
  state.progress = Math.min(1, spinnerProgress(state.totalRotation / TWO_PI, state.requiredSpins));
  spinner.history.push({ time, rotation: state.totalRotation });
  return spins;
}

/** Updates the RPM display: the rotation over the last `SPINNER_RPM_WINDOW` ms up to `now`. */
export function refreshSpinnerRpm(spinner: SpinnerRuntime, now: number): void {
  const history = spinner.history;
  const cutoff = now - SPINNER_RPM_WINDOW;
  // Keep one entry at or before the cutoff as the baseline.
  while (history.length >= 2 && history[1]!.time <= cutoff) history.shift();
  const baseline = history[0]!;
  const span = now - Math.max(cutoff, baseline.time);
  const rotation = spinner.state.totalRotation - baseline.rotation;
  spinner.state.rpm = span > 0 ? (rotation / TWO_PI / span) * 60000 : 0;
}
