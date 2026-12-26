// Fitting the clips of two plays: the clips in step with each other, of either play, are one body
// that moves as a whole, so they stay in step whatever becomes of their ranges.

import { clipDuration, clipEnd, TIME_EPSILON } from './clips.ts';
import type { AudioClip, VideoClip } from './edit-timeline.ts';
import { leadersOf, overlaps, rankOf, setRange, TimeMap } from './fit-map.ts';
import type { NewRange, Rates, Reader, Refit, Stretch } from './fit-map.ts';
import { playOf } from './plays.ts';
import type { PlayNumber } from './plays.ts';

type AnyClip = VideoClip | AudioClip;

/** Beatmap ms: clips whose origins are closer read the same session (`replay.ts` rounds to this). */
const SAME_ORIGIN = 1e-3;

interface Span {
  start: number;
  end: number;
}

interface Part {
  from: Stretch;
  /** The beatmap range that is left; null when nothing is. */
  left: { in: number; out: number } | null;
}

interface Body {
  /** The beatmap time that is at video time 0. */
  origin: number;
  end: number;
  readers: Reader[];
  parts: Part[];
  /** The least `rankOf` of its clips, which are those its parts are made of. */
  rank: number;
  /** The body it lies on, out of step with it; null when it lies on none and sets the time map. */
  host: Body | null;
  /** How much later the beatmap time at video time 0 becomes; null while it is not known. */
  move: number | null;
}

export interface Place {
  start: number;
  range: NewRange;
  /** False for what is off: it goes there only if nothing else does. */
  settled: boolean;
  minimum: number;
}

export interface PlaysInStep {
  map: TimeMap;
  /** For what hangs on the end of one play (a failure effect); none for a play without a clip that is on. */
  own: ReadonlyMap<PlayNumber, TimeMap>;
  places: ReadonlyMap<string, Place>;
}

const originOf = (from: Readonly<Stretch>, rate: number): number => from.in - from.start * rate;

function startOf(from: Readonly<Stretch>, inPoint: number, move: number, rates: Rates): number {
  // At one rate a clip that keeps its range and place comes out as it was, to the last bit.
  if (rates.from === rates.to) return from.start + (inPoint - from.in - move) / rates.to;
  return (inPoint - originOf(from, rates.from) - move) / rates.to;
}

const oneOrigin = (a: number, b: number): boolean => Math.abs(a - b) <= SAME_ORIGIN;

/** The clips of one origin that touch, or that lie under one clip which has one distance to them all. */
function bodiesOf(readers: readonly Reader[], rate: number): Body[] {
  let bodies: Body[] = [];
  const byStart = readers.toSorted((a, b) => a.from.start - b.from.start);
  for (const reader of byStart) {
    const { from } = reader;
    const origin = originOf(from, rate);
    const body = bodies.find(
      (one) => oneOrigin(one.origin, origin) && from.start <= one.end + TIME_EPSILON,
    );
    if (body === undefined) bodies.push(bodyOf(origin, [reader]));
    else {
      body.end = Math.max(body.end, from.end);
      body.readers.push(reader);
    }
  }
  bodies = bodies.map(({ origin, readers: own }) => bodyOf(origin, own));
  for (const one of readers) {
    const under = bodies.filter((body) => liesOn(one, body) && !body.readers.includes(one));
    const [first] = under;
    if (under.length < 2 || !under.every(({ origin }) => oneOrigin(origin, first!.origin)))
      continue;
    const joined = byStart.filter((reader) => under.some((body) => body.readers.includes(reader)));
    bodies = bodies.filter((body) => !under.includes(body));
    bodies.push(bodyOf(first!.origin, joined));
  }
  return bodies;
}

const bodyOf = (origin: number, readers: Reader[]): Body => ({
  origin,
  end: Math.max(...readers.map(({ from }) => from.end)),
  readers,
  parts: partsOf(readers),
  rank: Math.min(...readers.map(({ clip }) => rankOf(clip))),
  host: null,
  move: null,
});

