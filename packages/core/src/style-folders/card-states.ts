/**
 * The states a card pack is looked at in, for the frame snapshots and the budget checks: the
 * made-up sample play with and without the osu! API, as Auto (with and without values typed for
 * its player), with parts of its data missing, with long names, with the mods that change the
 * difficulty, and with every switch of the card off, each at the moments of the card's own time
 * that matter (the start, in the middle of the entrances, settled, on the way out). Every value
 * is made up: names, ranks and numbers belong to no one. A look added to `CARD_LOOKS` is checked
 * in the same states.
 */
import type { OsuUser } from '../api-osu.ts';
import { sceneDataForCard } from '../scenes/player-values.ts';
import { SAMPLE_SCENE_DATA } from '../scenes/sample-scene-data.ts';
import type { SceneData } from '../scenes/scene-data.ts';
import { paramValues } from '../style-packs/run/param-values.ts';
import { sceneTimingOf } from '../style-packs/scene-timing.ts';
import type { StylePackManifest } from '../style-packs/types.ts';
import { DEFAULT_PICTURE_FRAME } from '../styles/picture-frame.ts';
import { DIRECTOR_THEME } from '../theme/theme.ts';
import { extremeFor } from './extreme-data.ts';
import { pairBeatmapStates, pairResultsStates } from './pair-card-states.ts';

/** The sample play with the osu! API. */
export const ONLINE: SceneData = SAMPLE_SCENE_DATA;

/** The sample play without the osu! API. */
export const OFFLINE: SceneData = {
  ...SAMPLE_SCENE_DATA,
  player: { ...SAMPLE_SCENE_DATA.player, online: null },
  beatmap: { ...SAMPLE_SCENE_DATA.beatmap, online: null },
  online: null,
};

/** Auto's play: no player, no date, no osu! API. */
export const AUTO: SceneData = {
  ...OFFLINE,
  player: { name: 'Auto', playedAt: null, online: null },
  play: { ...OFFLINE.play, auto: true },
};

/**
 * Auto's play on a beatmap the website has: no player, so no online part, but the beatmap's own
 * page (its status and date) is there.
 *
 * @internal Used by the tests of the cards.
 */
export const AUTO_ON_WEBSITE: SceneData = {
  ...AUTO,
  beatmap: { ...AUTO.beatmap, online: SAMPLE_SCENE_DATA.beatmap.online },
};

/**
 * A replay of a player the website does not have, on a beatmap it does: the same without the name's profile.
 *
 * @internal Used by the tests of the cards.
 */
export const UNKNOWN_PLAYER: SceneData = {
  ...SAMPLE_SCENE_DATA,
  player: { ...SAMPLE_SCENE_DATA.player, online: null },
  online: null,
};

/** The sample play with the website's data, a player and a beatmap that have given no more of it. */
export function withoutOnline(parts: {
  readonly badges?: boolean;
  readonly monthlyPlays?: boolean;
  readonly strains?: boolean;
  readonly cover?: boolean;
}): SceneData {
  const user = SAMPLE_SCENE_DATA.player.online!;
  return {
    ...SAMPLE_SCENE_DATA,
    player: {
      ...SAMPLE_SCENE_DATA.player,
      online: {
        ...user,
        ...(parts.badges === true ? { badges: 0, badgeList: [] } : {}),
        ...(parts.monthlyPlays === true ? { monthlyPlayCounts: [] } : {}),
        ...(parts.cover === true ? { coverUrl: null } : {}),
      },
    },
    beatmap: {
      ...SAMPLE_SCENE_DATA.beatmap,
      ...(parts.strains === true ? { strains: null } : {}),
    },
  };
}

export interface CardState {
  readonly name: string;
  readonly data: SceneData;
  /** The second play, of a card of two. */
  readonly second?: SceneData;
  readonly options: Record<string, boolean | string>;
  /** Ms of the card's own time; `settle` and `exit` stand for those of the pack. */
  readonly time: number | 'settle' | 'exit';
  /** Set for the states of the extreme data set: the checks read them, the snapshots leave them out. */
  readonly extreme?: true;
}

const PICTURES = {
  avatar: 'a'.repeat(64),
  background: 'b'.repeat(64),
  cover: 'c'.repeat(64),
  badge: 'd'.repeat(64),
};

/** The sample play with every picture of it downloaded (the application's pictures are by hash). */
const WITH_PICTURES: SceneData = (() => {
  const user = ONLINE.player.online!;
  const badgeUrls = user.badgeList.map((badge) => badge.imageUrl);
  const coverUrl = 'https://assets.ppy.sh/user-cover-presets/1/sample.jpg';
  return {
    ...ONLINE,
    player: { ...ONLINE.player, online: { ...user, coverUrl } },
    beatmap: { ...ONLINE.beatmap, backgroundUrl: 'ord://background/sample' },
    pictures: {
      [coverUrl]: PICTURES.cover,
      ...Object.fromEntries(badgeUrls.map((url) => [url, PICTURES.badge])),
    },
  };
})();

