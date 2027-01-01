/**
 * What a style pack may read: the values and events each kind of element opens to it, the
 * theme's names (the functions of the expression language are in `catalogue-functions.ts`).
 * This is the public contract of the format: a name here is never renamed, and a new one raises
 * the format version.
 *
 * Values are of two kinds. A **general** value (a single number, text or state: `hp`, `combo`,
 * `beat.phase`) can be read by any element, so that a health bar can flash when the combo
 * breaks and a combo counter can follow the health. A **specific** one (a list or an element's
 * own layout data: `hitError.marks`, `strains`) is only open to its own kind of element. What
 * the application must prepare for a pack (`hits`, `performance`, `online`, `keys`) is derived
 * from the names the pack actually reads, so a general value costs nothing when unused.
 */

import { SCENE_KINDS } from '../scene-kinds.ts';
import { THUMBNAIL_TYPE } from '../styles/element-types.ts';
import type { StyleNeed } from '../styles/registry.ts';
import type { StyledType } from '../styles/element-types.ts';
import { FOLLOW_VALUES } from './follow-names.ts';
import { FORMAT_VERSION_3, FORMAT_VERSION_4, FORMAT_VERSION_5, FORMAT_VERSION_6 } from './types.ts';

/** The types an expression can have. `null` (no data) is a value of every type. */
export type ExprType =
  | 'number'
  | 'boolean'
  | 'text'
  | 'colour'
  | 'gradient'
  | 'image'
  | 'list'
  | 'font'
  | 'easing'
  | 'null';

/**
 * A lookup table that has only its own keys: names written in a pack (`constructor`,
 * `__proto__`, `toString`) must find nothing in it, never an inherited member of an object.
 */
export function dict<T>(entries: Readonly<Record<string, T>>): Readonly<Record<string, T>> {
  const table: Record<string, T> = Object.create(null) as Record<string, T>;
  for (const key of Object.keys(entries)) table[key] = entries[key]!;
  return Object.freeze(table);
}

export interface ValueInfo {
  type: ExprType;
  /** `general`, or the only element type that may read it. */
  scope: 'general' | StyledType;
  /** What the application prepares when a pack reads it (one need, or several). */
  need?: StyleNeed | readonly StyleNeed[];
  /** What the value is, in one line (printed in the generated reference). */
  description: string;
  /** The unit of a number that has one (`ms`, `px`, `pp`); left out for a count or a fraction. */
  unit?: string;
  /** The format version that added it; left out for what the first version had. */
  since?: number;
}

/** The part of a value's definition that is not its type: its note, unit and needs. */
interface ValueOptions {
  need?: StyleNeed | readonly StyleNeed[];
  unit?: string;
}

function general(type: ExprType, description: string, options: ValueOptions = {}): ValueInfo {
  return { type, scope: 'general', description, ...options };
}

function only(
  scope: StyledType,
  type: ExprType,
  description: string,
  options: ValueOptions = {},
): ValueInfo {
  return { type, scope, description, ...options };
}

function sinceKey(what: string): ValueInfo {
  return {
    ...general(
      'number',
      `${what} (as \`since()\` measures it, of one key); no value before the first time, nor without key data.`,
      { need: 'keys', unit: 'ms' },
    ),
    since: FORMAT_VERSION_6,
  };
}

function sidePp(side: string, inVertical: string): ValueInfo {
  const description = `The pp so far of the play on the ${side} (${inVertical} in a vertical video). A value without a side is the first play’s, whichever side that is on.`;
  return {
    ...only('comparison', 'number', description, { need: 'performance', unit: 'pp' }),
    since: FORMAT_VERSION_6,
  };
}

function sideScore(side: string, inVertical: string): ValueInfo {
  const description = `The score so far of the play on the ${side} (${inVertical} in a vertical video) out of a million, as osu!lazer scores: a lazer replay’s judgements, and a stable replay’s counted by lazer’s formula, which is not the score osu!stable showed. Both get today’s mod multipliers, as on the website, so a lazer replay of an older release may have shown another total. Mods can take it above a million.`;
  return {
    ...only('comparison', 'number', description, { need: 'hits' }),
    since: FORMAT_VERSION_6,
  };
}

