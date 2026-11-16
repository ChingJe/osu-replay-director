/**
 * What the legacy skin's combo counter shows over a play: the number lags a
 * new combo by 160 ms while an enlarged copy of the new number pops out
 * behind it, the number bumps when it catches up, and a combo lost rolls
 * down by 20 ms per point.
 *
 * Follows osu!lazer's `LegacyDefaultComboCounter` (Copyright (c) ppy Pty
 * Ltd, MIT Licence; see THIRD_PARTY_NOTICES.md). The counter there is a
 * state machine driven by combo changes and a scheduled step; the whole
 * play is run through it once (`buildComboTrack`) and looked up by time, so
 * the view is the same however the playback got to a time.
 */

import type { RulesClient, ValueEntry } from '@ord/core';
import { easeInQuad, easeOutQuad, clamp01, progress } from './easing.ts';

/** The big pop-out copy of the new number: how long it takes to shrink and fade. */
export const COMBO_POP_DURATION = 300;
/** The pop-out copy's size at its start, as a multiple of the number's. */
export const COMBO_POP_SCALE = 1.56;
/** The pop-out copy's opacity at its start. */
export const COMBO_POP_ALPHA = 0.6;
/** How long after a combo increase lazer's shown number follows (`big_pop_out_duration - 140`). */
export const COMBO_FOLLOW_DELAY = COMBO_POP_DURATION - 140;
/**
 * The same for stable: recordings of stable's counter put it near 138 ms, between the 137 ms
 * measured on a play at normal speed and the 138 ms of one at DT.
 */
export const STABLE_COMBO_FOLLOW_DELAY = 138;
/** The small bump of the number when it follows. */
const BUMP_DURATION = 100;
const BUMP_SCALE = 1.1;
/** The rolling down of a lost combo takes this long per point. */
const ROLL_MS_PER_POINT = 20;
/** The number fades out this long when it reaches 0. */
const FADE_OUT = 100;

/** What the number is doing to its opacity (`alphaAt` is when a fade began). */
const HIDDEN = 0;
const SHOWN = 1;
const FADING = 2;
type AlphaMode = typeof HIDDEN | typeof SHOWN | typeof FADING;

interface Roll {
  readonly start: number;
  readonly from: number;
  readonly duration: number;
}

/** The state of the counter from `time` on, until the next step. */
interface Step {
  readonly time: number;
  readonly displayed: number;
  readonly alpha: AlphaMode;
  readonly alphaAt: number;
  /** When the number last started its small bump (-Infinity: not bumping). */
  readonly bumpAt: number;
  /** A roll down to 0 in progress or finished, null when none. */
  readonly roll: Roll | null;
}

/** A play's combo counter, ready to be looked up by time. */
export interface ComboTrack {
  /**
   * Beatmap ms per ms the counter's durations are in: 1 for lazer, whose HUD runs on the gameplay
   * clock (rate-adjusted), the clock rate for stable, whose counter runs in real time (a play at
   * DT showed the same delays and fades in real milliseconds).
   */
  readonly scale: number;
  readonly steps: readonly Step[];
  /** `steps[i].time`, for the lookup. */
  readonly stepTimes: readonly number[];
  /** The pop-out copies: when each began and the combo it shows. */
  readonly pops: readonly ValueEntry[];
  /** `pops[i].time`, for the lookup. */
  readonly popTimes: readonly number[];
}

/** The pop-out copy at a time. */
export interface ComboPop {
  value: number;
  alpha: number;
  /** As a multiple of the number's size. */
  scale: number;
}

/** What the counter shows at a time. */
export interface ComboView {
  /** The number the main text shows. */
  shown: number;
  alpha: number;
  /** The size of the main text as a multiple of its own, with the small bump. */
  bump: number;
  /** The pop-out copy, null when none is on screen. */
  pop: ComboPop | null;
}

export function createComboView(): ComboView {
  return { shown: 0, alpha: 0, bump: 1, pop: null };
}

/**
 * The combo counter's steps for a play of `client` at `clockRate` whose combo took the values of
 * `changes` (in time order).
 */
