// How clips on one track make room for each other once it is known where their blocks go.

import { clipDuration, clipEnd, TIME_EPSILON } from './clips.ts';
import type { AudioClip, VideoClip } from './edit-timeline.ts';
import { setRange, startOf } from './fit-map.ts';
import type { NewRange, Rates, Reader } from './fit-map.ts';
import { MIN_CLIP_MS, SCENE_CLIP_LIMITS } from './limits.ts';

type AnyClip = VideoClip | AudioClip;

interface Span {
  start: number;
  end: number;
}

/** The place of a clip that is on. */
export interface Spot {
  start: number;
  range: Readonly<Pick<NewRange, 'in' | 'out'>>;
}

export interface Place extends Spot {
  /** Whether the clip is on after the fit; one that is off goes there only if nothing else does. */
  on: boolean;
  minimum: number;
}

function largestFreePart(span: Readonly<Span>, taken: readonly Span[]): Span | null {
  let best: Span | null = null;
  const consider = (start: number, end: number): void => {
    if (end - start > Math.max(TIME_EPSILON, best === null ? 0 : best.end - best.start)) {
      best = { start, end };
    }
  };
  let from = span.start;
  for (const { start, end } of taken.toSorted((a, b) => a.start - b.start)) {
    if (end <= from + TIME_EPSILON || start >= span.end - TIME_EPSILON) continue;
    consider(from, start);
    from = end;
  }
  if (from < span.end) consider(from, span.end);
  return best;
}

const BEFORE_THE_VIDEO: Span = { start: Number.NEGATIVE_INFINITY, end: 0 };

function cutTo(
  range: Spot['range'],
  whole: Readonly<Span>,
  part: Readonly<Span>,
  rate: number,
): Spot['range'] {
  return {
    in: range.in + (part.start - whole.start) * rate,
    out: range.out - (whole.end - part.end) * rate,
  };
}

/**
 * Clips of one track that would overlap are cut, not pushed: a pushed clip is out of step. The first
 * of `readers` have the first claim, and what each had before goes before what any gains. One with
 * too little room has no spot.
 */
export function settleReaders(
  readers: readonly Reader[],
  moveOf: (reader: Reader) => number,
  rates: Rates,
): Map<string, Spot> {
  const rate = rates.to;
  const taken: Span[] = [BEFORE_THE_VIDEO];
  const placed = readers.map((reader) => {
    const { from, range } = reader;
    const start = startOf(from, range.in, moveOf(reader), rates);
    const whole = { start, end: start + (range.out - range.in) / rate };
    const old = {
      start: startOf(from, from.in, moveOf(reader), rates),
      end: startOf(from, from.out, moveOf(reader), rates),
    };
    const kept = { start: Math.max(whole.start, old.start), end: Math.min(whole.end, old.end) };
    const core = largestFreePart(kept.end - kept.start > TIME_EPSILON ? kept : whole, taken);
    if (core !== null) taken.push(core);
    return { reader, whole, core };
  });
  const spots = new Map<string, Spot>();
  for (const { reader, whole, core } of placed) {
    const { clip, range, minimum } = reader;
    if (core === null) continue;
    const ends = taken.map(({ end }) => end).filter((end) => end <= core.start + TIME_EPSILON);
    const starts = taken.map((one) => one.start).filter((at) => at >= core.end - TIME_EPSILON);
    const [first, last] = [Math.max(...ends), Math.min(...starts)];
    const grown = {
      start: first > whole.start + TIME_EPSILON ? first : whole.start,
      end: last < whole.end - TIME_EPSILON ? last : whole.end,
    };
    const cut = cutTo(range, whole, grown, rate);
    if (cut.out - cut.in < minimum - TIME_EPSILON) continue;
    taken.push(grown);
    spots.set(clip.id, { start: grown.start, range: cut });
  }
  return spots;
}

/** Without a spot a clip is off: with the least there may be, or as much as it had if it was off. */
export function placeOf(
  { clip, from, range, minimum }: Reader,
  spot: Spot | undefined,
  move: number,
  rates: Rates,
): Place {
  if (spot !== undefined) return { ...spot, on: true, minimum };
  const out = clip.disabled ? range.out : range.in + minimum;
  const start = startOf(from, range.in, move, rates);
  return { start, range: { in: range.in, out }, on: false, minimum };
}