function sideFailedTime(side: string, inVertical: string): ValueInfo {
  const description = `\`failed.time\` of the play on the ${side} (${inVertical} in a vertical video).`;
  return { ...only('comparison', 'number', description, { unit: 'ms' }), since: FORMAT_VERSION_6 };
}

/** Every value a pack can read in play, by name. */
export const VALUES: Readonly<Record<string, ValueInfo>> = dict<ValueInfo>({
  time: general(
    'number',
    'Time of the play in real time (the beatmap time divided by the clock rate).',
    {
      unit: 'ms',
    },
  ),
  beatmapTime: general('number', 'Time in the beatmap (real time times the clock rate).', {
    unit: 'ms',
  }),
  rate: general('number', 'Clock rate of the play: 1.5 with DT, 0.75 with HT, 1 otherwise.'),
  'rate.normal': {
    ...general(
      'number',
      'The clock rate the play’s speed mod has when it is not set to a rate of its own: 1.5 with DT or NC, 0.75 with HT or DC, 1 without one. `rate` is different from it exactly when the speed is a custom one (`rate` 1.3 with DT).',
    ),
    since: FORMAT_VERSION_3,
  },
  client: general('text', 'The game the play is judged by: `stable` or `lazer`.'),
  failed: general('boolean', 'True once the play has failed.'),
  'failed.time': {
    ...general(
      'number',
      'The time in the beatmap at which the play failed and stopped, from then on: compare it with `beatmapTime`. No value before, for a play that did not stop, and for one that goes on after failing.',
      { unit: 'ms' },
    ),
    since: FORMAT_VERSION_6,
  },
  inBreak: general('boolean', 'True inside a break of the beatmap.'),
  'beat.index': general(
    'number',
    'Whole beats since the red line in effect (counts again from 0 at a tempo change); no value before the first red line.',
  ),
  'beat.phase': general(
    'number',
    'Where the time is inside the beat, from 0 up to (not including) 1; no value before the first red line.',
  ),
  'beat.length': general(
    'number',
    'Length of one beat as heard: the red line’s divided by the clock rate. Before the first red line, the first one’s.',
    { unit: 'ms' },
  ),
  'beat.inMeasure': general(
    'number',
    'Beat of the measure, from 0 (the red line’s meter); no value before the first red line.',
  ),
  'beat.bpm': general(
    'number',
    'Tempo as heard: the tempo of the red line in effect times the clock rate (a line of 120 at rate 1.5 is 180), from the same line as `beat.length`. `beatmap.bpm` is the value of the BPM widget instead; without timing points it has no value, and this gives the default of 60.',
    { unit: 'BPM' },
  ),
  kiai: general('boolean', 'True while the timing point in effect has kiai time on.'),
  'player.name': general('text', 'Name of the player of the replay (Auto’s name for Auto).'),
  'player.avatar': general('image', 'The player’s avatar; no value without the osu! API.', {
    need: 'online',
  }),
  'player.country': general('text', 'The player’s country code (`JP`), from the osu! API.', {
    need: 'online',
  }),
  'player.flag': {
    ...general(
      'image',
      'The flag of the player’s country at its own shape; no value without the osu! API, or when the application has no flag for the code.',
      { need: 'online' },
    ),
    since: FORMAT_VERSION_6,
  },
  'player.flag.ratio': {
    ...general(
      'number',
      'Width over height of the flag: 4:3 for most, 1 for Switzerland, narrower for Nepal; 1 when there is no flag.',
      { need: 'online' },
    ),
    since: FORMAT_VERSION_6,
  },
  hp: general('number', 'Health, from 0 (empty) to 1 (full).'),
  combo: general('number', 'Current combo.', { need: 'hits' }),
  'combo.max': general('number', 'Highest combo of the play so far.', { need: 'hits' }),
  'beatmap.maxCombo': general('number', 'Combo of a full combo on this beatmap.'),
  score: general('number', 'Score so far.'),
  accuracy: general('number', 'Accuracy so far, from 0 to 1.'),
  'accuracy.text': general(
    'text',
    'Accuracy written as the client writes it, without the percent sign (`98.76`; write `{accuracy.text}%` to show one): stable rounds to the nearest hundredth, lazer down.',
  ),
  // The letter the play shows (`SS`, `S`, `A`…, `F`): silver and gold SS and S are one letter;
  // `grade.colour` tells them apart.
  grade: general(
    'text',
    'Grade so far as a letter (`SS`, `S`, `A`, `B`, `C`, `D`, `F`); silver and gold are one letter.',
  ),
  'grade.colour': general(
    'colour',
    'The colour the grade is drawn in (tells silver and gold apart).',
  ),
  'hitError.unstableRate': general(
    'number',
    'Unstable rate of the hits so far; no value before the first hit.',
    {
      need: 'hits',
    },
  ),
  'hitWindow.great': general('number', 'Half-width of the window of a 300 under the play’s mods.', {
    unit: 'ms',
  }),
  'hitWindow.ok': general('number', 'Half-width of the window of a 100 under the play’s mods.', {
    unit: 'ms',
  }),
  'hitWindow.meh': general('number', 'Half-width of the window of a 50 under the play’s mods.', {
    unit: 'ms',
  }),
  'count.great': general('number', 'Number of 300s so far.', { need: 'hits' }),
  'count.ok': general('number', 'Number of 100s so far.', { need: 'hits' }),
  'count.meh': general('number', 'Number of 50s so far.', { need: 'hits' }),
  'count.miss': general('number', 'Number of misses so far.', { need: 'hits' }),
  'count.sliderBreak': general('number', 'Number of slider breaks so far.', { need: 'hits' }),
  pp: general('number', 'The pp of the play so far.', { need: 'performance', unit: 'pp' }),
  'pp.fc': general(
    'number',
    'The pp of the play if it were a full combo with its accuracy, as one figure for the whole play: the end-of-play figure, which does not change while the play goes on (`pp.fcNow` is the live one).',
    { need: 'performance', unit: 'pp' },
  ),
  'pp.fcNow': general(
    'number',
    'The pp the play would get if it were a full combo from here on, with the 100s and 50s so far: a miss counts as a 300, so only a 100 or a 50 lowers it; the SS pp before the first hit.',
    { need: 'performance', unit: 'pp' },
  ),
  'pp.ss': general('number', 'The pp of a perfect play of the beatmap with the same mods.', {
    need: 'performance',
    unit: 'pp',
  }),
  stars: general('number', 'Star rating of the beatmap under the play’s mods, so far.', {
    need: 'performance',
  }),
  // The rating as written, rounded down to two decimals; `stars.colour` is the colour of this number.
  'stars.text': general(
    'text',
    'The star rating as written, rounded down to two decimals, with no star (`5.99` for 5.996).',
    {
      need: 'performance',
    },
  ),
  'stars.colour': general(
    'colour',
    'The colour of the star rating, from the number `stars.text` shows.',
    {
      need: 'performance',
    },
  ),
  'k1.pressed': general('boolean', 'True while the first key is down.', { need: 'keys' }),
  'k2.pressed': general('boolean', 'True while the second key is down.', { need: 'keys' }),
  'k1.count': general('number', 'Presses of the first key so far.', { need: 'keys' }),
  'k2.count': general('number', 'Presses of the second key so far.', { need: 'keys' }),
  'k1.bpm': general(
    'number',
    'How fast the first key is pressed, in half-beat BPM: the presses per minute (60000 divided by the mean of the last 4 intervals between its presses, in real ms, so a speed mod shows the speed heard), halved. It is 0 with fewer than 2 presses in a run (presses more than 1,000 ms apart start a new run) and once the key has been idle for more than 1,000 ms; before that it falls continuously, the time since the last press counting as the interval once it is longer than the usual one. Two keys alternating 1/4 notes at 200 BPM show 200 each, as does one key tapping 1/2 notes at 200 BPM.',
    { unit: 'BPM', need: 'keys' },
  ),
  'k2.bpm': general('number', 'How fast the second key is pressed (see `k1.bpm`).', {
    unit: 'BPM',
    need: 'keys',
  }),
  'k1.sinceDown': sinceKey('Real ms since the first key last went down, counted or not'),
  'k2.sinceDown': sinceKey('Real ms since the second key last went down, counted or not'),
  'k1.sinceUp': sinceKey('Real ms since the first key last came up'),
  'k2.sinceUp': sinceKey('Real ms since the second key last came up'),
  'k1.label': general('text', 'Label of the first key (`K1`).', { need: 'keys' }),
  'k2.label': general('text', 'Label of the second key (`K2`).', { need: 'keys' }),
  progress: general(
    'number',
    'Song progress from the first object to the end of the last, 0 to 1.',
  ),
  'progress.elapsed': general('number', 'Time since the first object, in real time.', {
    unit: 'ms',
  }),
  'progress.total': general(
    'number',
    'Time from the first object to the end of the last, in real time.',
    {
      unit: 'ms',
    },
  ),
  'progress.intro': general('boolean', 'True before the first object.'),
  'leaderboard.liveRank': general(
    'number',
    'Rank of the play on the leaderboard right now, among the first 50 or 100 scores the osu! API gave; no value where it is not known (below all of them, when the API had more).',
    {
      need: ['online', 'performance', 'board'],
    },
  ),
  // How the clip's own board ranks the play, `pp` or `score`; no value without a leaderboard.
  'leaderboard.order': general(
    'text',
    'How the leaderboard ranks: `pp` or `score` (by score when the scores or the play have no pp, whatever was asked); no value without a leaderboard.',
    {
      need: ['online', 'performance', 'board'],
    },
  ),
  // What the mods filter names: the combinations joined by ", " (NM written out), empty for the
  // global leaderboard; no value without a leaderboard.
  'leaderboard.filter': general(
    'text',
    'The mods the leaderboard lists, as combinations joined by `, ` (`NM` for none); empty for all scores; no value without a leaderboard.',
    {
      need: ['online', 'performance', 'board'],
    },
  ),
  'player.globalRank': general('number', 'Global rank of the player, from the osu! API.', {
    need: 'online',
  }),
  'player.countryRank': general('number', 'Country rank of the player, from the osu! API.', {
    need: 'online',
  }),
  'player.pp': general('number', 'Total pp of the player, from the osu! API.', {
    need: 'online',
    unit: 'pp',
  }),
  'player.accuracy': general('number', 'Ranked accuracy of the player, from the osu! API.', {
    need: 'online',
  }),
  'player.playCount': general('number', 'Play count of the player, from the osu! API.', {
    need: 'online',
  }),
  'player.level': general('number', 'Level of the player, from the osu! API.', { need: 'online' }),
  'beatmap.title': general('text', 'Title of the beatmap.'),
  'beatmap.artist': general('text', 'Artist of the beatmap.'),
  'beatmap.version': general('text', 'Difficulty name of the beatmap.'),
  'beatmap.creator': general('text', 'Mapper of the beatmap.'),
  'beatmap.stars': {
    ...general(
      'number',
      'Star rating of the whole beatmap under the play’s mods, the same all through the play (`stars` follows the play).',
      { need: 'performance' },
    ),
    since: FORMAT_VERSION_5,
  },
  'beatmap.stars.text': {
    ...general(
      'text',
      '`beatmap.stars` as written, rounded down to two decimals, with no star (`5.99` for 5.996).',
      { need: 'performance' },
    ),
    since: FORMAT_VERSION_5,
  },
  'beatmap.bpm': general(
    'number',
    'Tempo as heard, as the BPM widget shows it (it ignores a line with a beat length of 0 or less); no value without timing points. In a scene the name is the scene field of the same name (see Scenes).',
    { unit: 'BPM' },
  ),
  'beatmap.length': general(
    'number',
    'Length from the first object to the end of the last, in real time.',
    {
      unit: 'ms',
    },
  ),
  'beatmap.cs': general('number', 'Circle size under the play’s mods.'),
  'beatmap.ar': general(
    'number',
    'Approach rate under the play’s mods, as the clock rate makes it feel.',
  ),
  'beatmap.od': general(
    'number',
    'Overall difficulty under the play’s mods, as the clock rate makes it feel.',
  ),
  'beatmap.hp': general('number', 'HP drain under the play’s mods.'),
  'beatmap.background': general('image', 'The beatmap’s background picture; no value without one.'),
  'play.mods': general(
    'text',
    'The mods as acronyms in the order players write them (`HDDTHR`); `NM` for a play without mods; empty when the clip hides every mod of the play.',
  ),
  'play.modList': general(
    'list',
    'The mods of the play, one item each, in the order players write them; empty for a play without mods and when the clip hides every mod of the play.',
  ),
  'play.hasModIcons': {
    ...general(
      'boolean',
      'True when the skin the clip chose has an icon for at least one of `play.modList` (not merely when a skin is chosen).',
    ),
    since: FORMAT_VERSION_3,
  },
  'countdown.active': general('boolean', 'True while an intro or break countdown shows.'),
  'countdown.seconds': general('number', 'Whole seconds left of the countdown, at least 1.', {
    unit: 's',
  }),
  'countdown.progress': general(
    'number',
    'Fraction of the countdown that is left, from 1 down to 0.',
  ),
  'countdown.opacity': general('number', 'Opacity the countdown is drawn with, 0 to 1.'),
  'skip.visible': general('boolean', 'True while the skip button shows.'),
  'cursor.x': {
    ...general(
      'number',
      'Where the cursor is across the playfield: -1 at its left edge, 0 in the middle, 1 at its right, held at the edge outside it. It is where the replay’s cursor is at that moment, between its records, also in a failure effect; no value without a cursor (an element that shows the result of the play, a play with no cursor).',
    ),
    since: FORMAT_VERSION_6,
  },
  'cursor.y': {
    ...general(
      'number',
      'Where the cursor is down the playfield: -1 at its top edge, 0 in the middle, 1 at its bottom, held at the edge outside it; no value without a cursor (see `cursor.x`).',
    ),
    since: FORMAT_VERSION_6,
  },
  // Specific: lists and an element's own smoothed or laid-out data.
  'hitError.average': only('hitError', 'number', 'Mean hit error, smoothed.', {
    need: 'hits',
    unit: 'ms',
  }),
  'hitError.marks': only('hitError', 'list', 'The recent hits as marks, oldest first.', {
    need: 'hits',
  }),
  'hitError.bins': {
    ...only(
      'hitError',
      'list',
      'The distribution of every hit so far over the 50 window: 21 bins, early to late.',
      { need: 'hits' },
    ),
    since: FORMAT_VERSION_4,
  },
  'keys.presses': only('keys', 'list', 'The key presses of the last 10 seconds, oldest first.', {
    need: 'keys',
  }),
  'keys.used': {
    ...only(
      'keys',
      'list',
      'The keys the play uses, one to four: the left and the right key, then the mouse buttons of a play on the keyboard. A key is in it when the game counts a press of it anywhere in the play; when it counts none, the left and the right key are.',
      { need: 'keys' },
    ),
    since: FORMAT_VERSION_5,
  },
  'keys.usedPresses': {
    ...only(
      'keys',
      'list',
      'The presses of the last 10 seconds of every key in `keys.used`, oldest first.',
      { need: 'keys' },
    ),
    since: FORMAT_VERSION_5,
  },
  strains: only('strainGraph', 'list', 'The strain graph, one item per section.', {
    need: 'performance',
  }),
  'strains.position': only(
    'strainGraph',
    'number',
    'Where the time is on the strain graph, 0 to 1 of its width.',
    {
      need: 'performance',
    },
  ),
  'strains.readingPeak': only(
    'strainGraph',
    'number',
    'The highest reading strain on the strain graph, 0 to 1 of its height.',
    {
      need: 'performance',
    },
  ),
  'leaderboard.rows': only('leaderboard', 'list', 'The rows of the live leaderboard, best first.', {
    need: ['online', 'performance'],
  }),
  'leaderboard.rowMods': {
    ...only(
      'leaderboard',
      'list',
      'The mods of all the rows of `leaderboard.rows`, one after the other (`modStart` and `modEnd` of a row say which are its).',
      { need: ['online', 'performance'] },
    ),
    since: FORMAT_VERSION_3,
  },
  'left.pp': sidePp('left', 'above'),
  'right.pp': sidePp('right', 'below'),
  'left.score': sideScore('left', 'above'),
  'right.score': sideScore('right', 'below'),
  'left.failed.time': sideFailedTime('left', 'above'),
  'right.failed.time': sideFailedTime('right', 'below'),
  ...FOLLOW_VALUES,
});

