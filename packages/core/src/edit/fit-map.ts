import { TIME_EPSILON } from './clips.ts';
import type { AudioClip, VideoClip } from './edit-timeline.ts';
import { playOf } from './plays.ts';
import type { ReplayRange } from './replay.ts';

/** A stretch of the video (ms) and what it shows of the beatmap (ms). */
export interface Stretch {
  start: number;
  end: number;
  in: number;
  out: number;
}

/** A stretch before and after fitting. */
export interface Refit {
  from: Readonly<Stretch>;
  to: Stretch;
}

export interface Rates {
  from: number;
  to: number;
}

/** A range of the beatmap; `fits` false when too little is left of what it was. */
export interface NewRange {
  in: number;
  out: number;
  fits: boolean;
}

/** A clip that reads a play, as it was, and what it is to read. */
export interface Reader {
  clip: Readonly<VideoClip | AudioClip>;
  track: number;
  from: Readonly<Stretch>;
  range: Readonly<NewRange>;
  /** The least a clip of its kind may read, beatmap ms. */
  minimum: number;
}

/** A reading clip's edges in the new extent, whatever is left between them. */
export function movedRange(
  range: Readonly<{ in: number; out: number }>,
  was: Readonly<ReplayRange>,
  now: Readonly<ReplayRange>,
): { in: number; out: number } {
  const hold = (value: number): number => Math.min(now.end, Math.max(now.start, value));
  // An edge on an end of the old extent goes to the same end of the new one.
  const edge = (value: number, from: number, to: number): number =>
    Math.abs(value - from) <= TIME_EPSILON ? to : hold(value);
  // An end past the old extent's (a clip held at the last state) keeps what it ran over, in beatmap ms.
  const out =
    range.out > was.end + TIME_EPSILON
      ? now.end + (range.out - was.end)
      : edge(range.out, was.end, now.end);
  return { in: edge(range.in, was.start, now.start), out };
}

/** `range`, or where that is too short the least there may be, inside `extent` nearest to `was`. */
export function rangeWithin(
  range: Readonly<{ in: number; out: number }>,
  was: number,
  extent: Readonly<ReplayRange>,
  minimum: number,
): NewRange {
  if (range.out - range.in >= minimum) return { in: range.in, out: range.out, fits: true };
  const start = Math.min(Math.max(extent.start, was), extent.end - minimum);
  return { in: start, out: start + minimum, fits: false };
}

/** How video times move. */
export interface VideoTimeMap {
  /** Where video time `t` goes. */
  map(t: number): number;
  /**
   * Where the first stretch of the map that overlaps the old video span `[start, end)` begins
   * to overlap it (`at`), where that goes (`mapped`), and how much later in beatmap time the
   * replay is read there than it was (`shift`, as `map` keeps it); null when none overlaps.
   */
  readIn(start: number, end: number): { at: number; mapped: number; shift: number } | null;
}

/** The map of the stretches that set it, in time order. */
export class TimeMap implements VideoTimeMap {
  private readonly refits: readonly Refit[];
  private readonly rates: Rates;

  constructor(refits: readonly Refit[], rates: Rates) {
    this.refits = refits;
    this.rates = rates;
  }

  map(t: number): number {
    let shift = 0;
    let latest = Number.NEGATIVE_INFINITY;
    let reached = Number.NEGATIVE_INFINITY;
    for (const { from, to } of this.refits) {
      if (t < from.start - TIME_EPSILON) break;
      if (Math.abs(t - from.start) <= TIME_EPSILON) return to.start;
      latest = Math.max(latest, to.end);
      if (Math.abs(t - from.end) <= TIME_EPSILON) return latest;
      if (t < from.end) {
        // The same beatmap time, within what is left of the stretch.
        const beatmap = from.in + (t - from.start) * this.rates.from;
        const kept = Math.min(to.out, Math.max(to.in, beatmap));
        // At one rate, and with nothing held back, going through beatmap time and back would only
        // move `t` by rounding errors (a clip's length off by the last bit); shift it instead.
        if (kept === beatmap && this.rates.from === this.rates.to) {
          return t + (to.start - from.start) + (from.in - to.in) / this.rates.to;
        }
        return to.start + (kept - to.in) / this.rates.to;
      }
      reached = Math.max(reached, from.end);
      shift = latest - reached;
    }
    return t + shift;
  }

