/** Where a waiting cursor stops dead (the hand lifted or held perfectly still). */

import type { SubMove } from '../submoves.ts';
import type { Draws } from './draws.ts';
import { STEP } from './settle.ts';

/**
 * Quiet stretches this long (real ms) or more may stop dead (with the
 * player's `liftShare`), for a while (real ms, median and log spread) or
 * the whole stretch if shorter: players' longest stretch without any
 * motion is 150 ms in waits of 2 to 5 s, 300 in waits of 5 to 10 s, and
 * 800 and 2500 ms at the 90th percentile.
 */
const LIFT_FROM = 150;
const LIFT_MS = 350;
const LIFT_SPREAD = 0.9;
/**
 * Real ms over which the tremor comes back after the cursor stopped dead
 * (it starts again from where it stopped); stops end at least this long
 * before the wait does.
 */
export const STILL_BLEND = 100;

/**
 * Spans (real ms since the start) in which the cursor stops dead: quiet
 * stretches between moves of `LIFT_FROM` ms or more, each with chance
 * `share`, ending `STILL_BLEND` ms before the wait does.
 */
export function liftSpans(
  r: Draws,
  moves: readonly SubMove[],
  total: number,
  share: number,
): [number, number][] {
  const spans: [number, number][] = [];
  const last = total - STILL_BLEND;
  let free = 0;
  const ends = [
    ...moves.map((m): [number, number] => [m.t0, m.t0 + m.dur]),
    [total, total] as [number, number],
  ];
  ends.sort((a, b) => a[0] - b[0]);
  for (const [start, stop] of ends) {
    // On whole samples (the path is exactly still between them).
    const a = Math.ceil(free / STEP) * STEP;
    const b = Math.floor(Math.min(start, last) / STEP) * STEP;
    if (b - a >= LIFT_FROM && r.draw() < share) {
      // Part of the stretch, at random within it.
      const length = Math.min(b - a, Math.max(LIFT_FROM, r.lognormal(LIFT_MS, LIFT_SPREAD)));
      const from = a + Math.floor((r.draw() * (b - a - length)) / STEP) * STEP;
      spans.push([from, Math.min(b, from + Math.round(length / STEP) * STEP)]);
    }
    free = Math.max(free, stop);
  }
  return spans;
}
