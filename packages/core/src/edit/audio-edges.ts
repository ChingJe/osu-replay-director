/**
 * How the sound of a gameplay clip begins and ends: at a join with a neighbour whose sound is
 * the neighbour gameplay clip's (a cut, fade, crossfade, fast-forward or time skip), at a join
 * with a card (the sound follows its picture's window), or alone.
 * Each edge says where the sound really starts (or ends) and the gain curves shaping it. The curves
 * multiply, and each is 1 away from its edge, so a lead and a tail never get in each other's way.
 */

import type { EffectiveTransition } from './transition.ts';
import type { GainCurve } from './gain-curve.ts';
import { equalPower, rampDown, rampUp } from './gain-curve.ts';

/** A cut is an equal-power crossfade this long on each side of the cut, ms. */
export const CUT_SIDE_MS = 20;
/** A sound with no neighbour fades in and out this long at its ends so that it does not click, ms. */
export const ALONE_FADE_MS = 20;
/** A fast-forward or time skip silences with ramps this long just outside its window, ms. */
export const SKIP_RAMP_MS = 40;
/** A time skip's sound fades in over the last of its window, at most this long, ms. */
export const TIME_JUMP_FADE_MS = 500;
/** Where a sound is cut short at the play's extent, it fades out over this much, ms. */
export const PLAY_EDGE_FADE_MS = 10;

/** Where a sound's start (or end) lies and the curves that shape it. */
export interface Edge {
  at: number;
  curves: GainCurve[];
}

/**
 * The start of the sound of a gameplay clip that starts at `start` and is `length` long.
 * `join`: the join into the clip with a neighbour whose sound is paired too, or null. `room`: how
 * much sound there is before the clip's range within the play, video ms (a borrowed part cannot
 * go past it: that side is silent there).
 */
export function leadEdge(
  start: number,
  length: number,
  join: Readonly<EffectiveTransition> | null,
  room: number,
): Edge {
  if (join?.join.kind === 'card') return cardLeadEdge(start, length, join, room);
  const half = join === null ? 0 : join.duration / 2;
  switch (join?.kind) {
    case undefined: {
      const fade = Math.min(ALONE_FADE_MS, length / 2);
      return { at: start, curves: [rampUp(start, start + fade)] };
    }
    case 'cut': {
      const borrowed = Math.max(0, Math.min(CUT_SIDE_MS, room));
      return borrowedLead(start, borrowed, borrowed < CUT_SIDE_MS, CUT_SIDE_MS);
    }
    case 'fade':
      return { at: start, curves: [rampUp(start, start + half)] };
    case 'crossfade': {
      const borrowed = Math.min(Math.max(0, half - join.hold.right), room);
      return borrowedLead(start, borrowed, borrowed < half, half);
    }
    case 'fastForward':
      return { at: start + half, curves: [rampUp(start + half, start + half + SKIP_RAMP_MS)] };
    case 'timeJump': {
      const fade = Math.min(TIME_JUMP_FADE_MS, half);
      return { at: start + half - fade, curves: [rampUp(start + half - fade, start + half)] };
    }
  }
}

/**
 * The start of the sound of a gameplay clip after a card: it follows its picture. A window
 * centred on the cut with the play's handle in it (a crossfade) borrows the handle's sound, so
 * that sound and picture start together, as far as the sound reaches (`room`); a window on the
 * card's side holds one frame, which has no sound, so the sound starts at the cut. With
 * `fadeGameplaySound` the sound rises over the time the picture does: a crossfade's whole window
 * (starting at the cut when the window is on the card's side: the sound starts there), the
 * second half of a fade's. A cut has no window. The fades are timed from the cut, not from the
 * sound's own start: they follow the picture's window even where the sound is out of step.
 */
function cardLeadEdge(
  start: number,
  length: number,
  join: Readonly<EffectiveTransition>,
  room: number,
): Edge {
  const fade = Math.min(ALONE_FADE_MS, length / 2);
  const shown = join.kind === 'crossfade' && join.align === 'center';
  const borrowed = shown ? Math.min(Math.max(0, join.duration / 2 - join.hold.right), room) : 0;
  const at = start - borrowed;
  const curves = [rampUp(at, at + fade)];
  if (join.fadeGameplaySound && join.duration > 0) {
    if (join.kind === 'crossfade') {
      const from = join.align === 'center' ? join.start : join.cut;
      curves.push(rampUp(from, from + join.duration));
    } else {
      curves.push(rampUp(join.cut, join.cut + join.duration / 2));
    }
  }
  return { at, curves };
}

