/**
 * Which key the natural cursor presses each object with, and when it lets
 * go.
 *
 * Measured on top players (real time): below about 90 ms between hits
 * everyone alternates; at 110 to 125 ms about half do (most players either
 * always or never do); from 150 ms on most hits use the same key as the
 * hit before (about 30 % alternate). A circle is held 64 to 92 ms (median),
 * in streams until just after the next key goes down (hold / interval 1.03
 * to 1.08). A slider is let go 20 to 140 ms after its end, later the more
 * time there is before the next object.
 */

import type { AutoKeyStyle } from '../auto-cursor.ts';
import { clamp } from '../../math.ts';
import { table } from './interpolate.ts';
import { P_HOLD, P_KEYS, gauss, naturalRandom } from './random.ts';
import type { Context } from './types.ts';

export interface KeyPlan {
  readonly keys: (0 | 1)[];
  readonly releases: number[];
}

/** Hybrid: share of hits on the other key than the hit before, by the gap (real ms) before them. */
const ALTERNATION: readonly [number, number][] = [
  [80, 1],
  [100, 0.85],
  [117, 0.53],
  [137, 0.38],
  [175, 0.3],
  [225, 0.45],
  [275, 0.38],
  [350, 0.3],
];
/** Hits this far apart (real ms) or more are each a streak of their own: they are not a rhythm. */
const STREAK_SLOW = 300;
/** Gaps within these ratios of the gap before are the same rhythm. */
const SAME_RHYTHM: readonly [number, number] = [0.85, 1.18];

/**
 * Whether a hit `gap` real ms after the one before continues the rhythm of
 * the hit before it (`gapBefore` after its own predecessor).
 */
export function sameRhythm(gapBefore: number, gap: number): boolean {
  const ratio = gap / gapBefore;
  return gap < STREAK_SLOW && ratio >= SAME_RHYTHM[0] && ratio <= SAME_RHYTHM[1];
}

/** Single tap: alternate below this gap (real ms). */
const SINGLE_TAP_LIMIT = 110;
/** Median hold of a circle (real ms) per key style. */
const HOLD: Readonly<Record<AutoKeyStyle, number>> = { hybrid: 75, single: 65, alternate: 90 };
/** How long (real ms) a key stays up before it goes down again. */
const KEY_UP = 8;
/** A hold reaching this close (real ms) to the next press lasts until just after it. */
const OVERLAP_REACH = 10;

