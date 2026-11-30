/**
 * The extreme data set: made-up plays whose texts and numbers are as long, as wide, as odd or as
 * missing as real data gets, to be drawn by every card, set of styles and thumbnail style. A
 * style that holds up for the sample play can still run text into its neighbour once a title is
 * 120 characters, a pp has four digits or a name is Japanese; the text box checker
 * (`frame-text-boxes.ts`) finds those cases in these variants.
 *
 * A variant carries one play in the three shapes the surfaces take it in: `scene` for the cards,
 * `hud` for the values of a set of styles during a play (they replace the middle of a play's),
 * and `thumbnail` for the thumbnail styles. Every name, number and title is invented; none
 * belongs to a real player, beatmap or score.
 */
import { SAMPLE_SCENE_DATA } from '../packages/core/src/index.ts';
import type {
  AppliedMod,
  OsuScore,
  OsuUser,
  SceneData,
  ThumbnailFacts,
} from '../packages/core/src/index.ts';
import { colourOfHex } from '../packages/core/src/style-packs/run/values.ts';
import type { Item, Value } from '../packages/core/src/style-packs/run/values.ts';

/** Where a variant is drawn: the cards, the HUD sets, the thumbnail styles. */
export type ExtremeSurface = 'card' | 'hud' | 'thumbnail';

export interface ExtremeVariant {
  readonly name: string;
  /** What is extreme about it, in a line. */
  readonly about: string;
  readonly surfaces: readonly ExtremeSurface[];
  /** The play as the cards take it. */
  readonly scene: SceneData;
  /** Values of a set of styles that replace the middle of a play's. */
  readonly hud: Readonly<Record<string, Value>>;
  /** The types of HUD element the values are for; every type when left out. */
  readonly elements?: readonly string[];
  /** For a leaderboard that follows the play: where the play's row is; left out for the top of the list. */
  readonly follow?: { readonly place: number; readonly known: boolean };
  /** The play as the thumbnail styles take it. */
  readonly thumbnail: ThumbnailFacts;
}

const BASE: SceneData = SAMPLE_SCENE_DATA;
const BASE_USER = BASE.player.online!;
const BASE_SCORES = BASE.online!.topPlays;

const ALL_SURFACES: readonly ExtremeSurface[] = ['card', 'hud', 'thumbnail'];

/** The play with `change` laid over its parts (one level: the parts of `change` replace). */
function scene(change: {
  player?: Partial<SceneData['player']>;
  user?: Partial<OsuUser> | null;
  beatmap?: Partial<SceneData['beatmap']>;
  play?: Partial<SceneData['play']>;
  online?: Partial<NonNullable<SceneData['online']>> | null;
}): SceneData {
  const user = change.user === null ? null : { ...BASE_USER, ...change.user };
  const online = change.online === null ? null : { ...BASE.online!, ...change.online };
  return {
    ...BASE,
    player: { ...BASE.player, online: user, ...change.player },
    beatmap: { ...BASE.beatmap, ...change.beatmap },
    play: { ...BASE.play, ...change.play },
    online,
  };
}

/** `letter` repeated to `length` characters. */
const many = (letter: string, length: number): string => letter.repeat(length);

/** A website score of the best scores, with `change`. */
function bestScore(at: number, change: Partial<OsuScore> = {}): OsuScore {
  return { ...BASE_SCORES[at % BASE_SCORES.length]!, scoreId: 9000 + at, ...change };
}

const mods = (...acronyms: string[]): AppliedMod[] => acronyms.map((acronym) => ({ acronym }));

// ---------------------------------------------------------------------------
// The values of a set of styles
// ---------------------------------------------------------------------------

/** One row of a leaderboard of the sets: the fields the leaderboard packs read. */
function row(
  rank: number | null,
  name: string,
  score: number,
  modString: string,
  live = false,
  pp = 702,
): Item {
  return {
    rank,
    'rank.text': rank === null ? '—' : String(rank),
    name,
    avatar: null,
    pp,
    score,
    'score.total': score,
    accuracy: 0.98,
    'combo.max': 1548,
    'count.miss': 0,
    mods: modString,
    grade: 'S',
    'grade.colour': colourOfHex('#f1c94a'),
    'accuracy.text': '98.00',
    live,
  };
}