export function buildComboTrack(
  changes: readonly ValueEntry[],
  client: RulesClient,
  clockRate: number,
): ComboTrack {
  const scale = client === 'stable' ? clockRate : 1;
  const followDelay =
    (client === 'stable' ? STABLE_COMBO_FOLLOW_DELAY : COMBO_FOLLOW_DELAY) * scale;
  const steps: Step[] = [];
  const pops: ValueEntry[] = [];
  // The counter before anything: nothing shown yet.
  let displayed = 0;
  let alpha: AlphaMode = HIDDEN;
  let alphaAt = Number.NEGATIVE_INFINITY;
  let bumpAt = Number.NEGATIVE_INFINITY;
  let roll: Roll | null = null;
  let previous = 0;
  // Incremented by every change so that a follow-up scheduled by an older one finds itself void.
  let generation = 0;
  const follows: { time: number; generation: number }[] = [];

  const rolled = (time: number): number => (roll === null ? displayed : rollValue(roll, time));

  const push = (time: number): void => {
    steps.push({ time, displayed, alpha, alphaAt, bumpAt, roll });
  };

  /** `DisplayedCount = value` outside a roll. */
  const display = (time: number, value: number): void => {
    if (displayed === value) return;
    if (displayed + 1 === value) {
      alpha = SHOWN;
      bumpAt = time;
    } else {
      alpha = value === 0 ? HIDDEN : SHOWN;
      bumpAt = Number.NEGATIVE_INFINITY;
    }
    displayed = value;
  };

  let next = 0;
  while (next < changes.length || follows.length > 0) {
    const change = changes[next];
    const follow = follows[0];
    if (change !== undefined && (follow === undefined || change.time <= follow.time)) {
      next++;
      const { time, value } = change;
      const before = previous;
      previous = value;
      generation++;
      if (value === 0) {
        // Rolling down: from the number shown now, 20 ms per point.
        const from = rolled(time);
        displayed = from;
        roll = { start: time, from, duration: from * ROLL_MS_PER_POINT * scale };
        if (from === 0) {
          alpha = FADING;
          alphaAt = time;
        }
      } else {
        if (roll !== null) {
          // The roll is finished at once: the number reaches 0 and fades out from there.
          displayed = 0;
          alpha = FADING;
          alphaAt = Math.min(roll.start + roll.duration, time);
          roll = null;
        }
        display(time, before);
        if (before + 1 === value) {
          alpha = SHOWN;
          pops.push({ time, value });
          follows.push({ time: time + followDelay, generation });
        } else {
          display(time, value);
        }
      }
      push(time);
    } else if (follow !== undefined) {
      follows.shift();
      // Void when a later change came.
      if (follow.generation !== generation) continue;
      display(follow.time, displayed + 1);
      push(follow.time);
    }
  }
  return {
    scale,
    steps,
    stepTimes: steps.map((step) => step.time),
    pops,
    popTimes: pops.map((pop) => pop.time),
  };
}

function rollValue(roll: Roll, time: number): number {
  return Math.round(
    roll.from * (1 - clamp01(roll.duration <= 0 ? 1 : (time - roll.start) / roll.duration)),
  );
}

/** Index of the last entry of `times` at or before `time`, -1 when none. */
function lastAtOrBefore(times: readonly number[], time: number): number {
  let low = 0;
  let high = times.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (times[middle]! <= time) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/** What the counter shows at `time`, written into `out` (the pop-out copy's object is reused). */
export function comboViewAt(track: ComboTrack, time: number, out: ComboView): ComboView {
  const step = track.steps[lastAtOrBefore(track.stepTimes, time)];
  if (step === undefined) {
    out.shown = 0;
    out.alpha = 0;
    out.bump = 1;
    out.pop = null;
    return out;
  }
  out.shown = step.roll === null ? step.displayed : rollValue(step.roll, time);
  if (step.roll !== null) {
    // Shown while above 0, then fading out from the roll's end.
    out.alpha =
      out.shown > 0
        ? 1
        : 1 - progress(time, step.roll.start + step.roll.duration, FADE_OUT * track.scale);
    if (step.roll.from === 0) out.alpha = 1 - progress(time, step.alphaAt, FADE_OUT * track.scale);
  } else if (step.alpha === FADING) {
    out.alpha = 1 - progress(time, step.alphaAt, FADE_OUT * track.scale);
  } else {
    out.alpha = step.alpha === SHOWN ? 1 : 0;
  }
  const bumped = (time - step.bumpAt) / track.scale;
  out.bump =
    bumped < 0 || bumped >= BUMP_DURATION
      ? 1
      : bumped < BUMP_DURATION / 2
        ? 1 + (BUMP_SCALE - 1) * easeInQuad(bumped / (BUMP_DURATION / 2))
        : BUMP_SCALE -
          (BUMP_SCALE - 1) * easeOutQuad((bumped - BUMP_DURATION / 2) / (BUMP_DURATION / 2));

  const pop = track.pops[lastAtOrBefore(track.popTimes, time)];
  if (pop === undefined || time - pop.time >= COMBO_POP_DURATION * track.scale) {
    out.pop = null;
  } else {
    const p = (time - pop.time) / (COMBO_POP_DURATION * track.scale);
    out.pop ??= { value: 0, alpha: 0, scale: 1 };
    out.pop.value = pop.value;
    out.pop.alpha = COMBO_POP_ALPHA * (1 - p);
    out.pop.scale = COMBO_POP_SCALE - (COMBO_POP_SCALE - 1) * p;
  }
  return out;
}
