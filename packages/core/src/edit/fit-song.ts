import { TIME_EPSILON } from './clips.ts';
import { inStep, isSong, movedRange, originOf, overlaps, rangeWithin, rankOf } from './fit-map.ts';
import type { NewRange, Reader } from './fit-map.ts';
import { rangeRead, soundExtentOf } from './plays.ts';
import type { PlayExtents } from './plays.ts';

/** The pieces of the song that go on from one another, on whichever tracks. */
function chainsOf(songs: readonly Reader[], rate: number): Reader[][] {
  const chains: Reader[][] = [];
  for (const song of songs.toSorted((a, b) => a.from.start - b.from.start)) {
    const before = chains.find((chain) => {
      const last = chain.at(-1)!;
      return Math.abs(last.from.out - song.from.in) <= TIME_EPSILON && inStep(last, song, rate);
    });
    if (before === undefined) chains.push([song]);
    else before.push(song);
  }
  return chains;
}

/** The pieces of one chain, and the range they have together. */
interface Song {
  readonly chain: readonly Reader[];
  readonly first: Reader;
  readonly last: Reader;
  start: number;
  /** Where it would begin with the pictures, were there no song before it. */
  back: number;
  end: number;
  /** Whether no picture in step with it was there right before it, and right after it. */
  readonly beganWithPictures: boolean;
  readonly endedWithPictures: boolean;
}

/** The song beside another in its block, and its near end in the beatmap time of that other. */
interface Beside {
  readonly song: Song;
  readonly at: number;
}

type BlockOf = (reader: Reader) => unknown;

/**
 * The song under two plays, whose clips are the first play's, goes with the pictures of either:
 * pieces that go on from one another have one range, and keep the borders inside it. In a block,
 * whose clips move together, one that becomes longer stops at the next that is heard, or at the
 * one before it, and that one becomes longer in its place.
 */
export function rangesOfSong(
  on: readonly Reader[],
  blockOf: BlockOf,
  was: PlayExtents,
  now: PlayExtents,
  rate: number,
): Map<string, NewRange> {
  const chains = chainsOf(
    on.filter(({ clip }) => isSong(clip)),
    rate,
  );
  const songs = chains.map((chain) => withPictures(on, chain, was, now, rate));

  for (const song of songs.toReversed()) {
    const before = songBefore(song, songs, blockOf, rate);
    const held = before !== null && song.back < before.at;
    if (song.back < song.start) song.start = Math.min(song.start, held ? before.at : song.back);
    if (held && before.song.beganWithPictures && inStep(before.song.last, song.first, rate)) {
      before.song.back = Math.min(before.song.back, song.back);
    }
  }
  const nexts = nextSongs(songs, blockOf, rate);
  for (const song of songs) {
    const next = nexts.get(song);
    if (next === undefined || song.end <= next.at) continue;
    if (next.song.endedWithPictures && inStep(song.last, next.song.first, rate)) {
      next.song.end = Math.max(next.song.end, song.end);
    }
  }

  const within = soundExtentOf(now, 1);
  const ranges = new Map<string, NewRange>();
  for (const song of songs) {
    const end = Math.min(song.end, nexts.get(song)?.at ?? Infinity);
    for (const [{ clip, from, minimum }, range] of piecesOf(song, end)) {
      ranges.set(clip.id, rangeWithin(range, from.in, within, minimum));
    }
  }
  return ranges;
}

/** The last song that was over when `song` began. */
function songBefore(
  { first }: Song,
  songs: readonly Song[],
  blockOf: BlockOf,
  rate: number,
): Beside | null {
  const over = songs
    .filter(({ last }) => last.from.end <= first.from.start + TIME_EPSILON)
    .filter(({ last }) => blockOf(last) === blockOf(first))
    .map((song): Beside => {
      const { from } = song.last;
      return { song, at: from.out + originOf(first.from, rate) - originOf(from, rate) };
    });
  return over.toSorted((a, b) => b.at - a.at)[0] ?? null;
}

