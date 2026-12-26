import { TIME_EPSILON } from './clips.ts';
import type { AudioClip, VideoClip } from './edit-timeline.ts';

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
    for (const { from, to } of this.refits) {
      // What lies before a stretch stays before it, also where the stretch grew towards it.
      if (t < from.start - TIME_EPSILON) return Math.min(t + shift, to.start);
      if (Math.abs(t - from.start) <= TIME_EPSILON) return to.start;
      if (Math.abs(t - from.end) <= TIME_EPSILON) return to.end;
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
      shift = to.end - from.end;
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
