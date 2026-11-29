/**
 * How far down the list the play's row is while a leaderboard follows it, smoothed from the
 * times its place changed (`LeaderboardPlace`): every change is eased over a length of time of
 * its own and the eased changes are added up, so that changes that come close together run into
 * one motion and the speed never drops to zero between them. The result is a function of the
 * list of changes and the time alone: a seek, the preview and an export find the row where
 * playing up to that time would have it, at any frame rate and also when a frame falls in the
 * middle of a change.
 *
 * Times are beatmap ms. The lengths the pack writes are real ms; the caller multiplies them by
 * the clock rate.
 */

import type { LeaderboardPlace } from '../../widgets/leaderboard-places.ts';

/** How the places are smoothed. */
export interface Smoothing {
  /** The length of a change of up to `places` places, in beatmap ms; 0 for none (a step). */
  readonly duration: number;
  /** How many places one `duration` covers; a longer change takes proportionally longer. */
  readonly places: number;
  /** The most times `duration` a change may take. */
  readonly stretch: number;
}

/** The smoothed place and whether it is known, both at a time. */
export interface SmoothedPlace {
  /** How many scores rank above the row: a fraction while it moves. */
  place: number;
  /** 0 where the place is known, 1 where not: a fraction while that changes. */
  unknown: number;
}

/** In and out with a sine: a change of speed that starts and ends gently, so steps join smoothly. */
export function easeInOutSine(progress: number): number {
  return progress >= 1 ? 1 : progress <= 0 ? 0 : 0.5 - Math.cos(Math.PI * progress) / 2;
}

/** The index of the last of the ascending `times` that is at or before `time`; -1 for none. */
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

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

export class PlaceTimeline {
  readonly #times: readonly number[];
  readonly #places: readonly number[];
  /** 1 where the place is not known, else 0. */
  readonly #unknown: readonly number[];

  /** `changes` are in time order, the first at minus infinity (as `leaderboardPlaces` gives them). */
  constructor(changes: readonly LeaderboardPlace[]) {
    this.#times = changes.map((change) => change.time);
    this.#places = changes.map((change) => change.place);
    this.#unknown = changes.map((change) => (change.known ? 0 : 1));
  }

  /**
   * The place and the unknown-ness at `time`, smoothed. The place moves a change of up to
   * `places` places in `duration`, a longer one in proportion up to `stretch` times it; whether
   * the place is known always changes over `duration`. Each is held inside its range
   * (`[0, count]` places, `[0, 1]`): changes of different lengths in opposite directions can add
   * up to outside it. Null without any change.
   */
  smoothed(time: number, smoothing: Smoothing, count: number): SmoothedPlace | null {
    const last = lastAtOrBefore(this.#times, time);
    if (last < 0) return null;
    const { duration } = smoothing;
    if (!(duration > 0)) {
      return { place: clamp(this.#places[last]!, 0, count), unknown: this.#unknown[last]! };
    }
    return {
      place: clamp(this.#smooth(this.#places, time, last, smoothing), 0, count),
      unknown: clamp(
        this.#smooth(this.#unknown, time, last, { ...smoothing, places: 1, stretch: 1 }),
        0,
        1,
      ),
    };
  }

  /**
   * The smoothed value of `track` (one value per change) at `time`, where `last` is the last
   * change at or before it. A change older than the longest one a change may take is done, so
   * the value starts from the last such change and adds the eased steps after it.
   */
  #smooth(track: readonly number[], time: number, last: number, smoothing: Smoothing): number {
    const { duration, places, stretch } = smoothing;
    const times = this.#times;
    const done = Math.max(0, lastAtOrBefore(times, time - duration * stretch));
    let value = track[done]!;
    for (let i = done + 1; i <= last; i++) {
      const step = track[i]! - track[i - 1]!;
      if (step === 0) continue;
      const length = duration * clamp(Math.abs(step) / places, 1, stretch);
      value += step * easeInOutSine((time - times[i]!) / length);
    }
    return value;
  }
}