/**
 * The play with a long name, a long title, a long difficulty name and a long mapper's name, each
 * within what osu! allows: a player's name has 15 characters at most, a title 80.
 */
const LONG_NAMES: SceneData = {
  ...ONLINE,
  player: { ...ONLINE.player, name: 'AVeryLongNameOk' },
  beatmap: {
    ...ONLINE.beatmap,
    title: 'A Title So Long That It Has To Be Squeezed To Fit Beside The Stars',
    artist: 'An Artist With A Name Almost As Long As The Title Of The Song Itself',
    version: "Somebody's Extra Insane Difficulty Name That Goes On",
    creator: 'ALongMapperName',
  },
};

/** A name of ten characters and a rank of six digits: what a player ranked in the hundred thousands looks like. */
const TEN_AND_SIX: SceneData = {
  ...ONLINE,
  player: {
    ...ONLINE.player,
    name: 'Mochimochi',
    online: { ...ONLINE.player.online!, globalRank: 123_456 } as OsuUser,
  },
};

/** The long names with a rank of seven digits and stars of two. */
export const LONG_AND_WIDE: SceneData = {
  ...LONG_NAMES,
  player: {
    ...LONG_NAMES.player,
    online: { ...ONLINE.player.online!, globalRank: 1_234_567, countryRank: 123_456 } as OsuUser,
  },
  beatmap: { ...LONG_NAMES.beatmap, stars: 10.234 },
};

/**
 * The play with 32 mods (the most a play lists), with made-up acronyms. It is a stress case: real
 * plays carry at most about ten mods, so judge a layout by the heavy set of the extreme data.
 */
const MANY_MODS: SceneData = {
  ...OFFLINE,
  play: {
    ...OFFLINE.play,
    mods: Array.from({ length: 32 }, (_, at) => ({
      acronym: `M${String.fromCharCode(65 + (at % 26))}`,
    })),
  },
};

/** The sample player, who has played in one month only. */
const ONE_MONTH: SceneData = {
  ...ONLINE,
  player: {
    ...ONLINE.player,
    online: {
      ...ONLINE.player.online!,
      monthlyPlayCounts: [{ month: '2026-10', count: 312 }],
    } as OsuUser,
  },
};

/** The beatmap without the pp calculation: no stars, combo or strain. */
const NO_PERFORMANCE: SceneData = {
  ...ONLINE,
  beatmap: { ...ONLINE.beatmap, stars: null, maxCombo: null, strains: null },
  play: { ...ONLINE.play, pp: null, fcPp: null, ssPp: null },
};

/** The beatmap under HR (harder), EZ (easier) and DT (faster) against what its file says. */
function modded(acronyms: readonly string[], change: Partial<SceneData['beatmap']>): SceneData {
  // The sample is drawn with DT's rate; HR and EZ do not change it, so they keep the file's.
  const rate = acronyms.includes('DT')
    ? {}
    : { bpm: ONLINE.beatmap.base.bpm, lengthMs: ONLINE.beatmap.base.lengthMs };
  return {
    ...ONLINE,
    beatmap: { ...ONLINE.beatmap, ...rate, ...change },
    play: { ...ONLINE.play, mods: acronyms.map((acronym) => ({ acronym })) },
  };
}
const HR = modded(['HR'], { cs: 5.2, ar: 9.9, od: 9.9, hp: 8.4 });
const EZ = modded(['EZ'], { cs: 2, ar: 4.5, od: 4, hp: 3 });
const DT = modded(['DT'], {
  bpm: { main: 270, min: 270, max: 270 },
  lengthMs: 128_400,
  ar: 10.333,
  od: 9.778,
});

