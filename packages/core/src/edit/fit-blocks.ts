// How the clips of two plays move: those in step with each other, of either play, are one body,
// and a body moves with whatever lies on it as one block.

import { TIME_EPSILON } from './clips.ts';
import { isSong, oneOrigin, originOf, overlaps, rankOf, startOf, TimeMap } from './fit-map.ts';
import type { NewRange, Rates, Reader, Refit, Stretch } from './fit-map.ts';

interface Part {
  from: Stretch;
  readers: Reader[];
}

export interface Body {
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

/** The clips of one origin that touch, or that lie under one clip which has one distance to them all. */
export function bodiesOf(readers: readonly Reader[], rate: number): Body[] {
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
  for (const reader of readers) {
    const { clip, from } = reader;
    if (rankOf(clip) !== rank) continue;
    const last = parts.at(-1);
    if (last === undefined || from.start > last.from.end + TIME_EPSILON) {
      parts.push({ from: { ...from }, readers: [reader] });
      continue;
    }
    if (from.end > last.from.end) Object.assign(last.from, { end: from.end, out: from.out });
    last.readers.push(reader);
  }
  return parts;
}

/** The beatmap range that is left of a part; null when nothing is. */
function leftOf({ readers }: Part): Readonly<Pick<NewRange, 'in' | 'out'>> | null {
  const ranges = readers.map(({ range }) => range).filter(({ fits }) => fits);
  if (ranges.length === 0) return null;
  return {
    in: Math.min(...ranges.map((range) => range.in)),
    out: Math.max(...ranges.map((range) => range.out)),
  };
}

const liesOn = ({ from }: Reader, body: Body): boolean =>
  body.parts.some((part) => overlaps(part.from, from));

/** Sets the hosts. The playfields come first, then the longest: a host is before what lies on it. */
export function hostsOf(bodies: readonly Body[]): Body[] {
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

/** A part of a block: of a body in it whose clips have the least rank in the block. */
interface Piece {
  block: Body;
  body: Body;
  from: Stretch;
  left: Readonly<Pick<NewRange, 'in' | 'out'>> | null;
}

function piecesOf(bodies: readonly Body[]): Piece[] {
  const pieces = bodies.flatMap((body) => {
    const block = blockOf(body);
    if (body.rank !== block.rank) return [];
    return body.parts.map((part) => ({ block, body, from: part.from, left: leftOf(part) }));
  });
  return pieces.sort((a, b) => a.from.start - b.from.start);
}

/**
 * How much later `block` has to come, video ms, so that no clip placed before it that ended before
 * one of its own now lies on that one: on the same track, or the song on the song. Where nothing is
 * left of its pieces, no clip of it comes further before `begin` than it did before them.
 */
function pushOf(
  block: Body,
  begin: number,
  own: readonly Piece[],
  readers: ReadonlyMap<Body, readonly Reader[]>,
  rates: Rates,
): number {
  const endOf = ({ from, range }: Reader, move: number): number =>
    startOf(from, range.in, move, rates) + (range.out - range.in) / rates.to;
  const fits = ({ range }: Reader): boolean => range.fits;
  const nothingLeft = own.every(({ left }) => left === null);
  let push = 0;
  for (const reader of readers.get(block)!.filter(fits)) {
    const start = startOf(reader.from, reader.range.in, block.move!, rates);
    const ahead = Math.max(0, own[0]!.from.start - reader.from.start);
    if (nothingLeft) push = Math.max(push, begin - ahead - start);
    for (const [other, theirs] of readers) {
      if (other === block || other.move === null) continue;
      for (const one of theirs.filter(fits)) {
        if (one.from.end > reader.from.start + TIME_EPSILON) continue;
        if (one.track !== reader.track && !(isSong(one.clip) && isSong(reader.clip))) continue;
        push = Math.max(push, endOf(one, other.move) - start);
      }
    }
  }
  return push > TIME_EPSILON ? push : 0;
}

/** The first moment left of `piece`'s body, beatmap ms; null when nothing is. */
function firstLeft({ body }: Piece): number | null {
  const starts = body.parts.flatMap((part) => leftOf(part)?.in ?? []);
  return starts.length === 0 ? null : Math.min(...starts);
}

/**
 * Of `piece` and the pieces of `own` beside it that have something left, the one whose first moment
 * left was shown soonest: as the earliest moment left of the clips of a part is, across the plays.
 */
function leadOf(piece: Piece, own: readonly Piece[], rate: number): Piece {
  const soonest = (one: Piece): number => firstLeft(one)! - originOf(one.from, rate);
  const beside = own.filter(
    ({ from, left }) =>
      left !== null &&
      from.start <= piece.from.end + TIME_EPSILON &&
      from.end >= piece.from.start - TIME_EPSILON,
  );
  return beside.reduce((best, one) => (soonest(one) < soonest(best) ? one : best), piece);
}

/**
 * Moves the blocks one after another, each piece as far from the latest end before it as it was
 * before, so that the first moment left of a block is shown where the block began.
 */
export function moveBlocks(
  bodies: readonly Body[],
  blocks: ReadonlyMap<Reader, Body>,
  rates: Rates,
): TimeMap {
  const pieces = piecesOf(bodies);
  const readers = new Map<Body, Reader[]>(pieces.map(({ block }) => [block, []]));
  for (const [reader, block] of blocks) readers.get(block)?.push(reader);
  const refits: Refit[] = [];
  for (const piece of pieces) {
    const { block, from, left } = piece;
    const before = refits.filter((one) => one.from.end <= from.start + TIME_EPSILON);
    const latest = Math.max(...before.map(({ to }) => to.end));
    const reached = Math.max(...before.map((one) => one.from.end));
    let start = from.start + (before.length === 0 ? 0 : latest - reached);
    const own = pieces.filter((one) => one.block === block);
    if (block.move === null && (left !== null || piece === own.at(-1))) {
      // A block of which no piece is left keeps the moment its last piece ended at.
      const lead = left === null ? piece : leadOf(piece, own, rates.from);
      const first = left === null ? from.out : firstLeft(lead)!;
      block.move = first - start * rates.to - originOf(lead.from, rates.from);
      const push = pushOf(block, start, own, readers, rates);
      block.move -= push * rates.to;
      start += push;
    }
    if (left !== null) start = startOf(from, left.in, block.move!, rates);
    const range = left ?? { in: from.in, out: from.in };
    const end = start + (range.out - range.in) / rates.to;
    refits.push({ from, to: { start, end, ...range } });
  }
  return new TimeMap(refits, rates);
}

function blockOf(body: Body): Body {
  return body.host === null ? body : blockOf(body.host);
}

/** The block each clip that is on moves with. */
export function blocksOf(bodies: readonly Body[]): Map<Reader, Body> {
  const blocks = new Map<Reader, Body>();
  for (const body of bodies) {
    const fields = [body, ...bodies].filter(({ rank }) => rank === 0);
    for (const reader of body.readers) {
      // What shows no more than a playfield of another body keeps its distance to that.
      blocks.set(reader, blockOf(fields.find((one) => liesOn(reader, one)) ?? body));
    }
  }
  return blocks;
}

/** How much a clip that is off moves: with the nearest body in step with it. */
export function moveOfOff(
  { from }: Reader,
  bodies: readonly Body[],
  map: TimeMap,
  rates: Rates,
): number {
  const apart = (body: Body): number =>
    Math.max(body.readers[0]!.from.start - from.end, from.start - body.end);
  const [nearest] = bodies
    .filter(({ origin }) => oneOrigin(origin, originOf(from, rates.from)))
    .sort((a, b) => apart(a) - apart(b));
  if (nearest !== undefined) return blockOf(nearest).move!;
  return from.start * rates.from - map.map(from.start) * rates.to;
}