/** For each song the first after it that is heard. */
function nextSongs(songs: readonly Song[], blockOf: BlockOf, rate: number): Map<Song, Beside> {
  const nexts = new Map<Song, Beside>();
  const heard: Song[] = [];
  for (const song of songs.toReversed()) {
    const { first, last, start, end } = song;
    const [next] = heard
      .filter((one) => one.first.from.start >= last.from.end - TIME_EPSILON)
      .filter((one) => blockOf(one.first) === blockOf(last))
      .map((one): Beside => {
        const at = one.start + originOf(last.from, rate) - originOf(one.first.from, rate);
        return { song: one, at };
      })
      .sort((a, b) => a.at - b.at);
    if (next !== undefined) nexts.set(song, next);
    if (Math.min(end, next?.at ?? Infinity) - start >= first.minimum) heard.push(song);
  }
  return nexts;
}

function piecesOf(
  { chain, first, start }: Song,
  end: number,
): [Reader, { in: number; out: number }][] {
  const cuts = [...chain.slice(1).map(({ from }) => Math.min(end, Math.max(start, from.in))), end];
  const pieces = chain.map((song, n) => ({ song, in: cuts[n - 1] ?? start, out: cuts[n]! }));
  const kept = pieces.filter((piece) => piece.out - piece.in >= piece.song.minimum);
  if (kept.length === 0) kept.push({ song: first, in: start, out: end });
  return pieces.map(({ song, ...range }) => {
    const n = kept.findIndex((piece) => piece.song === song);
    // One with too little left is part of the piece before it, or of the first that is left.
    const whole = { in: n === 0 ? start : range.in, out: kept[n + 1]?.in ?? end };
    return [song, n < 0 ? range : whole];
  });
}

/**
 * A song goes with the pictures in step with it: with those that become longer, unless one was
 * there right before its beginning or after its end, and with those over it that become shorter.
 */
function withPictures(
  on: readonly Reader[],
  chain: readonly Reader[],
  was: PlayExtents,
  now: PlayExtents,
  rate: number,
): Song {
  const [first, last] = [chain[0]!, chain.at(-1)!];
  const sound = [soundExtentOf(was, 1), soundExtentOf(now, 1)] as const;
  let start = movedRange(first.from, ...sound).in;
  let end = movedRange(last.from, ...sound).out;
  const pictures = on.filter(({ clip }) => rankOf(clip) === 0);
  const over = pictures.filter((one) => chain.some(({ from }) => overlaps(from, one.from)));
  const own = pictures.filter((one) => inStep(one, last, rate));
  const ownOver = over.filter((one) => own.includes(one));
  const left = ownOver.filter(({ range }) => range.fits);

  const from = first.from.in;
  const beganWithPictures = !own.some(
    (one) => one.from.in < from - TIME_EPSILON && one.from.out >= from - TIME_EPSILON,
  );
  if (ownOver.some((one) => one.from.in <= from + TIME_EPSILON)) {
    // Every picture over it counts, out of step or with too little left of it, or one that stays
    // would lose the song.
    const begins = over.map((one) => {
      const range = movedRange(one.from, rangeRead(was, one.clip), rangeRead(now, one.clip));
      return range.in + originOf(first.from, rate) - originOf(one.from, rate);
    });
    start = Math.max(start, Math.min(...begins));
  }
  const leftStart = Math.min(...left.map(({ range }) => range.in));
  const back = beganWithPictures ? Math.min(start, leftStart) : start;

  const to = last.from.out;
  const endedWithPictures = !own.some(
    (one) => one.from.in <= to + TIME_EPSILON && one.from.out > to + TIME_EPSILON,
  );
  const leftEnd = Math.max(...left.map(({ range }) => range.out));
  if (endedWithPictures) end = Math.max(end, leftEnd);
  const under = ownOver.some((one) => one.from.out >= to - TIME_EPSILON);
  if (under && left.length > 0) end = Math.min(end, leftEnd);
  return { chain, first, last, start, back, end, beganWithPictures, endedWithPictures };
}