function partsOf(readers: readonly Reader[]): Part[] {
  const rank = Math.min(...readers.map(({ clip }) => rankOf(clip)));
  const parts: Part[] = [];
  for (const { clip, from, range } of readers) {
    if (rankOf(clip) !== rank) continue;
    const left = range.fits ? { in: range.in, out: range.out } : null;
    const last = parts.at(-1);
    if (last === undefined || from.start > last.from.end + TIME_EPSILON) {
      parts.push({ from: { ...from }, left });
      continue;
    }
    if (from.end > last.from.end) Object.assign(last.from, { end: from.end, out: from.out });
    if (left === null) continue;
    last.left = {
      in: Math.min(left.in, last.left?.in ?? left.in),
      out: Math.max(left.out, last.left?.out ?? left.out),
    };
  }
  return parts;
}

const liesOn = ({ from }: Reader, body: Body): boolean =>
  body.parts.some((part) => overlaps(part.from, from));

/** Sets the hosts. The playfields come first, then the longest: a host is before what lies on it. */
function hostsOf(bodies: readonly Body[]): Body[] {
  const length = ({ parts }: Body): number =>
    parts.reduce((sum, { from }) => sum + from.end - from.start, 0);
  const ordered = bodies.toSorted((a, b) => a.rank - b.rank || length(b) - length(a));
  ordered.forEach((body, index) => {
    const lying = body.readers.filter(({ clip }) => body.rank > 0 || rankOf(clip) === 0);
    const found = ordered.slice(0, index).find((other) => lying.some((one) => liesOn(one, other)));
    body.host = found ?? null;
  });
  return ordered;
}

/**
 * Moves the bodies one after another, each as far from the end of the one before it as it was, so
 * that the first moment that is left of a body is shown where the body began.
 */
function moveBodies(leading: readonly Body[], rates: Rates): TimeMap {
  const parts = leading.flatMap((body) => body.parts.map((part) => ({ body, ...part })));
  parts.sort((a, b) => a.from.start - b.from.start);
  let shift = 0;
  const refits = parts.map(({ body, from, left }): Refit => {
    let start = from.start + shift;
    if (left === null) {
      shift = start - from.end;
      return { from, to: { start, end: start, in: from.in, out: from.in } };
    }
    if (body.move === null) {
      body.move =
        rates.from === rates.to
          ? left.in - from.in - shift * rates.to
          : left.in - start * rates.to - originOf(from, rates.from);
    } else {
      start = startOf(from, left.in, body.move, rates);
    }
    const end = start + (left.out - left.in) / rates.to;
    shift = end - from.end;
    return { from, to: { start, end, ...left } };
  });
  const map = new TimeMap(refits, rates);
  for (const body of leading) {
    if (body.move !== null) continue;
    const { from } = body.parts.at(-1)!;
    body.move = from.out - map.map(from.end) * rates.to - originOf(from, rates.from);
  }
  return map;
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
  range: Readonly<NewRange>,
  whole: Readonly<Span>,
  part: Readonly<Span>,
  rate: number,
): NewRange {
  return {
    in: range.in + (part.start - whole.start) * rate,
    out: range.out - (whole.end - part.end) * rate,
    fits: range.fits,
  };
}

/**
 * Clips of one track that would overlap are cut, not pushed: a pushed clip is out of step. The first
 * of `readers` have the first claim, and what each had before goes before what any gains.
 */
function settleReaders(
  readers: readonly Reader[],
  moveOf: (reader: Reader) => number,
  rates: Rates,
): Map<string, Place> {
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
    const part = largestFreePart(kept.end - kept.start > TIME_EPSILON ? kept : whole, taken);
    if (part !== null) taken.push(part);
    return { reader, whole, part };
  });
  const places = new Map<string, Place>();
  for (const { reader, whole, part } of placed) {
    const { clip, range, minimum } = reader;
    if (part !== null) {
      const ends = taken.map(({ end }) => end).filter((end) => end <= part.start + TIME_EPSILON);
      const starts = taken.map((one) => one.start).filter((at) => at >= part.end - TIME_EPSILON);
      const [first, last] = [Math.max(...ends), Math.min(...starts)];
      part.start = first > whole.start + TIME_EPSILON ? first : whole.start;
      part.end = last < whole.end - TIME_EPSILON ? last : whole.end;
      const cut = cutTo(range, whole, part, rate);
      if (cut.out - cut.in >= minimum - TIME_EPSILON) {
        places.set(clip.id, { start: part.start, range: cut, settled: true, minimum });
        continue;
      }
      taken.splice(taken.indexOf(part), 1);
    }
    const scrap = { in: range.in, out: range.in + minimum, fits: false };
    places.set(clip.id, { start: whole.start, range: scrap, settled: false, minimum });
  }
  return places;
}