/** The keys and releases of every object of the run, given their press times. */
export function planKeys(
  context: Context,
  style: AutoKeyStyle,
  presses: readonly number[],
): KeyPlan {
  const { run, seed, rate } = context;
  const objs = run.objects;
  const up = KEY_UP * rate;
  const keys: (0 | 1)[] = [];
  const releases: number[] = [];
  const freeAt: [number, number] = [run.keysFreeAt[0], run.keysFreeAt[1]];
  /** The earliest an object's key may go up. */
  const minRelease = (k: number): number => {
    const ob = objs[k]!;
    if (ob.kind === 'circle') return presses[k]! + 1;
    return Math.max(ob.end, ob.last + 2);
  };
  /** When the object before ended (by the map, not the presses: the rhythm decides). */
  const endBefore = (k: number): number => {
    if (k === 0) return run.start ? run.start.t : Number.NEGATIVE_INFINITY;
    return objs[k - 1]!.end;
  };
  /** The gap (real ms) before each object, from the end of the object before. */
  const gaps = objs.map((ob, k) => (ob.t - endBefore(k)) / rate);
  /**
   * Where each object's streak starts: a run of hits at about the same
   * rhythm (players either alternate a pattern or tap it with one key). By
   * the map only, so a part of a map computed alone soon agrees with the
   * whole; slow hits (`STREAK_SLOW`) are each their own.
   */
  const streakOf: number[] = [];
  objs.forEach((_, k) => {
    const same = k >= 1 && sameRhythm(gaps[k - 1]!, gaps[k]!);
    streakOf.push(same ? streakOf[k - 1]! : k);
  });
  // Hybrid: the key a player mostly starts on.
  const primary = (naturalRandom(seed, -1, P_KEYS, 3) < 0.5 ? 0 : 1) as 0 | 1;
  for (let k = 0; k < objs.length; k++) {
    const ob = objs[k]!;
    const time = presses[k]!;
    const gap = gaps[k]!;
    const previous = keys[k - 1];
    // The key the style would take.
    let wanted: 0 | 1;
    if (previous === undefined && style !== 'hybrid') {
      wanted = style === 'single' ? 0 : ((ob.index % 2) as 0 | 1);
    } else if (style === 'alternate') {
      wanted = (1 - previous!) as 0 | 1;
    } else if (style === 'single') {
      wanted = gap < SINGLE_TAP_LIMIT ? ((1 - previous!) as 0 | 1) : 0;
    } else {
      // Each streak decides once, from draws keyed by its first object:
      // which key it starts on, and whether it alternates (by its rhythm).
      const start = streakOf[k]!;
      const first = objs[start]!;
      const inStreak = streakOf[start + 1] === start ? gaps[start + 1]! : gaps[start]!;
      const alternates = naturalRandom(seed, first.index, P_KEYS, 0) < table(ALTERNATION, inStreak);
      let base: 0 | 1;
      const fast = (j: number): boolean => (gaps[j] ?? Number.POSITIVE_INFINITY) < SINGLE_TAP_LIMIT;
      if (fast(start) || fast(start + 1)) {
        // Fast hits (and the hit a stream starts from): keys by the parity
        // of the object's index in the map, so that a stream whose rhythm
        // changes keeps alternating across the change, and a part of the map
        // starting inside it agrees.
        base = (primary ^ (first.index & 1)) as 0 | 1;
      } else {
        base =
          naturalRandom(seed, first.index, P_KEYS, 2) < 0.8 ? primary : ((1 - primary) as 0 | 1);
      }
      wanted = alternates && (k - start) % 2 === 1 ? ((1 - base) as 0 | 1) : base;
      if (fast(k + 1) && streakOf[k + 1] !== start) {
        // The hit a faster streak starts from (the last of a slower one):
        // by parity too, so that the stream comes on the other key.
        wanted = (primary ^ (ob.index & 1)) as 0 | 1;
      }
    }
    // A key still held (a slider before, or the objects before the run)
    // cannot be pressed: take the other one.
    const busyUntil = (key: 0 | 1): number => (key === previous ? minRelease(k - 1) : freeAt[key]);
    const lastBeforeNext = run.next !== null && k === objs.length - 1;
    const free = (key: 0 | 1): boolean =>
      busyUntil(key) <= time - up &&
      !(lastBeforeNext && key === run.next!.key && minRelease(k) > run.next!.t - up);
    let key = wanted;
    if (!free(key)) {
      const other = (1 - key) as 0 | 1;
      if (free(other) || busyUntil(other) < busyUntil(key)) key = other;
    }
    keys.push(key);
    if (k >= 1) {
      releases[k - 1] = releaseOf(k - 1, time, key === previous);
      freeAt[previous!] = releases[k - 1]!;
    }
  }
  /**
   * When object `k`'s key goes up: after its hold, kept within the next
   * press (`nextTime`, with the same key or not), never before `minRelease`.
   */
  function releaseOf(k: number, nextTime: number | null, sameKey: boolean): number {
    const ob = objs[k]!;
    const time = presses[k]!;
    const z = gauss(seed, ob.index, P_HOLD);
    let release: number;
    if (ob.kind === 'circle') {
      release = time + HOLD[style] * Math.exp(0.25 * z) * rate;
    } else {
      const gapOut = nextTime === null ? 1000 : (nextTime - ob.end) / rate;
      const lag = clamp(clamp(25 + 0.45 * (gapOut - 50), 25, 120) * Math.exp(0.25 * z), 20, 140);
      release = ob.end + lag * rate;
    }
    if (nextTime !== null) {
      if (sameKey) {
        release = Math.min(release, nextTime - KEY_UP * rate);
      } else if (release > nextTime - OVERLAP_REACH * rate) {
        // Held until just after the other key goes down.
        const interval = (nextTime - time) / rate;
        // gauss draws k 0 and 1 for the hold.
        const share = 0.03 + 0.05 * naturalRandom(seed, ob.index, P_HOLD, 2);
        release = Math.min(release, nextTime + Math.min(10, share * interval) * rate);
      }
    }
    // With the same key next, it has to go up before that press.
    const floor =
      sameKey && nextTime !== null ? Math.min(minRelease(k), nextTime - 1) : minRelease(k);
    return Math.max(release, floor);
  }
  const lastIndex = objs.length - 1;
  if (lastIndex >= 0) {
    const next = run.next;
    releases[lastIndex] = releaseOf(
      lastIndex,
      next ? next.t : null,
      next !== null && next.key === keys[lastIndex],
    );
  }
  return { keys, releases };
}