/**
 * The number values `transition()` can smooth: those that change in steps (a hit, a press), whose
 * history the application records. A value that changes continuously (`progress`, `hitError.average`,
 * which is already smoothed) has no steps to glide between.
 */
export const TRANSITION_VALUES: ReadonlySet<string> = new Set([
  'hp',
  'combo',
  'combo.max',
  'score',
  'pp',
  'pp.fcNow',
  'left.pp',
  'right.pp',
  'left.score',
  'right.score',
  'accuracy',
  'count.great',
  'count.ok',
  'count.meh',
  'count.miss',
  'count.sliderBreak',
  'k1.count',
  'k2.count',
]);

/** A name a pack reads that is not a value of the play: what it is, and its unit. */
export interface NameInfo {
  type: ExprType;
  description: string;
  unit?: string;
  /** The format version that added it; left out for what the first version had. */
  since?: number;
}

export function field(
  type: ExprType,
  description: string,
  unit?: string,
  since?: number,
): NameInfo {
  return {
    type,
    description,
    ...(unit === undefined ? {} : { unit }),
    ...(since === undefined ? {} : { since }),
  };
}

export function fields(info: Record<string, NameInfo>): Readonly<Record<string, NameInfo>> {
  return dict(info);
}

export function typesOf(
  info: Readonly<Record<string, NameInfo>>,
): Readonly<Record<string, ExprType>> {
  return dict(Object.fromEntries(Object.entries(info).map(([name, one]) => [name, one.type])));
}