/** A leaderboard of `count` rows, the play's (named `player`) at `at` (0 is first). */
function board(count: number, at: number | null, player = 'Player', score = 9_124_770): Item[] {
  return Array.from({ length: count }, (_, index) => {
    const live = index === at;
    return row(
      index + 1,
      live ? player : `Rival ${index + 1}`,
      score - index * 1000,
      ['HDDT', 'HR', '', 'DT'][index % 4]!,
      live,
      702 - index,
    );
  });
}

/** The values of a play of a set that the variants of the HUD change, all of them text or numbers. */
function hud(values: Record<string, Value>): Readonly<Record<string, Value>> {
  return values;
}

// ---------------------------------------------------------------------------
// The thumbnail's facts
// ---------------------------------------------------------------------------

/** The grade token of a thumbnail: silver and gold grades are written alike. */
function gradeToken(grade: SceneData['play']['grade']): string {
  return grade === 'X' || grade === 'XH' ? 'SS' : grade === 'SH' ? 'S' : grade;
}

/** What the thumbnail styles read of a scene: the text tokens, and how the play went. */
function thumbnailOf(data: SceneData): ThumbnailFacts {
  const user = data.player.online;
  const play = data.play;
  const counts = play.counts;
  const modsText = play.mods.length === 0 ? 'NM' : play.mods.map((mod) => mod.acronym).join('');
  const rank = data.online?.leaderboardRank ?? null;
  const misses = counts.countMiss;
  return {
    values: {
      player: data.player.name,
      artist: data.beatmap.artist,
      title: data.beatmap.title,
      diff: data.beatmap.version,
      mapper: data.beatmap.creator,
      stars: data.beatmap.stars === null ? '' : data.beatmap.stars.toFixed(2),
      mods: modsText,
      acc: (play.accuracy * 100).toFixed(2),
      pp: play.pp === null ? '' : String(Math.round(play.pp)),
      fcpp: play.fcPp === null ? '' : String(Math.round(play.fcPp)),
      combo: String(play.maxCombo),
      maxcombo: data.beatmap.maxCombo === null ? '' : String(data.beatmap.maxCombo),
      misses: String(misses),
      sliderbreaks: String(play.sliderBreaks),
      rank: rank === null ? '' : String(rank),
      bpm: String(Math.round(data.beatmap.bpm.main)),
      country: user?.countryCode ?? '',
      grade: gradeToken(play.grade),
    },
    status: {
      rank,
      topPlay: data.online === null ? null : data.online.topPlayIndex !== null,
      misses,
      sliderBreaks: play.sliderBreaks,
      ...(play.failed === null ? {} : { failed: true }),
    },
  };
}

/** A variant of one play on every surface unless `surfaces` says otherwise. */
function variant(
  name: string,
  about: string,
  data: SceneData,
  hudValues: Record<string, Value> = {},
  options: { surfaces?: readonly ExtremeSurface[] } = {},
): ExtremeVariant {
  return {
    name,
    about,
    surfaces: options.surfaces ?? ALL_SURFACES,
    scene: data,
    hud: hud(hudValues),
    thumbnail: thumbnailOf(data),
  };
}

// ---------------------------------------------------------------------------
// The variants
// ---------------------------------------------------------------------------

/** osu!'s limits on the texts, then past them: a title of 120 characters, a name of 15. */
const LONG_LATIN = variant(
  'long-latin',
  'title 120, artist 80, difficulty 80, mapper 30 and player 15 characters, all wide letters',
  scene({
    player: { name: many('W', 15) },
    user: { username: many('W', 15) },
    beatmap: {
      title: many('W', 120),
      artist: many('W', 80),
      version: many('W', 80),
      creator: many('W', 30),
    },
    play: { mods: mods('HD', 'DT', 'HR') },
  }),
  {
    'player.name': many('W', 15),
    'leaderboard.rows': board(8, 3, many('W', 15), 9_999_999),
  },
);