function nearestRoom(
  length: number,
  wanted: number,
  earliest: number,
  taken: readonly Span[],
): number {
  const sorted = taken.toSorted((a, b) => a.start - b.start);
  let best = Number.POSITIVE_INFINITY;
  let free = Math.max(0, earliest);
  for (const { start, end } of [...sorted, { start: Number.POSITIVE_INFINITY, end: 0 }]) {
    if (start - free >= length - TIME_EPSILON) {
      const at = Math.max(free, Math.min(wanted, start - length));
      if (Math.abs(at - wanted) < Math.abs(best - wanted)) best = at;
    }
    free = Math.max(free, end);
  }
  return best;
}

/** The least a clip that reads no play may be cut to, video ms; a failure effect keeps its length. */
function shortest(clip: AnyClip, length: number): number {
  if (clip.kind === 'fail' || clip.kind === 'gameplayAudio') return length;
  return Math.min(length, clip.kind === 'scene' ? SCENE_CLIP_LIMITS.min : MIN_CLIP_MS);
}

/**
 * Puts what was before a settled clip and reads no play before it again: earlier as far as there
 * is room, then shorter. Returns the rest: with too little room, after the last such clip, or off.
 */
function settleBefore(
  clips: readonly AnyClip[],
  isSettled: (clip: AnyClip) => boolean,
  rate: number,
  taken: Span[],
): AnyClip[] {
  const others: AnyClip[] = [];
  let limit = Infinity;
  for (const [index, clip] of [...clips.entries()].reverse()) {
    if (isSettled(clip)) {
      limit = clip.start;
      continue;
    }
    const before = clips.slice(0, index).filter(isSettled);
    const free = Math.max(0, ...before.map((one) => clipEnd(one, rate)));
    const length = clipDuration(clip, rate);
    const early = clip.start + length > limit + TIME_EPSILON ? limit - length : clip.start;
    const start = Math.max(free, early);
    const left = start + length > limit + TIME_EPSILON ? limit - start : length;
    if (clip.disabled || limit === Infinity || left < shortest(clip, length) - TIME_EPSILON) {
      others.push(clip);
      continue;
    }
    clip.start = start;
    if ('duration' in clip) clip.duration = left;
    taken.push({ start, end: start + left });
    limit = start;
  }
  return others;
}

/** Makes room on a track: what is settled stays, what reads no play goes beside it, what is off takes the rest. */
export function settleBeside(
  clips: AnyClip[],
  places: ReadonlyMap<string, Place>,
  rate: number,
): void {
  const isSettled = ({ id }: AnyClip): boolean => places.get(id)?.on === true;
  const taken = clips
    .filter(isSettled)
    .map((clip): Span => ({ start: clip.start, end: clipEnd(clip, rate) }));
  const beside = clips.filter((clip) => isSettled(clip) || !places.has(clip.id));
  const others = settleBefore(beside, isSettled, rate, taken);
  others.sort((a, b) => Number(a.disabled) - Number(b.disabled) || a.start - b.start);
  for (const clip of others) {
    const length = clipDuration(clip, rate);
    clip.start = nearestRoom(length, clip.start, clip.disabled ? 0 : clip.start, taken);
    taken.push({ start: clip.start, end: clip.start + length });
  }
  taken.push(BEFORE_THE_VIDEO);
  clips.sort((a, b) => a.start - b.start);
  for (const clip of clips) {
    const place = places.get(clip.id);
    if (place === undefined || place.on) continue;
    const { minimum, range } = place;
    const whole = { start: clip.start, end: clipEnd(clip, rate) };
    const part = largestFreePart(whole, taken);
    const cut = part === null ? null : cutTo(range, whole, part, rate);
    if (part !== null && cut !== null && cut.out - cut.in >= minimum - TIME_EPSILON) {
      clip.start = part.start;
      setRange(clip, cut, rate);
    } else {
      setRange(clip, { in: range.in, out: range.in + minimum }, rate);
      clip.start = nearestRoom(minimum / rate, whole.start, 0, taken);
    }
    taken.push({ start: clip.start, end: clipEnd(clip, rate) });
  }
  clips.sort((a, b) => a.start - b.start);
}
