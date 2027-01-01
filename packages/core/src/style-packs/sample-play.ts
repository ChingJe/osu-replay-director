/**
 * A made-up play for drawing a style away from a real one: its values at the start, in the middle
 * and just after a combo break (names, ranks and numbers belong to no one).
 */
import { emptyBins, moundBins } from './hit-bins-sample.ts';
import { countryValues } from './run/flags.ts';
import { colourOfHex } from './run/values.ts';
import type { Item, Value } from './run/values.ts';

export const TIME = 10_000;

const colour = (hex: string): Value => colourOfHex(hex);

/** The leaderboard: eight made-up players (twelve with `count`), the play being shown fourth. */
export function board(count = 8): Item[] {
  const names = [
    'Alder',
    'Birch',
    'Cedar',
    'Player',
    'Elm',
    'Fir',
    'Gorse',
    'Hazel',
    'Ivy',
    'Juniper',
    'Larch',
    'Maple',
  ].slice(0, count);
  return names.map((name, index) => ({
    rank: index + 1,
    'rank.text': String(index + 1),
    name,
    avatar: null,
    pp: 702 - index * 21,
    score: 9_124_770 - index * 610_000,
    'score.total': 9_124_770 - index * 610_000,
    accuracy: 0.99 - index * 0.004,
    'combo.max': 1548 - index * 37,
    'count.miss': index % 3 === 0 ? 1 : 0,
    mods: ['HD', 'HDHR', 'HD', 'HDDT', 'DT', '', 'HR', 'HDDTHR'][index % 8]!,
    grade: index < 3 ? 'S' : 'A',
    'grade.colour': colour(index < 3 ? '#f1c94a' : '#6fdc8c'),
    'accuracy.text': (99 - index * 0.4).toFixed(2),
    live: index === 3,
  }));
}

/** The strain graph: sixty sections rising and falling. */
function strains(): Item[] {
  return Array.from({ length: 60 }, (_, index) => {
    const total = 0.4 + 0.5 * Math.abs(Math.sin(index / 6));
    return {
      x: (index + 0.5) / 60,
      aim: 0.3 + 0.25 * Math.sin(index / 5) + (index > 42 && index < 52 ? 0.25 : 0),
      speed: 0.15 + 0.1 * Math.cos(index / 4),
      reading: 0.2 + 0.12 * Math.sin(index / 7 + 1),
      total,
      // Reading is a part of the total, a quarter to a third of it.
      readingPart: total * (0.3 + 0.05 * Math.sin(index / 3)),
    };
  });
}

/** The key presses of the last seconds: a few on each key, the second key held at the end. */
function presses(now: number, place: 'key' | 'lane'): Item[] {
  const list: Item[] = [];
  for (let index = 0; index < 12; index++) {
    const start = now - 4000 + index * 300;
    const end = index === 11 ? now : start + 120;
    list.push({ [place]: (index % 2) + 1, start, end, beatmapStart: start, beatmapEnd: end });
  }
  return list;
}