/** What the `before` and `after` points of a polygon may read: its first and last point. */
export const ENDS_INFO: Readonly<Record<string, NameInfo>> = dict<NameInfo>({
  'first.x': {
    type: 'number',
    description: 'Horizontal place of the polygon’s first point.',
    unit: 'px',
  },
  'first.y': {
    type: 'number',
    description: 'Vertical place of the polygon’s first point.',
    unit: 'px',
  },
  'last.x': {
    type: 'number',
    description: 'Horizontal place of the polygon’s last point.',
    unit: 'px',
  },
  'last.y': {
    type: 'number',
    description: 'Vertical place of the polygon’s last point.',
    unit: 'px',
  },
});

export const ENDS: readonly string[] = Object.keys(ENDS_INFO);

/**
 * The names an element reads from its own place rather than from the play: its box (open to
 * every element) and the place of an item inside a `repeat` (open in the item only).
 */
export const OWN_VALUES: Readonly<Record<string, NameInfo & { where: string }>> = dict({
  'box.width': {
    type: 'number',
    description:
      'Width of the pack’s natural box (the element’s actual box when the pack fills it).',
    unit: 'reference px',
    where: 'every element',
  },
  'box.height': {
    type: 'number',
    description:
      'Height of the pack’s natural box (the element’s actual box when the pack fills it).',
    unit: 'reference px',
    where: 'every element',
  },
  index: {
    type: 'number',
    description: 'Place of the item in the `repeat`, from 0.',
    where: 'inside a `repeat`',
  },
  count: {
    type: 'number',
    description: 'Number of items the `repeat` draws.',
    where: 'inside a `repeat`',
  },
  slot: {
    type: 'number',
    description: 'Place the moving item stands at, from 0 (a `repeat` that moves its items).',
    where: 'the item of a `repeat` that moves',
  },
});

