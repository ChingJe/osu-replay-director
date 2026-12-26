import { TIME_EPSILON } from './clips.ts';
import { inStep, isSong, movedRange, overlaps, rangeWithin, rankOf } from './fit-map.ts';
import type { NewRange, Reader } from './fit-map.ts';
import { extentOf, soundExtentOf } from './plays.ts';
import type { PlayExtents } from './plays.ts';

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
 * The song under two plays, whose clips are the first play's, sounds as long as either play is on
 * screen: pieces that go on from one another have one range, and keep the borders inside it.
 */
export function rangesOfSong(
  readers: readonly Reader[],
  was: PlayExtents,
  now: PlayExtents,
  rate: number,
): Map<string, NewRange> {
  const [soundWas, soundNow] = [soundExtentOf(was, 1), soundExtentOf(now, 1)];
  const on = readers.filter(({ clip }) => !clip.disabled);
  const songs = on.filter(({ clip }) => isSong(clip));
  const ranges = new Map<string, NewRange>();
  for (const chain of chainsOf(songs, rate)) {
    const [first, last] = [chain[0]!, chain.at(-1)!];
    const start = movedRange(first.from, soundWas, soundNow).in;
    let end = movedRange(last.from, soundWas, soundNow).out;

    const pictures = on.filter(
      (one) =>
        rankOf(one.clip) === 0 &&
        inStep(one, first, rate) &&
        chain.some(({ from }) => overlaps(from, one.from)),
    );
    const left = pictures.filter(({ range }) => range.fits);
    const pictureEnd = Math.max(...pictures.map(({ from }) => from.out));
    const pictureEndNow = Math.max(...left.map(({ range }) => range.out));
    // A song that ended with a play or with the pictures goes with that end, up to its next piece.
    const later = songs.filter(
      (one) => inStep(one, last, rate) && one.from.in > last.from.out + TIME_EPSILON,
    );
    const limit = Math.min(...later.map(({ from }) => from.in));
    const ends = [
      ...(meets(last.from.out, extentOf(was, 1).end) ? [extentOf(now, 1).end] : []),
      ...(meets(last.from.out, pictureEnd) ? [pictureEndNow] : []),
    ];
    end = Math.max(end, Math.min(limit, Math.max(...ends)));
    if (left.length > 0 && last.from.out <= pictureEnd + TIME_EPSILON) {
      end = Math.min(end, pictureEndNow);
    }

    const cuts = [
      ...chain.slice(1).map(({ from }) => Math.min(end, Math.max(start, from.in))),
      end,
    ];
    const pieces = chain.map((song, n) => ({ song, in: cuts[n - 1] ?? start, out: cuts[n]! }));
    const kept = pieces.filter((piece) => piece.out - piece.in >= piece.song.minimum);
    if (kept.length === 0) kept.push({ song: first, in: start, out: end });
    kept.forEach(({ song }, n) => {
      // One with too little left is part of the piece before it, or of the first that is left.
      const range = { in: n === 0 ? start : kept[n]!.in, out: kept[n + 1]?.in ?? end };
      ranges.set(song.clip.id, rangeWithin(range, soundNow, song.minimum));
    });
    for (const { song, ...range } of pieces) {
      if (!ranges.has(song.clip.id)) {
        ranges.set(song.clip.id, rangeWithin(range, soundNow, song.minimum));
      }
    }
  }
  return ranges;
}