function ownMap(
  readers: readonly Reader[],
  places: ReadonlyMap<string, Place>,
  rates: Rates,
): TimeMap {
  let shift = 0;
  const refits = leadersOf(readers).map(({ clip, from }): Refit => {
    const { start: at, range, settled } = places.get(clip.id)!;
    const start = settled ? at : from.start + shift;
    const end = settled ? start + (range.out - range.in) / rates.to : start;
    shift = end - from.end;
    return { from, to: { start, end, in: range.in, out: settled ? range.out : range.in } };
  });
  return new TimeMap(refits, rates);
}

function movesOf(
  readers: readonly Reader[],
  bodies: readonly Body[],
  map: TimeMap,
  rates: Rates,
): Map<Reader, number> {
  const moves = new Map<Reader, number>();
  for (const body of bodies) {
    const fields = [body, ...bodies].filter(({ rank }) => rank === 0);
    for (const reader of body.readers) {
      // What shows no more than a playfield of another body keeps its distance to that.
      moves.set(reader, (fields.find((one) => liesOn(reader, one)) ?? body).move!);
    }
  }
  const apart = ({ start, end }: Stretch, body: Body): number =>
    Math.max(body.readers[0]!.from.start - end, start - body.end);
  for (const reader of readers.filter((one) => !moves.has(one))) {
    const { from } = reader;
    const nearest = bodies
      .filter(({ origin }) => oneOrigin(origin, originOf(from, rates.from)))
      .sort((a, b) => apart(from, a) - apart(from, b))[0];
    moves.set(reader, nearest?.move ?? from.start * rates.from - map.map(from.start) * rates.to);
  }
  return moves;
}

/** Where the clips that read two plays go. What is off, or has too little left, moves nothing. */
export function placeInStep(
  readers: readonly Reader[],
  plays: readonly PlayNumber[],
  rates: Rates,
): PlaysInStep {
  const on = readers.filter(({ clip }) => !clip.disabled);
  const bodies = hostsOf(bodiesOf(on, rates.from));
  const leading = bodies.filter(({ host }) => host === null);
  const map = moveBodies(leading, rates);
  for (const body of bodies) body.move ??= body.host!.move;
  const moves = movesOf(readers, bodies, map, rates);

  const lead = new Set(leading.flatMap((body) => body.readers));
  const claim = (reader: Reader): number => (lead.has(reader) ? 0 : 3) + rankOf(reader.clip);
  const places = new Map<string, Place>();
  for (const reader of readers) {
    const { clip, from, range, minimum } = reader;
    const start = startOf(from, range.in, moves.get(reader)!, rates);
    places.set(clip.id, { start, range, settled: false, minimum });
  }
  for (const index of new Set(on.map(({ track }) => track))) {
    const track = on.filter((one) => one.track === index && one.range.fits);
    track.sort((a, b) => claim(a) - claim(b) || a.from.start - b.from.start);
    const settled = settleReaders(track, (one) => moves.get(one)!, rates);
    for (const [id, place] of settled) places.set(id, place);
  }

  const own = new Map<PlayNumber, TimeMap>();
  for (const play of plays) {
    const clips = on.filter(({ clip }) => playOf(clip) === play);
    if (clips.length > 0) own.set(play, ownMap(clips, places, rates));
  }
  return { map, own, places };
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

/** Makes room on a track: what is settled stays, what reads no play goes after it, what is off takes the rest. */
export function settleBeside(
  clips: AnyClip[],
  places: ReadonlyMap<string, Place>,
  rate: number,
): void {
  clips.sort((a, b) => a.start - b.start);
  const taken = clips
    .filter(({ id }) => places.get(id)?.settled === true)
    .map((clip): Span => ({ start: clip.start, end: clipEnd(clip, rate) }));
  for (const clip of clips) {
    if (places.has(clip.id)) continue;
    const length = clipDuration(clip, rate);
    clip.start = nearestRoom(length, clip.start, clip.start, taken);
    taken.push({ start: clip.start, end: clip.start + length });
  }
  taken.push(BEFORE_THE_VIDEO);
  for (const clip of clips) {
    const place = places.get(clip.id);
    if (place === undefined || place.settled) continue;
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
