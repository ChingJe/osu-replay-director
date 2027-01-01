// What a card of two plays is looked at in. Every name and value is made up.

import type { OsuUser } from '../api-osu.ts';
import { SAMPLE_SCENE_DATA } from '../scenes/sample-scene-data.ts';
import type { SceneData } from '../scenes/scene-data.ts';
import type { CardState } from './card-states.ts';

/** One play of a pair and its player. */
interface PairPlayer {
  readonly name: string;
  readonly country: readonly [code: string, name: string];
  readonly rank: number;
  readonly id: number;
  /** The day of the play in December 2026. */
  readonly day: number;
  readonly play: Partial<SceneData['play']>;
}

const USER = SAMPLE_SCENE_DATA.player.online!;

const BEATMAP: SceneData['beatmap'] = {
  ...SAMPLE_SCENE_DATA.beatmap,
  title: 'Copper Tide',
  artist: 'Halvard Sene',
  version: 'Undertow',
  creator: 'Quenby',
  bpm: { main: 186, min: 186, max: 186 },
  lengthMs: 192_000,
  stars: 6.42,
  maxCombo: 1538,
};

function playOf({ name, country, rank, id, day, play }: PairPlayer): SceneData {
  return {
    ...SAMPLE_SCENE_DATA,
    player: {
      name,
      playedAt: new Date(2026, 11, day, 20).getTime(),
      online: {
        ...USER,
        userId: id,
        username: name,
        countryCode: country[0],
        countryName: country[1],
        globalRank: rank,
      } as OsuUser,
    },
    beatmap: BEATMAP,
    play: { ...SAMPLE_SCENE_DATA.play, client: 'lazer', ...play },
    online: null,
  };
}

const FIRST = playOf({
  name: 'Ostrelle',
  country: ['NL', 'Netherlands'],
  rank: 4812,
  id: 4_200_000_011,
  day: 21,
  play: {
    mods: [{ acronym: 'HD' }],
    score: 884_210,
    accuracy: 0.9874,
    maxCombo: 1204,
    counts: { count300: 1021, count100: 14, count50: 0, countMiss: 1 },
    grade: 'A',
    pp: 412,
    unstableRate: 84.2,
  },
});

const SECOND = playOf({
  name: 'Marlowick',
  country: ['CA', 'Canada'],
  rank: 7305,
  id: 4_200_000_012,
  day: 23,
  play: {
    mods: [{ acronym: 'HR' }],
    score: 968_540,
    accuracy: 0.9947,
    maxCombo: 1532,
    counts: { count300: 1028, count100: 8, count50: 0, countMiss: 0 },
    grade: 'S',
    pp: 468,
    unstableRate: 91.6,
  },
});

/** `data` with another result. */
const played = (data: SceneData, play: Partial<SceneData['play']>): SceneData => ({
  ...data,
  play: { ...data.play, ...play },
});

const FAILED_SECOND = played(SECOND, {
  grade: 'F',
  accuracy: 0.9631,
  maxCombo: 612,
  counts: { count300: 402, count100: 22, count50: 3, countMiss: 9 },
  unstableRate: 131,
  pp: 188,
  score: 312_400,
  failed: { atMs: 84_000, fraction: 0.44 },
});

const FAILED_FIRST = played(FIRST, {
  grade: 'F',
  counts: { count300: 214, count100: 9, count50: 1, countMiss: 0 },
  pp: 96,
  score: 148_020,
  failed: { atMs: 41_000, fraction: 0.21 },
});

const MANY_MODS = ['HD', 'HR', 'DT', 'SD', 'FL'].map((acronym) => ({ acronym }));

function long(data: SceneData, name: string): SceneData {
  return {
    ...played(data, { mods: MANY_MODS }),
    player: { ...data.player, name },
    beatmap: {
      ...BEATMAP,
      title: 'Copper Tide (The Lighthouse Keeper’s Extended Cut)',
      version: 'Undertow of the Thousandth Night',
      creator: 'Quenby of the Copper Tide',
    },
  };
}

const offline = (data: SceneData): SceneData => ({
  ...data,
  player: { ...data.player, online: null },
  beatmap: { ...data.beatmap, online: null },
});

type Pair = readonly [first: SceneData, second: SceneData];

const state = (
  name: string,
  [data, second]: Pair,
  options: CardState['options'] = {},
  time: CardState['time'] = 'settle',
): CardState => ({ name, data, second, options, time });

const ORDINARY: Pair = [FIRST, SECOND];
const LONG: Pair = [long(FIRST, 'Quillfeatherbay'), long(SECOND, 'Wanderingmoss_7')];
const OFFLINE: Pair = [offline(FIRST), offline(SECOND)];

/** The states every card of two plays is looked at in. */
function shared(times: readonly CardState['time'][]): CardState[] {
  return [
    ...times.map((time) => state(`two plays, ${time}`, ORDINARY, {}, time)),
    state('long names and many mods, settled', LONG),
    state('without the osu! API, settled', OFFLINE),
    state('no mods, settled', [played(FIRST, { mods: [] }), played(SECOND, { mods: [] })]),
    state('the mods off, settled', ORDINARY, { showMods: false }),
    state('a custom accent, settled', ORDINARY, { accent: '#ffcc22' }),
  ];
}

export function pairBeatmapStates(): CardState[] {
  return shared([0, 700, 'settle', 'exit']);
}

export function pairResultsStates(): CardState[] {
  const score = { compare: 'score' };
  const unknown = { pp: null, unstableRate: null };
  return [
    ...shared([0, 400, 1000, 'settle', 'exit']),
    state('failed, settled', [FIRST, FAILED_SECOND]),
    state('the first failed, settled', [FAILED_FIRST, SECOND]),
    state('both failed, settled', [FAILED_FIRST, FAILED_SECOND]),
    state('level, settled', [played(FIRST, { pp: 440.2 }), played(SECOND, { pp: 439.8 })]),
    state('by score, settled', ORDINARY, score),
    state(
      'close, by score, settled',
      [
        played(FIRST, { score: 968_100, accuracy: 0.98744 }),
        played(SECOND, { score: 968_540, accuracy: 0.98748 }),
      ],
      score,
    ),
    state('failed, by score, settled', [FIRST, FAILED_SECOND], score),
    state('a pp of four digits, settled', [
      played(FIRST, { pp: 1102 }),
      played(SECOND, { pp: 1284 }),
    ]),
    state('without the pp calculation, settled', [played(FIRST, unknown), played(SECOND, unknown)]),
    state('the credit off, settled', ORDINARY, { credit: false }),
  ];
}
