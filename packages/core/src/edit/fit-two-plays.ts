// Fitting the clips of two plays: those in step with each other move as a whole, so they stay in
// step whatever becomes of their ranges.

import { blocksOf, bodiesOf, hostsOf, moveBlocks, moveOfOff } from './fit-blocks.ts';
import { leadersOf, rankOf, TimeMap } from './fit-map.ts';
import type { Rates, Reader, Refit } from './fit-map.ts';
import { placeOf, settleReaders } from './fit-room.ts';
import type { Place, Spot } from './fit-room.ts';
import { rangesOfSong, soundOnce } from './fit-song.ts';
import { playOf, playsOf } from './plays.ts';
import type { PlayExtents, PlayNumber } from './plays.ts';

export interface PlaysInStep {
  map: TimeMap;
  /** For what hangs on the end of one play (a failure effect); none for a play without a clip that is on. */
  own: ReadonlyMap<PlayNumber, TimeMap>;
  places: ReadonlyMap<string, Place>;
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

/** Where the clips that read two plays go. What is off, or has too little left, moves nothing. */
export function placeInStep(
  readers: readonly Reader[],
  was: PlayExtents,
  now: PlayExtents,
  rates: Rates,
): PlaysInStep {
  const on = readers.filter(({ clip }) => !clip.disabled);
  const bodies = hostsOf(bodiesOf(on, rates.from));
  const blocks = blocksOf(bodies);

  const song = rangesOfSong(on, (reader) => blocks.get(reader), was, now, rates.from);
  // The bodies hold the same readers, so what is left of the song counts where they go.
  for (const reader of on) reader.range = song.get(reader.clip.id) ?? reader.range;

  const map = moveBlocks(bodies, blocks, rates);
  const moveOf = (reader: Reader): number =>
    blocks.get(reader)?.move ?? moveOfOff(reader, bodies, map, rates);
  const leading = bodies.filter(({ host }) => host === null);
  const lead = new Set(leading.flatMap((body) => body.readers));
  const claim = (reader: Reader): number => (lead.has(reader) ? 0 : 3) + rankOf(reader.clip);
  const spots = new Map<string, Spot>();
  for (const track of new Set(on.map((one) => one.track))) {
    const clips = on.filter((one) => one.track === track && one.range.fits);
    clips.sort((a, b) => claim(a) - claim(b) || a.from.start - b.from.start);
    for (const [id, spot] of settleReaders(clips, moveOf, rates)) spots.set(id, spot);
  }
  soundOnce(on, spots, rates.to);

  const own = new Map<PlayNumber, TimeMap>();
  for (const play of playsOf(was)) {
    const clips = on.filter(({ clip }) => playOf(clip) === play);
    if (clips.length > 0) own.set(play, ownMap(clips, spots, rates));
  }
  const places = new Map(
    readers.map((reader) => {
      const { id } = reader.clip;
      return [id, placeOf(reader, spots.get(id), moveOf(reader), rates)] as const;
    }),
  );
  return { map, own, places };
}