/** The narrowest letters and digits: a layout that reserves room by character count is too tight. */
const NARROW = variant(
  'narrow',
  'titles and names of i, l and 1',
  scene({
    player: { name: many('i', 15) },
    user: { username: many('i', 15) },
    beatmap: {
      title: many('i', 90),
      artist: many('l', 60),
      version: many('1', 40),
      creator: many('l', 15),
    },
  }),
  {
    'player.name': many('l', 15),
    'leaderboard.rows': board(8, 3, many('i', 15)),
  },
);

/** Full-width Japanese, Chinese and Korean titles mixed with half-width, and an ASCII name with punctuation. */
const CJK = variant(
  'cjk',
  'full-width titles in Japanese, Chinese and Korean; a name with spaces and brackets',
  scene({
    player: { name: 'x_[Mu] -Ku' },
    user: { username: 'x_[Mu] -Ku' },
    beatmap: {
      title: '夜明けの空に架かる虹の橋を渡って (TV Size) 〜 約束の彼方へ',
      artist: '星河燈火樂團 feat. 月見ヨル',
      version: '어둠 속의 별빛 [Another] 超絶',
      creator: 'ヒカリ_Hikari',
    },
  }),
  {
    'player.name': 'x_[Mu] -Ku',
    'leaderboard.rows': [
      row(1, 'a b_[c]-d', 9_100_000, 'HD'),
      row(2, 'x_[Mu] -Ku', 9_000_000, 'HDDT', true),
      row(3, '[x]  [y]', 8_900_000, ''),
      ...board(5, null).slice(3),
    ],
  },
);

/** The widest numbers every field of a play can hold. */
const BIG_NUMBERS = variant(
  'big-numbers',
  'pp of five digits, score of ten, combo 99,999x, ranks of seven digits, stars 15.99',
  scene({
    user: {
      globalRank: 9_999_999,
      countryRank: 999_999,
      pp: 25_678.9,
      playCount: 9_999_999,
      playTimeSeconds: 99_999_999,
      level: 128.99,
    },
    beatmap: {
      stars: 15.99,
      maxCombo: 99_999,
      cs: 10,
      ar: 11,
      od: 11,
      hp: 10,
      arMs: 300,
      odMs: 5,
      bpm: { main: 999, min: 0.5, max: 999 },
      base: { ...BASE.beatmap.base, bpm: { main: 999, min: 0.5, max: 999 }, lengthMs: 3_725_000 },
      lengthMs: 3_725_000,
    },
    play: {
      score: 9_999_999_999,
      maxCombo: 99_999,
      pp: 12_345.67,
      fcPp: 12_999.99,
      ssPp: 13_999.99,
      accuracy: 1,
      counts: { count300: 99_999, count100: 9_999, count50: 999, countMiss: 9_999 },
    },
    online: {
      leaderboardRank: 1,
      topPlays: [
        bestScore(0, { pp: 12_345.67 }),
        bestScore(1, { pp: 1234.5 }),
        bestScore(2, { pp: 9876.54 }),
        bestScore(3, { pp: 1234 }),
        bestScore(4, { pp: 1234 }),
        bestScore(5, { pp: 999.99 }),
        bestScore(6, { pp: 99.9 }),
        bestScore(7, { pp: 9.5 }),
      ],
      topPlayIndex: 0,
      totalPpBefore: 25_678.9,
      totalPpAfter: 25_999.9,
    },
  }),
  {
    score: 9_999_999_999,
    combo: 99_999,
    'combo.max': 99_999,
    pp: 12_345.67,
    'pp.fcNow': 12_999.99,
    'pp.ss': 13_999.99,
    stars: 15.99,
    'stars.text': '15.99',
    'beatmap.bpm': 999,
    'beat.bpm': 999,
    'progress.total': 3_725_000,
    'progress.elapsed': 1_862_500,
    accuracy: 1,
    'accuracy.text': '100.00',
    'count.great': 99_999,
    'count.ok': 9_999,
    'count.meh': 999,
    'count.miss': 9_999,
    'count.sliderBreak': 9_999,
    'player.globalRank': 9_999_999,
    'player.countryRank': 999_999,
    'k1.count': 9_999_999,
    'k2.count': 9_999_999,
    'k1.bpm': 999,
    'k2.bpm': 999,
    'hitError.unstableRate': 999.99,
    'leaderboard.rows': board(8, 3, many('W', 15), 9_999_999_999).map((entry, index) => ({
      ...entry,
      pp: 12_345.67 - index * 1000,
      'combo.max': 99_999,
    })),
  },
);