function playerStates(): CardState[] {
  const at = (
    name: string,
    data: SceneData,
    options: CardState['options'],
    time: CardState['time'],
  ) => ({ name, data, options, time }) satisfies CardState;
  return [
    ...[0, 400, 1200, 'settle', 'exit'].map((time) =>
      at(`online, ${time}`, ONLINE, {}, time as CardState['time']),
    ),
    at('online with the pictures, settled', WITH_PICTURES, {}, 'settle'),
    at('online with the pictures, entering', WITH_PICTURES, {}, 1400),
    at('without the osu! API, entering', OFFLINE, {}, 400),
    at('without the osu! API, settled', OFFLINE, {}, 'settle'),
    at('without the osu! API, on the way out', OFFLINE, {}, 'exit'),
    at('Auto, settled', AUTO, {}, 'settle'),
    at('32 mods, settled', MANY_MODS, {}, 'settle'),
    at(
      'without the cover, the badges and the plays',
      withoutOnline({ badges: true, monthlyPlays: true, cover: true }),
      {},
      'settle',
    ),
    at('one month of plays', ONE_MONTH, {}, 'settle'),
    at('a name of ten characters and a rank of six digits', TEN_AND_SIX, {}, 'settle'),
    at('a long name', LONG_NAMES, {}, 'settle'),
    at('a long name and a rank of seven digits', LONG_AND_WIDE, {}, 'settle'),
    at(
      'without the osu! API, a long title and artist',
      {
        ...LONG_NAMES,
        player: OFFLINE.player,
        beatmap: { ...LONG_NAMES.beatmap, online: null },
        online: null,
      },
      {},
      'settle',
    ),
    at(
      'every switch off',
      ONLINE,
      { cover: false, badges: false, playCount: false, facts: false },
      'settle',
    ),
    at('a custom accent', ONLINE, { accent: '#ffcc22' }, 'settle'),
  ];
}

function beatmapStates(): CardState[] {
  const at = (
    name: string,
    data: SceneData,
    options: CardState['options'],
    time: CardState['time'],
  ) => ({ name, data, options, time }) satisfies CardState;
  return [
    ...[0, 700, 1500, 'settle', 'exit'].map((time) =>
      at(`online, ${time}`, ONLINE, {}, time as CardState['time']),
    ),
    at('online with the pictures, settled', WITH_PICTURES, {}, 'settle'),
    at('without the osu! API, settled', OFFLINE, {}, 'settle'),
    at('Auto, settled', AUTO, {}, 'settle'),
    at('without the strain, settled', withoutOnline({ strains: true }), {}, 'settle'),
    at('without the pp calculation, settled', NO_PERFORMANCE, {}, 'settle'),
    at('long names, settled', LONG_NAMES, {}, 'settle'),
    at('long names and stars of two digits, settled', LONG_AND_WIDE, {}, 'settle'),
    at('HR: the bars have a tick', HR, {}, 'settle'),
    at('EZ: the bars have a tick', EZ, {}, 'settle'),
    at('DT: bpm and length before the mod', DT, {}, 'settle'),
    at('every switch off', ONLINE, { chart: false, facts: false }, 'settle'),
    at('a custom accent', ONLINE, { accent: '#ffcc22' }, 'settle'),
  ];
}

/** The play failed 58 s in, 45 % of the beatmap: it has no pp and its grade is F. */
export const FAILED: SceneData = {
  ...ONLINE,
  play: {
    ...ONLINE.play,
    grade: 'F',
    pp: null,
    fcPp: null,
    counts: { count300: 301, count100: 31, count50: 6, countMiss: 14 },
    maxCombo: 214,
    failed: { atMs: 58_000, fraction: 0.453 },
  },
  online: { ...ONLINE.online!, topPlayIndex: null },
};

/** The failed play without the osu! API. */
const FAILED_OFFLINE: SceneData = {
  ...FAILED,
  player: OFFLINE.player,
  beatmap: { ...FAILED.beatmap, online: null },
  online: null,
};

/** A play that takes no place among the best scores. */
const NO_PLACE: SceneData = { ...ONLINE, online: { ...ONLINE.online!, topPlayIndex: null } };

/** A play with no place among the first 50 of the beatmap's leaderboard. */
const NO_RANK: SceneData = { ...ONLINE, online: { ...ONLINE.online!, leaderboardRank: null } };

/** The website's data with a play whose pp was not calculated. */
const ONLINE_NO_PP: SceneData = {
  ...ONLINE,
  play: { ...ONLINE.play, pp: null, fcPp: null, ssPp: null },
};

/** The failed play when the website says it would have taken a place among the best scores. */
export const FAILED_PLACED: SceneData = {
  ...FAILED,
  online: { ...ONLINE.online!, topPlayIndex: 3 },
};

/**
 * Auto's play with what a person can type for it: a chosen picture, a rank and a pp, and a few
 * best scores of their own. Auto has no website player, so these are all the card knows of one.
 */
export const AUTO_TYPED: SceneData = sceneDataForCard(AUTO, {
  player: {
    avatar: {
      asset: { sha256: PICTURES.avatar, type: 'png', name: 'picture.png' },
      frame: DEFAULT_PICTURE_FRAME,
    },
    globalRank: 1234,
    pp: 8765.4,
  },
  topPlays: {
    edits: {},
    added: [
      { id: 'first', title: 'First Typed Score', mods: 'HDDT', accuracy: 0.9871, pp: 612.4 },
      { id: 'second', title: 'Second Typed Score', mods: 'HR', accuracy: 0.9624, pp: 548.9 },
      { id: 'third', title: 'Third Typed Score', mods: '', accuracy: 0.9418, pp: 497.2 },
    ],
  },
});

