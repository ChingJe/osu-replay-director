import { TIME_EPSILON } from './clips.ts';
import { inStep, isSong, movedRange, originOf, overlaps, rangeWithin, rankOf } from './fit-map.ts';
import type { NewRange, Reader } from './fit-map.ts';
import { soundExtentOf } from './plays.ts';
import type { PlayExtents } from './plays.ts';
import type { ReplayRange } from './replay.ts';

const meets = (a: number, b: number): boolean => Math.abs(a - b) <= TIME_EPSILON;

/** The pieces of the song that go on from one another, on whichever tracks. */
function chainsOf(songs: readonly Reader[], rate: number): Reader[][] {
  const chains: Reader[][] = [];
  for (const song of songs.toSorted((a, b) => a.from.start - b.from.start)) {
    const before = chains.find((chain) => {
      const last = chain.at(-1)!;
      return meets(last.from.out, song.from.in) && inStep(last, song, rate);
    });
    if (before === undefined) chains.push([song]);
    else before.push(song);
  }
  return chains;
}

/**
 * The song under two plays, whose clips are the first play's, goes with the end of the pictures of
 * either: pieces that go on from one another have one range, and keep the borders inside it. In a
 * block, whose clips move together, none goes on past the beginning of the next that is heard.
 */
export function rangesOfSong(
  on: readonly Reader[],
  blockOf: (reader: Reader) => unknown,
  was: PlayExtents,
  now: PlayExtents,
  rate: number,
): Map<string, NewRange> {
  const [soundWas, soundNow] = [soundExtentOf(was, 1), soundExtentOf(now, 1)];
  const ranges = new Map<string, NewRange>();
  const heard: { first: Reader; start: number }[] = [];
  const songs = on.filter(({ clip }) => isSong(clip));
  for (const chain of chainsOf(songs, rate).reverse()) {
    const [first, last] = [chain[0]!, chain.at(-1)!];
    const start = movedRange(first.from, soundWas, soundNow).in;
    const next = heard
      .filter((one) => one.first.from.start >= last.from.end - TIME_EPSILON)
      .filter((one) => blockOf(one.first) === blockOf(last))
      .map((one) => one.start + originOf(last.from, rate) - originOf(one.first.from, rate));
    const end = Math.min(endWithPictures(on, chain, soundWas, soundNow, rate), ...next);

    const cuts = [
      ...chain.slice(1).map(({ from }) => Math.min(end, Math.max(start, from.in))),
      end,
    ];
    const pieces = chain.map((song, n) => ({ song, in: cuts[n - 1] ?? start, out: cuts[n]! }));
    const kept = pieces.filter((piece) => piece.out - piece.in >= piece.song.minimum);
    if (kept.length === 0) kept.push({ song: first, in: start, out: end });
    if (end - start >= first.minimum) heard.push({ first, start });
    for (const { song, ...range } of pieces) {
      const n = kept.findIndex((piece) => piece.song === song);
      // One with too little left is part of the piece before it, or of the first that is left.
      const whole = { in: n === 0 ? start : range.in, out: kept[n + 1]?.in ?? end };
      ranges.set(
        song.clip.id,
        rangeWithin(n < 0 ? range : whole, song.from.in, soundNow, song.minimum),
      );
    }
  }
  return ranges;
}

function endWithPictures(
  on: readonly Reader[],
  chain: readonly Reader[],
  soundWas: Readonly<ReplayRange>,
  soundNow: Readonly<ReplayRange>,
  rate: number,
): number {
  const last = chain.at(-1)!;
  const end = movedRange(last.from, soundWas, soundNow).out;
  const pictures = on.filter((one) => rankOf(one.clip) === 0 && inStep(one, last, rate));
  const over = pictures.filter((one) => chain.some(({ from }) => overlaps(from, one.from)));
  const left = over.filter(({ range }) => range.fits);
  const overEnd = Math.max(...over.map(({ from }) => from.out));
  const overEndNow = Math.max(...left.map(({ range }) => range.out));
  // A song that ended with the pictures goes with their end; one that ended before them stays.
  const goesOn = pictures.some(({ from }) => meets(last.from.out, from.in));
  const grown = meets(last.from.out, overEnd) && !goesOn ? Math.max(end, overEndNow) : end;
  const within = left.length > 0 && last.from.out <= overEnd + TIME_EPSILON;
  return within ? Math.min(grown, overEndNow) : grown;
}