  readIn(start: number, end: number): { at: number; mapped: number; shift: number } | null {
    for (const { from, to } of this.refits) {
      if (from.end <= start + TIME_EPSILON || from.start >= end - TIME_EPSILON) continue;
      if (to.out <= to.in) continue;
      const at = Math.max(start, from.start);
      if (Math.abs(at - from.start) <= TIME_EPSILON) {
        return { at, mapped: this.map(at), shift: to.in - from.in };
      }
      const beatmap = from.in + (at - from.start) * this.rates.from;
      const kept = Math.min(to.out, Math.max(to.in, beatmap));
      return { at, mapped: this.map(at), shift: kept - beatmap };
    }
    return null;
  }
}

export const overlaps = (a: Readonly<Stretch>, b: Readonly<Stretch>): boolean =>
  a.start < b.end - TIME_EPSILON && a.end > b.start + TIME_EPSILON;

/** Beatmap ms: clips whose origins are closer read the same session (`replay.ts` rounds to this). */
const SAME_ORIGIN = 1e-3;

/** The beatmap time that is at video time 0. */
export const originOf = (from: Readonly<Stretch>, rate: number): number =>
  from.in - from.start * rate;

/** The video time `inPoint` goes to when the beatmap time at video time 0 becomes `move` later. */
export const startOf = (
  from: Readonly<Stretch>,
  inPoint: number,
  move: number,
  rates: Rates,
): number => (inPoint - originOf(from, rates.from) - move) / rates.to;

export const oneOrigin = (a: number, b: number): boolean => Math.abs(a - b) <= SAME_ORIGIN;

export const inStep = (a: Reader, b: Reader, rate: number): boolean =>
  oneOrigin(originOf(a.from, rate), originOf(b.from, rate));

export const isSong = (clip: Readonly<VideoClip | AudioClip>): boolean =>
  clip.kind === 'gameplayAudio' && playOf(clip) === 1;

/** Which clips say how the time moves where several read a play: the playfields first, then the elements, then the sound. */
export function rankOf(clip: Readonly<VideoClip | AudioClip>): number {
  if (clip.kind === 'playfield') return 0;
  return clip.kind === 'element' ? 1 : 2;
}

/**
 * The clips that set the time map, in time order: those that do not overlap one another, by rank
 * and then the lower track first. So a short, broken-up clip of an element (a skip button) on a
 * track under the playfield does not take the map from it.
 */
export function leadersOf(readers: readonly Reader[]): Reader[] {
  const accepted: Reader[] = [];
  for (const reader of readers.toSorted((a, b) => rankOf(a.clip) - rankOf(b.clip))) {
    if (!accepted.some(({ from }) => overlaps(reader.from, from))) accepted.push(reader);
  }
  return accepted.sort((a, b) => a.from.start - b.from.start);
}

/** The map of one play: each leader starts as far from the end of the one before it as it did. */
export function mapOfOnePlay(readers: readonly Reader[], rates: Rates): TimeMap {
  let shift = 0;
  const refits = leadersOf(readers).map(({ from, range }): Refit => {
    const start = from.start + shift;
    const end = start + (range.out - range.in) / rates.to;
    shift = end - from.end;
    return { from, to: { start, end, in: range.in, out: range.out } };
  });
  return new TimeMap(refits, rates);
}

/** Gives `clip`, one that reads a play, the beatmap range it reads at `rate`. */
export function setRange(
  clip: VideoClip | AudioClip,
  range: Readonly<{ in: number; out: number }>,
  rate: number,
): void {
  if (clip.kind === 'playfield' || (clip.kind === 'gameplayAudio' && clip.part === 'play')) {
    clip.inPoint = range.in;
    clip.outPoint = range.out;
  } else if (clip.kind === 'element' && clip.replay !== null) {
    clip.replay.inPoint = range.in;
    clip.duration = (range.out - range.in) / rate;
  }
}
