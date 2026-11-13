/**
 * How the sound of a playfield clip begins and ends: against a neighbour clip touching it on the
 * same audio track (continuing its source seamlessly, or crossing over from another stretch of the
 * play), or alone.
 * Each edge says where the sound really starts (or ends) and the gain curves shaping it. The curves
 * multiply, and each is 1 away from its edge, so a lead and a tail never get in each other's way.
 */

import type { GainCurve } from './gain-curve.ts';
import { equalPower, rampDown, rampUp } from './gain-curve.ts';

/** A cut is an equal-power crossfade this long on each side of the cut, ms. */
export const CUT_SIDE_MS = 20;
/** A sound with no neighbour fades in and out this long at its ends so that it does not click, ms. */
export const ALONE_FADE_MS = 20;
/** Where a sound is cut short at the play's extent, it fades out over this much, ms. */
export const PLAY_EDGE_FADE_MS = 10;

/**
 * What touches a gameplay sound at one end, on the same audio track: `none`, nothing that the
 * sound is shaped by; `continuous`, the next stretch of the same source (the sounds are one,
 * cut in two); `cut`, another stretch of the play, crossed over at the cut.
 */
export type Neighbour = 'none' | 'continuous' | 'cut';

/** Where a sound's start (or end) lies and the curves that shape it. */
export interface Edge {
  at: number;
  curves: GainCurve[];
}

/**
 * The start of the sound of a playfield clip that starts at `start` and is `length` long.
 * `neighbour`: what touches it on the left. `room`: how much sound there is before the clip's range
 * within the play, video ms (a borrowed part cannot go past it: that side is silent there).
 */
export function leadEdge(start: number, length: number, neighbour: Neighbour, room: number): Edge {
  switch (neighbour) {
    case 'none': {
      const fade = Math.min(ALONE_FADE_MS, length / 2);
      return { at: start, curves: [rampUp(start, start + fade)] };
    }
    case 'continuous':
      return { at: start, curves: [] };
    case 'cut': {
      const borrowed = Math.max(0, Math.min(CUT_SIDE_MS, room));
      return borrowedLead(start, borrowed, borrowed < CUT_SIDE_MS, CUT_SIDE_MS);
    }
  }
}

/** A lead that borrows `borrowed` ms before the cut and crosses over `side` ms either side of it. */
function borrowedLead(start: number, borrowed: number, cutShort: boolean, side: number): Edge {
  const at = start - borrowed;
  const curves = [equalPower(start - side, start + side, 'in')];
  if (cutShort) curves.push(rampUp(at, at + PLAY_EDGE_FADE_MS));
  return { at, curves };
}

/**
 * The end of the sound of a playfield clip that ends at `end` and is `length` long (see
 * {@link leadEdge}; `neighbour` touches it on the right, `room` is the sound after its range).
 */
export function tailEdge(end: number, length: number, neighbour: Neighbour, room: number): Edge {
  switch (neighbour) {
    case 'none': {
      const fade = Math.min(ALONE_FADE_MS, length / 2);
      return { at: end, curves: [rampDown(end - fade, end)] };
    }
    case 'continuous':
      return { at: end, curves: [] };
    case 'cut': {
      const borrowed = Math.max(0, Math.min(CUT_SIDE_MS, room));
      return borrowedTail(end, borrowed, borrowed < CUT_SIDE_MS, CUT_SIDE_MS);
    }
  }
}

/**
 * The end of the sound of a playfield clip that ends where a failure effect's sound starts. The
 * failure's sound goes on from it, so it is not faded out alone: `freeze` plays straight on (the
 * failure's sound fades out itself); `classic` plays on `edge` ms into the effect while it is
 * crossed over linearly with the failure's sound fading in over the same `edge` (the two gains
 * sum to 1 across the join).
 */
export function failTailEdge(end: number, style: 'classic' | 'freeze', edge: number): Edge {
  if (style === 'freeze') return { at: end, curves: [] };
  return { at: end + edge, curves: [rampDown(end, end + edge)] };
}

function borrowedTail(end: number, borrowed: number, cutShort: boolean, side: number): Edge {
  const at = end + borrowed;
  const curves = [equalPower(end - side, end + side, 'out')];
  if (cutShort) curves.push(rampDown(at - PLAY_EDGE_FADE_MS, at));
  return { at, curves };
}