/** A title that has braces in it: drawn as it is, never read as a template. */
const BRACES: SceneData = {
  ...ONLINE,
  beatmap: { ...ONLINE.beatmap, title: 'Song {x} Mix' },
};

/** The play without the pp calculation and without the strain. */
export const NO_PP_OR_STRAIN: SceneData = {
  ...NO_PERFORMANCE,
  beatmap: { ...NO_PERFORMANCE.beatmap, strains: null },
};

/** The sample play with the player's best scores: a hundred, and this play at `index` among them. */
export function withBestScores(index: number): SceneData {
  const website = ONLINE.online!;
  const scores = Array.from({ length: 100 }, (_, at) => ({
    ...website.topPlays[at % website.topPlays.length]!,
    scoreId: 5000 + at,
    pp: 700 - at * 1.5,
  }));
  return { ...ONLINE, online: { ...website, topPlays: scores, topPlayIndex: index } };
}

function resultsStates(): CardState[] {
  const at = (
    name: string,
    data: SceneData,
    options: CardState['options'],
    time: CardState['time'],
  ) => ({ name, data, options, time }) satisfies CardState;
  return [
    ...[0, 400, 800, 1500, 1800, 1925, 'settle', 'exit'].map((time) =>
      at(`with the best scores, ${time}`, ONLINE, {}, time as CardState['time']),
    ),
    at('with the pictures, settled', WITH_PICTURES, {}, 'settle'),
    at('failed, entering', FAILED, {}, 900),
    at('failed, settled', FAILED, {}, 'settle'),
    at('Auto, settled', AUTO, {}, 'settle'),
    at('without the osu! API, settled', OFFLINE, {}, 'settle'),
    at('without the strain and the pp, settled', NO_PP_OR_STRAIN, {}, 'settle'),
    at('first place of the best scores, settled', withBestScores(0), {}, 'settle'),
    at('the hundredth place, inserting', withBestScores(99), {}, 1925),
    at('the hundredth place, settled', withBestScores(99), {}, 'settle'),
    at('failed with a place among the best, settled', FAILED_PLACED, {}, 'settle'),
    at('Auto with typed values, settled', AUTO_TYPED, {}, 'settle'),
    at('failed without the osu! API, settled', FAILED_OFFLINE, {}, 'settle'),
    at('no place among the best, settled', NO_PLACE, {}, 'settle'),
    at('no place on the leaderboard, settled', NO_RANK, {}, 'settle'),
    at('the website data without pp, settled', ONLINE_NO_PP, {}, 'settle'),
    at('a title with braces, settled', BRACES, {}, 'settle'),
    at('long names, settled', LONG_AND_WIDE, {}, 'settle'),
    at('32 mods, settled', MANY_MODS, {}, 'settle'),
    at('the best scores off, settled', ONLINE, { topPlays: false, ppSource: false }, 'settle'),
    at('a custom accent, settled', ONLINE, { accent: '#ffcc22' }, 'settle'),
    at('the credit off, settled', ONLINE, { credit: false }, 'settle'),
  ];
}

/** Every variant of the extreme data set, settled: the same for every card, and for both plays of one. */
function extremeStates(plays: StylePackManifest['plays']): CardState[] {
  return extremeFor('card').map((variant) => ({
    name: `extreme, ${variant.name}, settled`,
    data: variant.scene,
    ...(plays === undefined ? {} : { second: variant.scene }),
    options: {},
    time: 'settle',
    extreme: true,
  }));
}

function ownStates({ type, plays }: StylePackManifest): CardState[] {
  switch (type) {
    case 'playerCard':
      return playerStates();
    case 'beatmapCard':
      return plays === 2 ? pairBeatmapStates() : beatmapStates();
    case 'results':
      return plays === 2 ? pairResultsStates() : resultsStates();
    default:
      return [];
  }
}

/** The states a pack is checked in; none for a pack that is not a player or a beatmap card. */
export function statesOf(manifest: StylePackManifest): CardState[] {
  const states = ownStates(manifest);
  return states.length === 0 ? [] : [...states, ...extremeStates(manifest.plays)];
}

/** How far into the way out the `exit` state looks, ms; half of a way out shorter than twice this. */
const INTO_EXIT_MS = 200;

/** The time of a state in ms of the pack's own time. */
export function timeOf(state: CardState, manifest: StylePackManifest): number {
  const { settle, natural } = manifest.scene!;
  if (state.time === 'settle') return settle!;
  if (state.time === 'exit') {
    // The state's options say when the card leaves and for how long.
    const params = paramValues(manifest, state.options, DIRECTOR_THEME);
    const { out } = sceneTimingOf({ ...manifest, scene: manifest.scene! }, params);
    return natural - out + Math.min(INTO_EXIT_MS, out / 2);
  }
  return state.time;
}