/** A lead that borrows `borrowed` ms before the cut and crosses over `side` ms either side of it. */
function borrowedLead(start: number, borrowed: number, cutShort: boolean, side: number): Edge {
  const at = start - borrowed;
  const curves = [equalPower(start - side, start + side, 'in')];
  if (cutShort) curves.push(rampUp(at, at + PLAY_EDGE_FADE_MS));
  return { at, curves };
}

/**
 * The end of the sound of a gameplay clip that ends at `end` and is `length` long (see
 * {@link leadEdge}; `join` is the join out of the clip, `room` the sound after its range).
 */
export function tailEdge(
  end: number,
  length: number,
  join: Readonly<EffectiveTransition> | null,
  room: number,
): Edge {
  if (join?.join.kind === 'card') return cardTailEdge(end, length, join, room);
  const half = join === null ? 0 : join.duration / 2;
  switch (join?.kind) {
    case undefined: {
      const fade = Math.min(ALONE_FADE_MS, length / 2);
      return { at: end, curves: [rampDown(end - fade, end)] };
    }
    case 'cut': {
      const borrowed = Math.max(0, Math.min(CUT_SIDE_MS, room));
      return borrowedTail(end, borrowed, borrowed < CUT_SIDE_MS, CUT_SIDE_MS);
    }
    case 'fade':
      return { at: end, curves: [rampDown(end - half, end)] };
    case 'crossfade': {
      const borrowed = Math.min(Math.max(0, half - join.hold.left), room);
      return borrowedTail(end, borrowed, borrowed < half, half);
    }
    case 'fastForward':
    case 'timeJump':
      return { at: end - half, curves: [rampDown(end - half - SKIP_RAMP_MS, end - half)] };
  }
}

/**
 * The end of the sound of a gameplay clip that ends where a failure effect's sound starts. The
 * failure's sound goes on from it, so it is not faded out alone: `freeze` plays straight on (the
 * failure's sound fades out itself); `classic` plays on `edge` ms into the effect while it is
 * crossed over linearly with the failure's sound fading in over the same `edge` (the two gains
 * sum to 1 across the join).
 */
export function failTailEdge(end: number, style: 'classic' | 'freeze', edge: number): Edge {
  if (style === 'freeze') return { at: end, curves: [] };
  return { at: end + edge, curves: [rampDown(end, end + edge)] };
}

/**
 * The end of the sound of a gameplay clip before a card, as {@link cardLeadEdge} is for the
 * start: it ends with its picture, falling over the time the picture does, timed from the cut.
 *
 * Where the picture holds the play's last frame (a window on the card's side) the sound is not
 * stretched or kept going to match it: it ends at the cut, as the clip does, and with
 * `fadeGameplaySound` falls over the `duration` before the cut. That takes the end of the song
 * out, as it does the start of one at a card before a play; it is what the user asked for.
 */
function cardTailEdge(
  end: number,
  length: number,
  join: Readonly<EffectiveTransition>,
  room: number,
): Edge {
  const fade = Math.min(ALONE_FADE_MS, length / 2);
  const shown = join.kind === 'crossfade' && join.align === 'center';
  const borrowed = shown ? Math.min(Math.max(0, join.duration / 2 - join.hold.left), room) : 0;
  const at = end + borrowed;
  const curves = [rampDown(at - fade, at)];
  if (join.fadeGameplaySound && join.duration > 0) {
    if (join.kind === 'crossfade') {
      const to = join.align === 'center' ? join.end : join.cut;
      curves.push(rampDown(to - join.duration, to));
    } else {
      curves.push(rampDown(join.cut - join.duration / 2, join.cut));
    }
  }
  return { at, curves };
}

function borrowedTail(end: number, borrowed: number, cutShort: boolean, side: number): Edge {
  const at = end + borrowed;
  const curves = [equalPower(end - side, end + side, 'out')];
  if (cutShort) curves.push(rampDown(at - PLAY_EDGE_FADE_MS, at));
  return { at, curves };
}
