import { TIME_EPSILON } from './clips.ts';
import { inStep, isSong, movedRange, originOf, overlaps, rangeWithin, rankOf } from './fit-map.ts';
import type { NewRange, Reader } from './fit-map.ts';
import type { Spot } from './fit-room.ts';
import { soundExtentOf } from './plays.ts';
import type { PlayExtents } from './plays.ts';
import type { ReplayRange } from './replay.ts';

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
 * The song under two plays goes with the pictures of either: pieces that go on from one another
 * have one range, and keep the borders inside it. In a block, one that becomes longer stops at the
 * next that is heard, or at the one before it, and that one becomes longer in its place.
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
  const songs = chains.map((chain) => songOf(on, chain, was, now, rate));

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

interface Edge {
  /** Where it goes, held by the pictures over the song that become shorter. */
  readonly at: number;
  /** Where it goes with those that become longer. */
  readonly far: number;
  /** Whether no picture in step with the song went on past it. */
  readonly withPictures: boolean;
}

/**
 * One end of a song: it sounds as long as either play is over it, in step with it or not. Where a
 * picture in step went on without it, it was ended by hand; one out of step may go on a little.
 */
function edgeOf(
  side: 'in' | 'out',
  on: readonly Reader[],
  chain: readonly Reader[],
  sound: readonly [was: ReplayRange, now: ReplayRange],
  rate: number,
): Edge {
  const song = side === 'in' ? chain[0]! : chain.at(-1)!;
  // Both ends are measured outwards, so the further one is the larger for either.
  const outwards = side === 'in' ? -1 : 1;
  const edge = outwards * song.from[side];
  const inSong = (one: Reader): number =>
    inStep(one, song, rate) ? 0 : originOf(song.from, rate) - originOf(one.from, rate);
  const edgeInSong = (one: Reader, end: 'in' | 'out'): number => one.from[end] + inSong(one);
  const edgeWas = (one: Reader): number => outwards * edgeInSong(one, side);
  const edgeNow = (one: Reader): number => outwards * (one.range[side] + inSong(one));

  const pictures = on.filter(({ clip }) => rankOf(clip) === 0);
  const own = pictures.filter((one) => inStep(one, song, rate));
  const over = pictures.filter((one) => chain.some(({ from }) => overlaps(from, one.from)));
  const left = over.filter(({ range }) => range.fits);
  const near = side === 'in' ? 'out' : 'in';
  const wentOn = pictures.filter(
    (one) =>
      edgeWas(one) > edge + TIME_EPSILON && outwards * edgeInSong(one, near) <= edge + TIME_EPSILON,
  );
  const withPictures = !wentOn.some((one) => own.includes(one));
  const endedByHand = wentOn.some((one) => edgeWas(one) >= edge + song.minimum);

  let at = outwards * movedRange(song.from, ...sound)[side];
  const reached = over.some((one) => own.includes(one) && edgeWas(one) >= edge - TIME_EPSILON);
  if (reached && left.length > 0) at = Math.min(at, Math.max(...left.map(edgeNow)));
  const longer = left.filter(
    (one) => edgeNow(one) > edgeWas(one) + TIME_EPSILON && (own.includes(one) || !endedByHand),
  );
  const limit = outwards * sound[1][side === 'in' ? 'start' : 'end'];
  const furthest = Math.min(limit, Math.max(...longer.map(edgeNow)));
  const far = withPictures ? Math.max(at, furthest) : at;
  return { at: outwards * at, far: outwards * far, withPictures };
}

function songOf(
  on: readonly Reader[],
  chain: readonly Reader[],
  was: PlayExtents,
  now: PlayExtents,
  rate: number,
): Song {
  const sound = [soundExtentOf(was, 1), soundExtentOf(now, 1)] as const;
  const start = edgeOf('in', on, chain, sound, rate);
  const end = edgeOf('out', on, chain, sound, rate);
  return {
    chain,
    first: chain[0]!,
    last: chain.at(-1)!,
    start: start.at,
    back: start.far,
    end: end.far,
    beganWithPictures: start.withPictures,
    endedWithPictures: end.withPictures,
  };
}

/**
 * Ends a song where the next one begins, on whichever track and in whichever block, once all have
 * their places. Two that sounded together before were made so, and still do.
 */
export function soundOnce(on: readonly Reader[], spots: Map<string, Spot>, rate: number): void {
  const songs = on
    .filter(({ clip }) => isSong(clip) && spots.has(clip.id))
    .sort((a, b) => a.from.start - b.from.start);
  const startOf = ({ clip }: Reader): number => spots.get(clip.id)!.start;
  const endOf = ({ clip }: Reader): number => {
    const { start, range } = spots.get(clip.id)!;
    return start + (range.out - range.in) / rate;
  };
  /** Keeps `reader` between two video times; with too little left it has no spot. */
  const keep = ({ clip, minimum }: Reader, from: number, until: number): boolean => {
    const { start, range } = spots.get(clip.id)!;
    const kept = { in: range.in + (from - start) * rate, out: range.in + (until - start) * rate };
    const fits = kept.out - kept.in >= minimum - TIME_EPSILON;
    if (fits) spots.set(clip.id, { start: from, range: kept });
    else spots.delete(clip.id);
    return fits;
  };

  const placed: Reader[] = [];
  for (const song of songs) {
    // One that went back over the whole of a song before it begins after that.
    const inside = placed.filter(
      (one) =>
        !overlaps(one.from, song.from) &&
        startOf(one) > startOf(song) + TIME_EPSILON &&
        endOf(one) < endOf(song) - TIME_EPSILON,
    );
    if (inside.length === 0 || keep(song, Math.max(...inside.map(endOf)), endOf(song))) {
      placed.push(song);
    }
  }
  const heard: Reader[] = [];
  for (const song of placed.sort(
    (a, b) => startOf(b) - startOf(a) || b.from.start - a.from.start,
  )) {
    const later = heard.filter((one) => !overlaps(one.from, song.from));
    const next = Math.min(...later.map(startOf));
    if (endOf(song) <= next + TIME_EPSILON || keep(song, startOf(song), next)) heard.push(song);
  }
}
