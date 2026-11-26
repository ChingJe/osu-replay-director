/**
 * The combo breaks of a play, told apart by what broke the combo: a missed object, or a part of
 * a slider (its head, a tick, a repeat or the tail) that the rules judged as a miss without the
 * object itself being missed. The second kind is a slider break. This is the one definition the
 * timeline markers and the style packs' `sliderBreak` share; which results break the combo
 * depends on the rules of the client, so the engine's events are taken as they come.
 */

import type { GameEvent } from './types.ts';

export interface ComboBreakInfo {
  /** Index of the combo break in the events. */
  readonly order: number;
  readonly time: number;
  /** The combo that was lost. */
  readonly combo: number;
  /** The object whose judgement broke the combo: the nearest one before it; -1 without one. */
  readonly objectIndex: number;
  /** Whether an object (or slider part judged like one) was missed at the same time. */
  readonly byMiss: boolean;
}

/** The combo breaks of `events`, in the order the engine reported them. */
export function comboBreaksOf(events: readonly GameEvent[]): ComboBreakInfo[] {
  const missTimes = new Set<number>();
  for (const event of events) {
    if ((event.type === 'judgement' || event.type === 'sliderPoint') && event.result === 0) {
      missTimes.add(event.time);
    }
  }
  const breaks: ComboBreakInfo[] = [];
  events.forEach((event, order) => {
    if (event.type !== 'comboBreak') return;
    let objectIndex = -1;
    for (let k = order - 1; k >= 0; k--) {
      const earlier = events[k]!;
      if ('objectIndex' in earlier) {
        objectIndex = earlier.objectIndex;
        break;
      }
    }
    breaks.push({
      order,
      time: event.time,
      combo: event.combo,
      objectIndex,
      byMiss: missTimes.has(event.time),
    });
  });
  return breaks;
}

/** The combo breaks that are slider breaks: no missed object at their time. */
export function sliderBreaksOf(events: readonly GameEvent[]): ComboBreakInfo[] {
  return comboBreaksOf(events).filter((info) => !info.byMiss);
}

/**
 * The slider breaks of a play as the timeline marks them: those up to the moment the play
 * stopped (see {@link failTime}), for the engine goes on missing what falls due during a fail
 * animation that the replay does not show.
 */
export function sliderBreaksUntilFail(events: readonly GameEvent[]): ComboBreakInfo[] {
  const stoppedAt = failTime(events) ?? Number.POSITIVE_INFINITY;
  return sliderBreaksOf(events).filter((info) => info.time <= stoppedAt);
}

/**
 * When the player failed and the play stopped (the engine's `failed` event); null for a play
 * that did not stop. The replay, the failure effect and the pp end here, and so do the markers
 * and the count of slider breaks: after a fail the engine still misses what falls due during
 * the fail animation, which the replay does not show.
 */
export function failTime(events: readonly GameEvent[]): number | null {
  for (const event of events) if (event.type === 'failed') return event.time;
  return null;
}
