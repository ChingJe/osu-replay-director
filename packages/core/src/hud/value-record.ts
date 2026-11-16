/**
 * The score and the combo of a play over time, from the engine's events.
 *
 * The engine reports events in the order it made them, and each carries the
 * score gained and the combo after it at that moment, so the running totals
 * are right in that order. Events are expected to be in time order too; if
 * one ever comes out earlier than the one before, its value is dated at the
 * earlier event's time instead, so that the record never goes back in time
 * (a value cannot change before what it followed).
 */

import type { GameEvent } from '../game/types.ts';

/** A value the play had from `time` on (a score, a combo). */
export interface ValueEntry {
  readonly time: number;
  readonly value: number;
}

export interface ValueRecords {
  /** The score after each judgement that changed it, in time order. */
  readonly scores: readonly ValueEntry[];
  /** The combo after each judgement that changed it, in time order. */
  readonly combos: readonly ValueEntry[];
}

/** The score and the combo records of `events` (in the order the engine reported them). */
export function recordValues(events: readonly GameEvent[]): ValueRecords {
  const scores: ValueEntry[] = [];
  const combos: ValueEntry[] = [];
  let score = 0;
  let latest = Number.NEGATIVE_INFINITY;
  for (const event of events) {
    if (
      event.type !== 'judgement' &&
      event.type !== 'sliderPoint' &&
      event.type !== 'spinnerSpin'
    ) {
      continue;
    }
    latest = Math.max(latest, event.time);
    score += event.scoreGained;
    if (event.scoreGained !== 0) scores.push({ time: latest, value: score });
    // A rotation of a spinner does not change the combo and says nothing of it.
    if (event.type !== 'spinnerSpin' && event.combo !== (combos.at(-1)?.value ?? 0)) {
      combos.push({ time: latest, value: event.combo });
    }
  }
  return { scores, combos };
}