/** What each event carries, by field; every event is open to every element in play. */
interface EventInfo {
  description: string;
  fields: Readonly<Record<string, ExprType>>;
  /** The notes of the fields. */
  fieldInfo: Readonly<Record<string, NameInfo>>;
  need?: StyleNeed;
  scenes?: true;
}

interface EventSpec {
  description: string;
  fields?: Record<string, NameInfo>;
  need?: StyleNeed;
  scenes?: true;
}

const EVENT_LIST: Readonly<Record<string, EventSpec>> = {
  hit: {
    description: 'A hit was judged.',
    fields: {
      result: field('number', 'What the hit was: 300, 100 or 50.'),
      offset: field('number', 'How early (negative) or late (positive) the hit was.', 'ms'),
    },
    need: 'hits',
  },
  miss: { description: 'A miss was judged.', need: 'hits' },
  sliderBreak: { description: 'A slider was broken.', need: 'hits' },
  'combo.increase': {
    description: 'The combo grew by one.',
    fields: { value: field('number', 'The combo now.') },
    need: 'hits',
  },
  'combo.break': {
    description: 'The combo was broken.',
    fields: { lost: field('number', 'The combo that was lost.') },
    need: 'hits',
  },
  fail: { description: 'The play failed.' },
  'break.start': { description: 'A break began.' },
  'break.end': { description: 'A break ended.' },
  'key.down': {
    description: 'A key went down.',
    fields: { key: field('number', 'Which key: 1 or 2.') },
    need: 'keys',
  },
  'key.up': {
    description: 'A key came up.',
    fields: { key: field('number', 'Which key: 1 or 2.') },
    need: 'keys',
  },
  'scene.enter': { description: 'The scene starts.', scenes: true },
  'scene.exit': {
    description:
      'The card starts to fade out, 400 ms before the end of the scene unless the pack’s `scene` says another `out`. The animations it starts and `since(scene.exit)` run in real ms, as the fade does, also in a scene whose own time runs faster.',
    scenes: true,
  },
};

