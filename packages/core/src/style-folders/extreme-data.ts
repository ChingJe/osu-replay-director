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
 *
 * The extremes stay within what real data can hold, so that a finding here is a problem a user
 * can meet, not an impossible value. The limits, and where they come from (all public):
 * - Player names: 3 to 15 characters (osu-web `UsernameValidation`, `LENGTH_MAX`); the mapper of
 *   a ranked map is a player, so also at most 15.
 * - Title, artist and difficulty names: at most 80 characters (osu-web database columns
 *   `osu_beatmapsets.title`/`artist` and `osu_beatmaps.version`, `varchar(80)`).
 * - Score: at most 2,147,483,647, the int32 of the `.osr` header and of the website's
 *   `legacy_total_score`.
 * - pp of a play: four digits (ranked records stay under about 1,400); the best scores of a
 *   player stay under about 1,500. Total pp may have five digits.
 * - Key counts: at most 99,999 (about one per object, split over two keys); play count at most
 *   999,999. Combo and the 300 count may have five digits (marathons); misses and slider breaks
 *   at most 999, the 100 count four digits.
 * - Mods: a set that lazer allows together. Its incompatibilities are in `OsuRuleset.GetModsFor`
 *   (`MultiMod` groups such as HalfTime/Daycore, SuddenDeath/Perfect, DoubleTime/Nightcore,
 *   Hidden/Traceable, Flashlight/Blinds) and in each mod's `IncompatibleMods` (osu!lazer, MIT):
 *   so no EZ with HR, HR with Mirror, NF with SD, or two mods of one group.
 */
import { acronymsInWrittenOrder } from '../mods.ts';
import type { AppliedMod } from '../mods.ts';
import type { OsuScore, OsuUser } from '../api-osu.ts';
import { SAMPLE_SCENE_DATA } from '../scenes/sample-scene-data.ts';
import type { SceneData } from '../scenes/scene-data.ts';
import type { ThumbnailFacts } from '../thumbnail/thumbnail-data.ts';
import { sceneFacts } from '../thumbnail/thumbnail-data.ts';
import { gradeColour } from '../grade-colors.ts';
import { countryValues } from '../style-packs/run/flags.ts';
import { modIconRef } from '../style-packs/run/mod-icon-items.ts';
import { colourOfHex, colourOfNumber } from '../style-packs/run/values.ts';
import type { Item, Value } from '../style-packs/run/values.ts';
import { fullBins } from '../style-packs/hit-bins-sample.ts';

/** Where a variant is drawn: the cards, the HUD sets, the thumbnail styles. */
export type ExtremeSurface = 'card' | 'hud' | 'thumbnail';

/** Where the play's row is on a leaderboard that follows it: after `place` scores, `known` or not. */
interface Follow {
  readonly place: number;
  readonly known: boolean;
}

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
  readonly follow?: Follow;
  /** The play as the thumbnail styles take it. */
  readonly thumbnail: ThumbnailFacts;
}

/** The time the thumbnail facts are made at (they use it only for a play with no date). */
const SAMPLE_NOW = new Date(2026, 9, 13).getTime();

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

// ---------------------------------------------------------------------------
// The thumbnail's facts
// ---------------------------------------------------------------------------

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
    hud: {
      'beatmap.title': data.beatmap.title,
      'beatmap.version': data.beatmap.version,
      ...hudValues,
    },
    thumbnail: sceneFacts(data, 'Sample skin', SAMPLE_NOW, null),
  };
}

// ---------------------------------------------------------------------------
// The variants
// ---------------------------------------------------------------------------

