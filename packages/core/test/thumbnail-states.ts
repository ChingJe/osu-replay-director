/**
 * The states the thumbnail styles of the sets are looked at in: each result of a play (a full
 * combo, misses, misses with slider breaks, slider breaks only) and each kind of data (a replay
 * with the website's data, a replay without it, a beatmap alone), the odd cases (a failed play,
 * Auto, no place, no picture, no mods, a very long title and name) and the variants of the
 * extreme data set. Every name and number is made up.
 */
import { extremeFor } from '../../../test-support/extreme-data.ts';
import type { Facts } from './thumbnail-pack-fixtures.ts';

export const WEBSITE_VALUES = {
  player: 'Sample Player',
  artist: 'Lumen Drift',
  title: 'Velvet Horizon',
  diff: 'Crimson Insane',
  stars: '7.21',
  mods: 'HDDT',
  acc: '98.71',
  pp: '584',
  fcpp: '617',
  combo: '1201',
  maxcombo: '1284',
  bpm: '270',
  country: 'FI',
  rank: '3',
  grade: 'S',
};
export const BEATMAP_VALUES = {
  artist: 'Lumen Drift',
  title: 'Velvet Horizon',
  diff: 'Crimson Insane',
  stars: '7.21',
};

/** The facts of a play with `misses` and `sliderBreaks`, as the project's own play gives them. */
export const played = (
  misses: number,
  sliderBreaks: number,
  values: Record<string, string> = WEBSITE_VALUES,
  status: Partial<Facts['status']> = {},
): Facts => ({
  values: { ...values, misses: String(misses), sliderbreaks: String(sliderBreaks) },
  status: { rank: 3, topPlay: false, misses, sliderBreaks, ...status },
});

const RESULTS: readonly [string, number, number][] = [
  ['fc', 0, 0],
  ['3-misses', 3, 0],
  ['3-misses-2-slider-breaks', 3, 2],
  ['1-slider-break', 0, 1],
];

const NO_WEBSITE = {
  ...WEBSITE_VALUES,
  rank: '',
  country: '',
};

const LONG = {
  ...WEBSITE_VALUES,
  title: 'An Extraordinarily Long Title That Goes On And On And On Past Every Reasonable Limit',
  player: 'A Player With An Unreasonably Long Name Indeed',
};

export interface ThumbnailState {
  readonly name: string;
  readonly facts: Facts;
  readonly images?: { avatar?: boolean; background?: boolean };
  /** Set for the states of the extreme data set: the checks read them, the snapshots leave them out. */
  readonly extreme?: true;
}

/** Every state a set is drawn in, in the order of its snapshot file, the extreme ones last. */
export function thumbnailStates(): ThumbnailState[] {
  const pictures = { avatar: true, background: true };
  const list: ThumbnailState[] = [];
  for (const [name, misses, breaks] of RESULTS) {
    list.push({ name: `project, ${name}`, facts: played(misses, breaks), images: pictures });
    list.push({
      name: `replay without the website, ${name}`,
      facts: played(misses, breaks, NO_WEBSITE, { rank: null, topPlay: null }),
      images: { background: true },
    });
  }
  list.push({
    name: 'beatmap only',
    facts: {
      values: BEATMAP_VALUES,
      status: { rank: null, topPlay: null, misses: null, sliderBreaks: null },
    },
    images: { background: true },
  });
  list.push({
    name: 'failed play',
    facts: played(8, 0, { ...WEBSITE_VALUES, grade: 'F', pp: '', fcpp: '' }),
    images: pictures,
  });
  list.push({
    name: 'Auto',
    facts: played(0, 0, { ...WEBSITE_VALUES, player: 'Auto', mods: 'NM', rank: '', country: '' }),
    images: pictures,
  });
  list.push({
    name: 'no picture of the player',
    facts: played(0, 0),
    images: { background: true },
  });
  list.push({ name: 'no mods', facts: played(0, 0, { ...WEBSITE_VALUES, mods: 'NM' }) });
  list.push({ name: 'a very long title and name', facts: played(3, 1, LONG), images: pictures });
  for (const variant of extremeFor('thumbnail')) {
    list.push({
      name: `extreme, ${variant.name}`,
      facts: variant.thumbnail,
      images: pictures,
      extreme: true,
    });
  }
  return list;
}