/** Every mod there is, in a shuffled order, with settings. */
const ALL_MODS_LIST: AppliedMod[] = [
  { acronym: 'DT', settings: { speed_change: 1.37 } },
  { acronym: 'HR' },
  { acronym: 'CL' },
  { acronym: 'TC' },
  { acronym: 'BL' },
  { acronym: 'HD' },
  { acronym: 'DA', settings: { circle_size: 5.5, approach_rate: 9.3, overall_difficulty: 8 } },
  { acronym: 'FL' },
  { acronym: 'SO' },
  { acronym: 'NF' },
  { acronym: 'EZ' },
  { acronym: 'SD' },
  { acronym: 'PF' },
  { acronym: 'TD' },
  { acronym: 'RX' },
  { acronym: 'AP' },
  { acronym: 'ST' },
  { acronym: 'AC' },
  { acronym: 'MR' },
  { acronym: 'RD' },
  { acronym: 'TP' },
  { acronym: 'SG' },
  { acronym: 'AL' },
  { acronym: 'CN' },
];

const ALL_MODS = variant(
  'all-mods',
  'every osu! and lazer mod in a shuffled order, with settings',
  scene({
    play: { mods: ALL_MODS_LIST },
    online: {
      topPlays: BASE_SCORES.map((score, at) => ({
        ...score,
        mods: [...ALL_MODS_LIST].reverse().slice(0, 4 + at),
      })),
    },
  }),
  {
    'play.mods': ALL_MODS_LIST.map((mod) => mod.acronym).join(''),
    'play.modList': ALL_MODS_LIST.map((mod) => ({ acronym: mod.acronym })),
    'leaderboard.rows': board(8, 3).map((entry) => ({
      ...entry,
      mods: ALL_MODS_LIST.map((mod) => mod.acronym).join(''),
    })),
  },
);

/** A replay from 2012, the best scores all from 2025 (they are newer than the play). */
const OLD_REPLAY = variant(
  'old-replay',
  'played in 2012; the best scores are all from 2025',
  scene({
    player: { playedAt: new Date(2012, 5, 3, 4, 7).getTime() },
    online: {
      topPlays: BASE_SCORES.map((score, at) => ({
        ...score,
        endedAt: new Date(2025, 1 + at, 10).getTime(),
      })),
      topPlayIndex: 2,
    },
  }),
  {},
);

/** Nothing the website gives, no titles, no pp, Auto; a loved map has none. */
const EMPTY = variant(
  'empty',
  'no country, picture, title, pp, leaderboard or best scores; offline; Auto',
  {
    ...BASE,
    player: { name: 'Auto', playedAt: null, online: null },
    beatmap: {
      ...BASE.beatmap,
      title: '',
      artist: '',
      version: '',
      creator: '',
      stars: null,
      maxCombo: null,
      strains: null,
      backgroundUrl: null,
      online: null,
    },
    play: { ...BASE.play, auto: true, pp: null, fcPp: null, ssPp: null, calculator: null },
    online: null,
    pictures: {},
  },
  {
    'player.name': 'Auto',
    'player.avatar': null,
    'player.country': null,
    'player.countryRank': null,
    'player.globalRank': null,
    pp: null,
    'pp.fcNow': null,
    'pp.ss': null,
    stars: null,
    'stars.text': null,
    'stars.colour': null,
    strains: null,
    'strains.position': null,
    'strains.readingPeak': null,
    'leaderboard.rows': null,
    'leaderboard.order': null,
    'leaderboard.liveRank': null,
  },
);