/** osu!'s limits on the texts: 80 characters for a title, 15 for a name. */
const LONG_LATIN = variant(
  'long-latin',
  'title, artist and difficulty of 80, mapper and player of 15 characters, all wide letters',
  scene({
    player: { name: many('W', 15) },
    user: { username: many('W', 15) },
    beatmap: {
      title: many('W', 80),
      artist: many('W', 80),
      version: many('W', 80),
      creator: many('W', 15),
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
    user: { username: many('i', 15), countryCode: 'CH' },
    beatmap: {
      title: many('i', 80),
      artist: many('l', 60),
      version: many('1', 40),
      creator: many('l', 15),
    },
  }),
  {
    'player.name': many('l', 15),
    ...countryValues('CH'),
    'leaderboard.rows': board(8, 3, many('i', 15)),
  },
);

/** Full-width Japanese, Chinese and Korean titles mixed with half-width, and an ASCII name with punctuation. */
const CJK = variant(
  'cjk',
  'full-width titles in Japanese, Chinese and Korean; a name with spaces and brackets',
  scene({
    player: { name: 'zz_[Fake] -Qx' },
    user: { username: 'zz_[Fake] -Qx', countryCode: 'NP' },
    beatmap: {
      title: '夜明けの空に架かる虹の橋を渡って (TV Size) 〜 約束の彼方へ',
      artist: '星河燈火樂團 feat. ダミー太郎',
      version: '어둠 속의 별빛 [Another] 超絶',
      creator: 'ヒカリ_Hikari',
    },
  }),
  {
    'player.name': 'zz_[Fake] -Qx',
    ...countryValues('NP'),
    'leaderboard.rows': [
      row(1, 'a b_[c]-d', 9_100_000, 'HD'),
      row(2, 'zz_[Fake] -Qx', 9_000_000, 'HDDT', true),
      row(3, '[x]  [y]', 8_900_000, ''),
      ...board(5, null).slice(3),
    ],
  },
);

/** The widest numbers every field of a play can hold. */
const BIG_NUMBERS = variant(
  'big-numbers',
  'pp of four digits, score of ten, combo 99999x, ranks of seven digits, stars 15.99',
  scene({
    user: {
      globalRank: 9_999_999,
      countryRank: 999_999,
      pp: 25_678.9,
      playCount: 999_999,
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
      score: 2_147_483_647,
      maxCombo: 99_999,
      pp: 1_234.56,
      fcPp: 1_299.99,
      ssPp: 1_399.99,
      accuracy: 1,
      counts: { count300: 99_999, count100: 9_999, count50: 999, countMiss: 999 },
    },
    online: {
      leaderboardRank: 1,
      topPlays: [
        bestScore(0, { pp: 1_499.5 }),
        bestScore(1, { pp: 1234.5 }),
        bestScore(2, { pp: 1_234.56 }),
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
    score: 2_147_483_647,
    combo: 99_999,
    'combo.max': 99_999,
    'beatmap.maxCombo': 99_999,
    pp: 1_234.56,
    'left.pp': 1_234.56,
    'right.pp': 1_388.88,
    'left.score': 1_111_111,
    'right.score': 1_234_567,
    'pp.fcNow': 1_299.99,
    'pp.ss': 1_399.99,
    stars: 15.99,
    'stars.text': '15.99',
    'beatmap.stars': 15.99,
    'beatmap.stars.text': '15.99',
    'beatmap.bpm': 999,
    'beat.bpm': 999,
    'progress.total': 3_725_000,
    'progress.elapsed': 1_862_500,
    accuracy: 1,
    'accuracy.text': '100.00',
    'count.great': 99_999,
    'count.ok': 9_999,
    'count.meh': 999,
    'count.miss': 999,
    'count.sliderBreak': 999,
    'player.globalRank': 9_999_999,
    'player.countryRank': 999_999,
    'k1.count': 99_999,
    'k2.count': 99_999,
    'k1.bpm': 999,
    'k2.bpm': 999,
    'k1.sinceDown': 3_725_000,
    'k2.sinceDown': 3_725_000,
    'k1.sinceUp': 3_724_900,
    'k2.sinceUp': 3_724_900,
    'hitError.unstableRate': 999.99,
    'hitError.bins': fullBins(),
    'leaderboard.rows': board(8, 3, many('W', 15), 2_147_483_647).map((entry, index) => ({
      ...entry,
      pp: 1_399.99 - index * 100,
      'combo.max': 99_999,
    })),
  },
);

/**
 * A heavy set that lazer lets be played together, in a shuffled order, with settings: none of
 * its mods is in a `MultiMod` group or an `IncompatibleMods` list with another (see the header).
 * That leaves DT with HR (Mirror excludes it), HD, FL, Classic, SD, Touch Device and Spun Out:
 * eight mods, more than ranked play ever uses (up to about six).
 */
const HEAVY_MODS_LIST: AppliedMod[] = [
  { acronym: 'DT', settings: { speed_change: 1.37 } },
  { acronym: 'HR' },
  { acronym: 'CL' },
  { acronym: 'FL' },
  { acronym: 'HD' },
  { acronym: 'SD' },
  { acronym: 'TD' },
  { acronym: 'SO' },
];

const HEAVY_ACRONYMS = acronymsInWrittenOrder(HEAVY_MODS_LIST.map((mod) => mod.acronym));

const HEAVY_MODS = variant(
  'heavy-mods',
  'a heavy set of eight mods that lazer allows together, in a shuffled order, with settings',
  scene({
    play: { mods: HEAVY_MODS_LIST },
    online: {
      // The best scores of a player seldom carry more than six mods.
      topPlays: BASE_SCORES.map((score, at) => ({
        ...score,
        mods: [...HEAVY_MODS_LIST].reverse().slice(0, Math.min(4 + at, 6)),
      })),
    },
  }),
  {
    'play.mods': HEAVY_ACRONYMS.join(''),
    'play.modList': HEAVY_ACRONYMS.map((acronym) => ({ acronym })),
    'leaderboard.rows': board(8, 3).map((entry) => ({
      ...entry,
      mods: HEAVY_ACRONYMS.join(''),
    })),
  },
);

/**
 * The heavy set with the most misses a play is given here, at the last place a leaderboard of the
 * website has (the hundredth): a long caption for a thumbnail (the place, the mods and the misses),
 * the longest of the extreme data, beside the big grade, an A as the best a play with misses gets.
 * The beatmap has an object for each 300 and each miss.
 */
const LONG_CAPTION = variant(
  'long-caption',
  'the heavy set of mods with 999 misses at the hundredth place of the leaderboard, graded A',
  scene({
    play: {
      grade: 'A',
      accuracy: 9_999 / 10_998,
      mods: HEAVY_MODS_LIST,
      counts: { count300: 9_999, count100: 0, count50: 0, countMiss: 999 },
    },
    beatmap: {
      maxCombo: 10_998,
      online: { ...BASE.beatmap.online!, maxCombo: 10_998 },
    },
    online: { leaderboardRank: 100 },
  }),
  {},
  { surfaces: ['thumbnail'] },
);

/**
 * Every mod of the osu!standard ruleset, which is more than a play can have (lazer allows far
 * fewer together; 30 here) and under the most the style packs' list of a play's mods holds (32): the widest row
 * the mods element is asked to draw, with the speed written after it.
 */
const EVERY_MOD = [
  'EZ',
  'NF',
  'HT',
  'DC',
  'HR',
  'SD',
  'PF',
  'DT',
  'NC',
  'HD',
  'FL',
  'BL',
  'ST',
  'AC',
  'TP',
  'DA',
  'CL',
  'RX',
  'AP',
  'SO',
  'TD',
  'MR',
  'AL',
  'SG',
  'CN',
  'TC',
  'FI',
  'WU',
  'WD',
  'SV2',
];

/** The list of a play's mods as the mods element reads it, with an icon for each when `icons`. */
function everyModList(icons: boolean): Item[] {
  return acronymsInWrittenOrder(EVERY_MOD).map((acronym) =>
    icons ? { acronym, icon: modIconRef('skin:a', acronym), 'icon.aspect': 2.1 } : { acronym },
  );
}

const EVERY_MOD_VARIANT = variant(
  'every-mod',
  'every mod at once, a custom speed written after them',
  scene({ play: { mods: mods(...EVERY_MOD) } }),
  { 'play.modList': everyModList(false), rate: 1.37, 'rate.normal': 1.5 },
  { surfaces: ['hud'] },
);

const EVERY_MOD_ICONS = variant(
  'every-mod-icons',
  'every mod at once as the widest icons a skin has, a custom speed after them',
  scene({ play: { mods: mods(...EVERY_MOD) } }),
  {
    'play.modList': everyModList(true),
    'play.hasModIcons': true,
    rate: 1.37,
    'rate.normal': 1.5,
  },
  { surfaces: ['hud'] },
);

/** A card without the website: the widest name the replay can carry beside the most chips the row keeps clear for. */
const OFFLINE_SIX_MODS = variant(
  'offline-six-mods',
  'offline (no website data); six mods and a player name of 15 wide letters',
  scene({
    player: { name: many('W', 15) },
    user: null,
    online: null,
    play: { mods: mods('HD', 'DT', 'HR', 'FL', 'NF', 'SO') },
  }),
  {},
  { surfaces: ['card'] },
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
    ...countryValues(null),
    'player.countryRank': null,
    'player.globalRank': null,
    pp: null,
    'left.pp': null,
    'right.pp': null,
    'left.score': null,
    'right.score': null,
    'pp.fcNow': null,
    'pp.ss': null,
    stars: null,
    'stars.text': null,
    'stars.colour': null,
    'beatmap.stars': null,
    'beatmap.stars.text': null,
    strains: null,
    'strains.position': null,
    'strains.readingPeak': null,
    'leaderboard.rows': null,
    'leaderboard.order': null,
    'leaderboard.liveRank': null,
  },
);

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
    board(8, 3, many('W', 15), 2_147_483_647),
    { surfaces: ['hud'] },
  ),
];

/** A play with every note hit at 100.00 %: what an Auto play, or a perfect one, shows. */
function perfect(name: string, about: string, grade: 'X' | 'XH', modList: AppliedMod[]) {
  return variant(
    name,
    about,
    scene({
      play: {
        grade,
        accuracy: 1,
        mods: modList,
        counts: { count300: 1_200, count100: 0, count50: 0, countMiss: 0 },
      },
    }),
    {
      accuracy: 1,
      'accuracy.text': '100.00',
      grade: 'SS',
      'grade.colour': colourOfNumber(gradeColour(grade)),
      'count.great': 1_200,
      'count.ok': 0,
      'count.meh': 0,
      'count.miss': 0,
    },
  );
}

const PERFECT = perfect('perfect', 'accuracy 100.00 % and grade SS, in gold', 'X', []);

const PERFECT_SILVER = perfect(
  'perfect-silver',
  'accuracy 100.00 % and grade SS in silver (the grade of a play with Hidden)',
  'XH',
  mods('HD'),
);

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
    'left.pp': 0,
    'right.pp': 3,
    'left.score': 0,
    'right.score': 300,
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
  HEAVY_MODS,
  LONG_CAPTION,
  { ...EVERY_MOD_VARIANT, elements: ['mods'] },
  { ...EVERY_MOD_ICONS, elements: ['mods'] },
  OFFLINE_SIX_MODS,
  OLD_REPLAY,
  EMPTY,
  ...BOARD_VARIANTS,
  PERFECT,
  PERFECT_SILVER,
  FAILED,
];

/** The variants drawn on a surface. */
export function extremeFor(surface: ExtremeSurface): readonly ExtremeVariant[] {
  return EXTREME_VARIANTS.filter((entry) => entry.surfaces.includes(surface));
}