/** The values of a play in the middle, all of them present. */
export function middle(): Record<string, Value> {
  return {
    hp: 0.72,
    time: TIME,
    beatmapTime: TIME,
    rate: 1,
    client: 'stable',
    'progress.total': 245_000,
    'progress.elapsed': TIME,
    progress: 0.46,
    stars: 9.61,
    'stars.text': '9.61',
    'stars.colour': colour('#4aa3df'),
    'beatmap.stars': 9.61,
    'beatmap.stars.text': '9.61',
    'beatmap.title': 'Sample Song',
    'beatmap.version': 'Insane',
    'beatmap.bpm': 285,
    'beat.bpm': 285,
    'beat.length': 210.5,
    'beat.phase': 0.4,
    'beat.index': 12,
    kiai: false,
    score: 6_369_594,
    accuracy: 0.9842,
    'accuracy.text': '98.42',
    grade: 'S',
    'grade.colour': colour('#6fdc8c'),
    combo: 412,
    'combo.max': 520,
    'beatmap.maxCombo': 1548,
    pp: 515.4,
    'left.pp': 515.4,
    'right.pp': 498.2,
    'left.score': 968_240,
    'right.score': 951_790,
    'pp.fcNow': 1477.2,
    'pp.ss': 1500,
    'count.great': 300,
    'count.ok': 14,
    'count.meh': 2,
    'count.miss': 1,
    'count.sliderBreak': 1,
    'hitError.unstableRate': 137.72,
    'hitError.average': 3.4,
    'hitError.marks': [-60, -25, -5, 0, 12, 33, 70, 95].map((offset, index) => ({
      offset,
      result: Math.abs(offset) < 40 ? 300 : 100,
      fade: index / 10,
    })),
    'hitError.bins': moundBins(),
    'hitWindow.great': 40,
    'hitWindow.ok': 80,
    'hitWindow.meh': 120,
    'player.name': 'Player',
    'player.avatar': null,
    ...countryValues('FI'),
    'player.countryRank': 3,
    'player.globalRank': 12,
    'play.modList': [{ acronym: 'HD' }, { acronym: 'DT' }],
    'play.mods': 'HDDT',
    'keys.presses': presses(TIME, 'key'),
    'keys.used': [
      { key: 1, label: 'K1', pressed: false },
      { key: 2, label: 'K2', pressed: true },
    ],
    'keys.usedPresses': presses(TIME, 'lane'),
    'k1.pressed': false,
    'k2.pressed': true,
    'k1.count': 760,
    'k2.count': 724,
    'k1.bpm': 180,
    'k2.bpm': 90,
    'k1.sinceDown': 1000,
    'k2.sinceDown': 700,
    'k1.sinceUp': 880,
    'k2.sinceUp': 1180,
    'k1.label': 'K1',
    'k2.label': 'K2',
    strains: strains(),
    'strains.position': 0.46,
    'strains.readingPeak': 0.8,
    'leaderboard.rows': board(),
    'leaderboard.order': 'score',
    'leaderboard.liveRank': 4,
    'leaderboard.filter': '',
  };
}

/** The values of a play that has just begun, over those of the middle: nothing scored or hit. */
export const START_VALUES: Record<string, Value> = {
  hp: 1,
  progress: 0,
  'progress.elapsed': 0,
  score: 0,
  accuracy: 1,
  'accuracy.text': '100.00',
  grade: 'SS',
  combo: 0,
  'combo.max': 0,
  pp: 0,
  'left.pp': 0,
  'right.pp': 0,
  'left.score': 0,
  'right.score': 0,
  'pp.fcNow': 0,
  'count.great': 0,
  'count.ok': 0,
  'count.meh': 0,
  'count.miss': 0,
  'count.sliderBreak': 0,
  'hitError.unstableRate': null,
  'hitError.average': null,
  'hitError.marks': [],
  'hitError.bins': emptyBins(),
  'keys.presses': [],
  'keys.used': [
    { key: 1, label: 'K1', pressed: false },
    { key: 2, label: 'K2', pressed: false },
  ],
  'keys.usedPresses': [],
  'k1.pressed': false,
  'k2.pressed': false,
  'k1.count': 0,
  'k2.count': 0,
  'k1.bpm': 0,
  'k2.bpm': 0,
  'k1.sinceDown': null,
  'k2.sinceDown': null,
  'k1.sinceUp': null,
  'k2.sinceUp': null,
  'strains.position': 0,
  'beat.phase': 0,
  'beat.index': 0,
};

/** Just after a combo break: what differs from the middle of the play. */
export const AFTER_BREAK = {
  time: TIME + 100,
  values: { combo: 0, 'count.miss': 2, 'k1.pressed': false },
  events: {
    miss: [{ time: TIME, data: {} }],
    'combo.break': [{ time: TIME, data: { lost: 412 } }],
  },
};