/** Where the play's row is on a leaderboard that follows it: after `place` scores, `known` or not. */
interface Follow {
  readonly place: number;
  readonly known: boolean;
}

/** A variant for the leaderboards: `rows` listed (the play's row marked live), the HUD packs of `elements` only. */
function boardVariant(
  name: string,
  about: string,
  rows: Item[],
  options: { surfaces?: readonly ExtremeSurface[]; follow?: Follow; rank?: number | null } = {},
): ExtremeVariant {
  const live = rows.findIndex((entry) => entry.live === true);
  const rank = options.rank === undefined ? (live < 0 ? null : live + 1) : options.rank;
  return {
    ...variant(
      name,
      about,
      scene({ online: { leaderboardRank: rank } }),
      { 'leaderboard.rows': rows, 'leaderboard.liveRank': live < 0 ? null : live + 1 },
      options.surfaces === undefined ? {} : { surfaces: options.surfaces },
    ),
    elements: ['leaderboard'],
    ...(options.follow === undefined ? {} : { follow: options.follow }),
  };
}

const TIED = [
  row(1, 'Rival 1', 9_000_000, 'HD'),
  row(2, 'Rival 2', 9_000_000, 'HD'),
  row(2, 'Player', 9_000_000, 'HD', true),
  row(2, 'Rival 4', 9_000_000, 'HD'),
  row(5, 'Rival 5', 8_900_000, 'HD'),
];

/** Fifty scores of the website and the play's row after them, with no rank (it is not on the board). */
const OUTSIDE = [
  ...board(50, null),
  { ...row(null, 'Player', 9_000_000, 'HD', true), 'rank.text': '—' },
];

const BOARD_VARIANTS: readonly ExtremeVariant[] = [
  boardVariant('board-first', 'the play is first on a full board', board(50, 0), {
    follow: { place: 0, known: true },
  }),
  boardVariant('board-last', 'the play is the fiftieth, the last row', board(50, 49), {
    follow: { place: 49, known: true },
  }),
  boardVariant('board-outside', 'the play is not on the board', OUTSIDE, {
    follow: { place: 50, known: false },
    rank: null,
  }),
  boardVariant('board-tied', 'rows with the same score', TIED, { surfaces: ['hud'] }),
  boardVariant('board-one-row', 'the board is the play alone', board(1, 0), {
    surfaces: ['hud'],
  }),
  boardVariant(
    'board-wide-rows',
    'ten-digit scores beside names of fifteen characters',
    board(8, 3, many('W', 15), 9_999_999_999),
    { surfaces: ['hud'] },
  ),
];

/** The play failed with the smallest numbers a card can show. */
const FAILED = variant(
  'failed',
  'a failed play with values of 1 to 5',
  scene({
    play: {
      grade: 'F',
      pp: null,
      fcPp: null,
      ssPp: null,
      score: 3,
      accuracy: 0.01,
      maxCombo: 2,
      counts: { count300: 1, count100: 2, count50: 3, countMiss: 5 },
      failed: { atMs: 1000, fraction: 0.004 },
    },
    online: { topPlayIndex: null },
  }),
  {
    score: 3,
    combo: 2,
    'combo.max': 2,
    pp: null,
    'pp.fcNow': null,
    accuracy: 0.01,
    'accuracy.text': '1.00',
    grade: 'F',
    hp: 0,
    'count.great': 1,
    'count.ok': 2,
    'count.meh': 3,
    'count.miss': 5,
    'count.sliderBreak': 4,
  },
);

/** Every variant, in the order they are listed. */
export const EXTREME_VARIANTS: readonly ExtremeVariant[] = [
  LONG_LATIN,
  NARROW,
  CJK,
  BIG_NUMBERS,
  ALL_MODS,
  OLD_REPLAY,
  EMPTY,
  ...BOARD_VARIANTS,
  FAILED,
];

/** The variants drawn on a surface. */
export function extremeFor(surface: ExtremeSurface): readonly ExtremeVariant[] {
  return EXTREME_VARIANTS.filter((entry) => entry.surfaces.includes(surface));
}