export const EVENTS: Readonly<Record<string, EventInfo>> = dict(
  Object.fromEntries(
    Object.entries(EVENT_LIST).map(([name, spec]) => {
      const info = fields(spec.fields ?? {});
      const event: EventInfo = {
        description: spec.description,
        fields: typesOf(info),
        fieldInfo: info,
        ...(spec.need === undefined ? {} : { need: spec.need }),
        ...(spec.scenes === undefined ? {} : { scenes: spec.scenes }),
      };
      return [name, event];
    }),
  ),
);

/** The theme entries an expression can name. */
export const THEME_INFO: Readonly<Record<string, NameInfo>> = dict<NameInfo>({
  'theme.accent': field('colour', 'The accent colour.'),
  'theme.text': field('colour', 'The colour of text.'),
  'theme.muted': field('colour', 'The colour of less important text.'),
  // Tones between and below the text and muted colours (the classic theme keeps the two its
  // cards were designed with; any other mixes them from its text and muted colours).
  'theme.soft': field(
    'colour',
    'A tone between the text colour and the muted one, for secondary values.',
  ),
  'theme.faint': field('colour', 'A tone fainter than the muted colour, for axis ticks and dates.'),
  'theme.surface': field('colour', 'The colour of plates, with the theme’s opacity.'),
  // The surface as a solid colour (without the theme's opacity) and that opacity as a number
  // from 0 to 1: a plate takes `theme.surface`, a shade mixed from the surface or a swatch
  // standing on the plate takes `theme.surfaceSolid`, and a colour that is to look like the
  // plate is `alpha(colour, theme.surfaceAlpha)`.
  'theme.surfaceSolid': field(
    'colour',
    'The colour of plates without the opacity: for a shade mixed from the surface, or a swatch standing on a plate.',
  ),
  'theme.surfaceAlpha': field(
    'number',
    'The opacity of plates, 0 to 1: `alpha(colour, theme.surfaceAlpha)` looks like a plate.',
  ),
  'theme.border': field('colour', 'The colour of borders.'),
  'theme.judgement.great': field('colour', 'The colour of a 300.'),
  'theme.judgement.ok': field('colour', 'The colour of a 100.'),
  'theme.judgement.meh': field('colour', 'The colour of a 50.'),
  'theme.judgement.miss': field('colour', 'The colour of a miss.'),
  // For a style that changes a colour of the theme where it cannot be read: a picked one stays.
  'theme.edited.text': field(
    'boolean',
    'True when the colour of text was picked for the clip, false when it is the one of the theme it started from.',
    undefined,
    FORMAT_VERSION_5,
  ),
  'theme.edited.muted': field(
    'boolean',
    'True when `theme.muted` was picked for the clip (see `theme.edited.text`).',
    undefined,
    FORMAT_VERSION_5,
  ),
  'theme.edited.judgement.miss': field(
    'boolean',
    'True when `theme.judgement.miss` was picked for the clip (see `theme.edited.text`).',
    undefined,
    FORMAT_VERSION_5,
  ),
  // How the theme draws plates and labels: the plate (`solid`, `outline` or `none`), the strength
  // of the shadow under free text (0–1), the extra space between the letters of labels (in ems)
  // and whether labels are in capitals.
  'theme.plate': field('text', 'How the theme draws plates: `solid`, `outline` or `none`.'),
  'theme.shadow': field(
    'number',
    'Strength, 0 to 1, for a shadow a style draws itself, as the built-in plain styles do. No row of the Theme section sets it, and a shadow set in `Text shadow` replaces what a style draws from it.',
  ),
  'theme.letterSpacing': field('number', 'Extra space between the letters of labels.', 'em'),
  'theme.uppercase': field('boolean', 'True when labels are in capitals.'),
  // How the theme draws the cards of the scenes: the plate (`solid`, `outline` or `none`) and the
  // largest corner radius of a card.
  'theme.card.plate': field(
    'text',
    'How the theme draws the plates of cards: `solid`, `outline` or `none`.',
  ),
  'theme.card.radius': field(
    'number',
    'The largest corner radius of a card or a tile.',
    'reference px',
  ),
  'theme.display': field('font', 'The font of titles.'),
  'theme.body': field('font', 'The font of running text.'),
  'theme.numbers': field('font', 'The font of numbers.'),
  'theme.displayFont': field(
    'text',
    'The name of the theme’s title font: `inter`, `outfit`, `saira-semi-condensed`, `nunito`, `newsreader` or `jetbrains-mono`. For a style that sets text by what a font needs, with `match()`.',
    undefined,
    FORMAT_VERSION_3,
  ),
  'theme.bodyFont': field(
    'text',
    'The name of the theme’s running-text font (see `theme.displayFont`).',
    undefined,
    FORMAT_VERSION_3,
  ),
  'theme.numbersFont': field(
    'text',
    'The name of the theme’s number font (see `theme.displayFont`).',
    undefined,
    FORMAT_VERSION_3,
  ),
});

export function isSceneType(type: StyledType): boolean {
  return (SCENE_KINDS as readonly string[]).includes(type);
}

export function isThumbnailType(type: StyledType): boolean {
  return type === THUMBNAIL_TYPE;
}
