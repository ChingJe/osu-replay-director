// Fitting the clips of two plays: the clips in step with each other, of either play, are one body
// that moves as a whole, so they stay in step whatever becomes of their ranges.

import { clipDuration, clipEnd, TIME_EPSILON } from './clips.ts';
import type { AudioClip, VideoClip } from './edit-timeline.ts';
import {
  isSong,
  leadersOf,
  oneOrigin,
  originOf,
  overlaps,
  rankOf,
  setRange,
  TimeMap,
} from './fit-map.ts';
import type { NewRange, Rates, Reader, Refit, Stretch } from './fit-map.ts';
import { MIN_CLIP_MS, SCENE_CLIP_LIMITS } from './limits.ts';
import { playOf } from './plays.ts';
import type { PlayNumber } from './plays.ts';

type AnyClip = VideoClip | AudioClip;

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

/** The place of a clip that is on. */
interface Spot {
  start: number;
  range: Readonly<Pick<NewRange, 'in' | 'out'>>;
}

export interface Place extends Spot {
  /** Whether the clip is on after the fit; one that is off goes there only if nothing else does. */
  on: boolean;
  minimum: number;
}

export interface PlaysInStep {
  map: TimeMap;
  /** For what hangs on the end of one play (a failure effect); none for a play without a clip that is on. */
  own: ReadonlyMap<PlayNumber, TimeMap>;
  places: ReadonlyMap<string, Place>;
}

const startOf = (from: Readonly<Stretch>, inPoint: number, move: number, rates: Rates): number =>
  (inPoint - originOf(from, rates.from) - move) / rates.to;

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
 * How much later `body` has to come, video ms, so that no clip of the `placed` ones that ended
 * before one of its own now lies on that one: on the same track, or the song on the song. Where
 * nothing is left of its parts, no clip of it comes further before `begin` than it did before them.
 */
function pushOf(body: Body, begin: number, placed: readonly Body[], rates: Rates): number {
  const endOf = ({ from, range }: Reader, move: number): number =>
    startOf(from, range.in, move, rates) + (range.out - range.in) / rates.to;
  const fits = ({ range }: Reader): boolean => range.fits;
  const nothingLeft = body.parts.every(({ left }) => left === null);
  let push = 0;
  for (const own of body.readers.filter(fits)) {
    const start = startOf(own.from, own.range.in, body.move!, rates);
    const ahead = Math.max(0, body.parts[0]!.from.start - own.from.start);
    if (nothingLeft) push = Math.max(push, begin - ahead - start);
    for (const { readers, move } of placed) {
      for (const other of readers.filter(fits)) {
        if (other.from.end > own.from.start + TIME_EPSILON) continue;
        if (other.track !== own.track && !(isSong(other.clip) && isSong(own.clip))) continue;
        push = Math.max(push, endOf(other, move!) - start);
      }
    }
  }
  return push > TIME_EPSILON ? push : 0;
}

/**
 * Moves the bodies one after another, each as far from the latest end before it as it was from the
 * end of the one before it, so that the first moment left of a body is shown where the body began.
 */
function moveBodies(leading: readonly Body[], rates: Rates): TimeMap {
  const parts = leading.flatMap((body) => body.parts.map((part) => ({ body, ...part })));
  parts.sort((a, b) => a.from.start - b.from.start);
  let shift = 0;
  let latest = Number.NEGATIVE_INFINITY;
  const refits = parts.map(({ body, from, left }): Refit => {
    let start = from.start + shift;
    const last = from === body.parts.at(-1)!.from;
    if (body.move === null && (left !== null || last)) {
      const placed = leading.filter(({ move }) => move !== null);
      const starts = body.parts.flatMap((part) => (part.left === null ? [] : [part.left.in]));
      // A body of which no part is left keeps the moment its last part ended at.
      const first = left === null ? from.out : Math.min(...starts);
      body.move = first - start * rates.to - originOf(from, rates.from);
      const push = pushOf(body, start, placed, rates);
      body.move -= push * rates.to;
      start += push;
    }
    if (left !== null) start = startOf(from, left.in, body.move!, rates);
    const range = left ?? { in: from.in, out: from.in };
    const end = start + (range.out - range.in) / rates.to;
    latest = Math.max(latest, end);
    shift = latest - from.end;
    return { from, to: { start, end, ...range } };
  });
  return new TimeMap(refits, rates);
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
function settleReaders(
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

/** A piece of the song that has grown over one that came after it ends where that one begins. */
function endBeforeNextSong(
  readers: readonly Reader[],
  spots: Map<string, Spot>,
  rates: Rates,
): void {
  const songs = readers.filter(({ clip }) => isSong(clip));
  for (const { clip, from, minimum } of songs) {
    const spot = spots.get(clip.id);
    if (spot === undefined) continue;
    const { start, range } = spot;
    const starts = songs
      .filter((other) => other.from.start >= from.end - TIME_EPSILON)
      .flatMap((other) => spots.get(other.clip.id) ?? [])
      .map((next) => next.start);
    const out = range.in + (Math.min(...starts) - start) * rates.to;
    if (out >= range.out - TIME_EPSILON) continue;
    if (out - range.in < minimum - TIME_EPSILON) spots.delete(clip.id);
    else spots.set(clip.id, { start, range: { in: range.in, out } });
  }
}

/** Without a spot a clip is off: with the least there may be, or as much as it had if it was off. */
function placeOf(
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

function ownMap(
  readers: readonly Reader[],
  spots: ReadonlyMap<string, Spot>,
  rates: Rates,
): TimeMap {
  let shift = 0;
  const refits = leadersOf(readers).map(({ clip, from, range: { in: first } }): Refit => {
    const nothing = { start: from.start + shift, range: { in: first, out: first } };
    const { start, range } = spots.get(clip.id) ?? nothing;
    const end = start + (range.out - range.in) / rates.to;
    shift = end - from.end;
    return { from, to: { start, end, ...range } };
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
  const spots = new Map<string, Spot>();
  for (const track of new Set(on.map((one) => one.track))) {
    const clips = on.filter((one) => one.track === track && one.range.fits);
    clips.sort((a, b) => claim(a) - claim(b) || a.from.start - b.from.start);
    const settled = settleReaders(clips, (one) => moves.get(one)!, rates);
    for (const [id, spot] of settled) spots.set(id, spot);
  }
  endBeforeNextSong(on, spots, rates);

  const own = new Map<PlayNumber, TimeMap>();
  for (const play of plays) {
    const clips = on.filter(({ clip }) => playOf(clip) === play);
    if (clips.length > 0) own.set(play, ownMap(clips, spots, rates));
  }
  const places = new Map(
    readers.map((reader) => {
      const { id } = reader.clip;
      return [id, placeOf(reader, spots.get(id), moves.get(reader)!, rates)] as const;
    }),
  );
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
