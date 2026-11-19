/**
 * What a style pack may read: the values and events each kind of element opens to it, the
 * theme's names and the functions of the expression language. This is the public contract of
 * the format: a name here is never renamed, and a new one raises the format version.
 *
 * Values are of two kinds. A **general** value (a single number, text or state: `hp`, `combo`,
 * `beat.phase`) can be read by any element, so that a health bar can flash when the combo
 * breaks and a combo counter can follow the health. A **specific** one (a list or an element's
 * own layout data: `hitError.marks`, `strains`) is only open to its own kind of element. What
 * the application must prepare for a pack (`hits`, `performance`, `online`, `keys`) is derived
 * from the names the pack actually reads, so a general value costs nothing when unused.
 */

import { SCENE_KINDS } from '../scene-kinds.ts';
import type { StyleNeed } from '../styles/registry.ts';
import type { StyledType } from '../styles/element-types.ts';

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
  client: general('text', 'The game the play is judged by: `stable` or `lazer`.'),
  failed: general('boolean', 'True once the play has failed.'),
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
  hp: general('number', 'Health, from 0 (empty) to 1 (full).'),
  combo: general('number', 'Current combo.', { need: 'hits' }),
  'combo.max': general('number', 'Highest combo of the play so far.', { need: 'hits' }),
  'beatmap.maxCombo': general('number', 'Combo of a full combo on this beatmap.'),
  score: general('number', 'Score so far.'),
  accuracy: general('number', 'Accuracy so far, from 0 to 1.'),
  'accuracy.text': general(
    'text',
    'Accuracy written as the client writes it (`98.76%`): stable rounds to the nearest hundredth, lazer down.',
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
  'pp.fc': general('number', 'The pp of the play if it were a full combo with its accuracy.', {
    need: 'performance',
    unit: 'pp',
  }),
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
    'The star rating as written, rounded down to two decimals (`5.99`).',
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
  'leaderboard.liveRank': general('number', 'Rank of the play on the leaderboard right now.', {
    need: ['online', 'performance'],
  }),
  // How the leaderboards rank the play, `pp` or `score` (every leaderboard follows the first
  // one's setting); no value without a leaderboard.
  'leaderboard.order': general(
    'text',
    'How the leaderboard ranks: `pp` or `score`; no value without a leaderboard.',
    {
      need: ['online', 'performance'],
    },
  ),
  // What the mods filter names: the combinations joined by ", " (NM written out), empty for the
  // global leaderboard; no value without a leaderboard.
  'leaderboard.filter': general(
    'text',
    'The mods the leaderboard lists, as combinations joined by `, ` (`NM` for none); empty for all scores; no value without a leaderboard.',
    {
      need: ['online', 'performance'],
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
  'play.mods': general('text', 'The mods as acronyms (`HDDT`); `NM` for none.'),
  'play.modList': general('list', 'The mods of the play, one item each.'),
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
  // Specific: lists and an element's own smoothed or laid-out data.
  'hitError.average': only('hitError', 'number', 'Mean hit error, smoothed.', {
    need: 'hits',
    unit: 'ms',
  }),
  'hitError.marks': only('hitError', 'list', 'The recent hits as marks, oldest first.', {
    need: 'hits',
  }),
  'keys.presses': only('keys', 'list', 'The key presses of the last 10 seconds, oldest first.', {
    need: 'keys',
  }),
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
  'leaderboard.rows': only('leaderboard', 'list', 'The rows of the live leaderboard, best first.', {
    need: ['online', 'performance'],
  }),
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
}

function field(type: ExprType, description: string, unit?: string): NameInfo {
  return unit === undefined ? { type, description } : { type, description, unit };
}

function fields(info: Record<string, NameInfo>): Readonly<Record<string, NameInfo>> {
  return dict(info);
}

function typesOf(info: Readonly<Record<string, NameInfo>>): Readonly<Record<string, ExprType>> {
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

/**
 * The fields of the items of each list value, by `item.<field>`. A list holds a bounded number of
 * items (`STYLE_PACK_LIMITS`); `keys.presses` keeps the newest, and a `repeat` draws at most
 * `repeatItems` of a list (see `take`, `slice` and `bins` to choose which).
 */
export const LIST_FIELD_INFO: Readonly<Record<string, Readonly<Record<string, NameInfo>>>> = dict({
  'hitError.marks': fields({
    offset: field('number', 'How early (negative) or late (positive) the hit was.', 'ms'),
    result: field('number', 'What the hit was: 300, 100 or 50.'),
    fade: field('number', 'How far the mark has faded, from 0 (new) to just under 1.'),
  }),
  'keys.presses': fields({
    key: field('number', 'Which key: 1 or 2.'),
    start: field('number', 'When the key went down, in real time of the play.', 'ms'),
    end: field(
      'number',
      'When the key came up (the frame’s time while still held), in real time.',
      'ms',
    ),
    beatmapStart: field('number', 'When the key went down, in beatmap time.', 'ms'),
    beatmapEnd: field(
      'number',
      'When the key came up (the frame’s time while still held), in beatmap time.',
      'ms',
    ),
  }),
  strains: fields({
    x: field('number', 'Middle of the section, 0 to 1 of the graph’s width.'),
    aim: field(
      'number',
      'Aim strain of the section, smoothed, 0 to 1 (1 is the highest of aim and speed).',
    ),
    speed: field(
      'number',
      'Speed strain of the section, smoothed, 0 to 1 (1 is the highest of aim and speed).',
    ),
    total: field(
      'number',
      'All strains of the section added and smoothed, 0 to 1 of its own highest.',
    ),
  }),
  'leaderboard.rows': fields({
    rank: field('number', 'Place of the row, from 1.'),
    name: field('text', 'Player’s name.'),
    avatar: field('image', 'Player’s avatar; no value without one.'),
    pp: field('number', 'pp of the score; no value for the live row of Auto.', 'pp'),
    score: field('number', 'Score, in the units of the leaderboard’s `order`.'),
    accuracy: field('number', 'Accuracy, 0 to 1.'),
    'combo.max': field('number', 'Highest combo of the score.'),
    'count.miss': field('number', 'Misses of the score.'),
    mods: field('text', 'Mods as acronyms written together (`HDDT`), without Classic.'),
    grade: field('text', 'Grade letter of the score (`F` once the live play failed).'),
    'grade.colour': field('colour', 'The colour the grade is drawn in.'),
    'accuracy.text': field('text', 'Accuracy as the client writes it (`98.76%`).'),
    live: field('boolean', 'True for the row of the play being shown.'),
  }),
  // The mods of the play, without Classic on a stable play; at most `STYLE_PACK_LIMITS.mods`.
  'play.modList': fields({ acronym: field('text', 'The mod’s acronym (`HD`).') }),
});

/** The type of each field of each list value (`LIST_FIELD_INFO` without the notes). */
export const LIST_FIELDS: Readonly<Record<string, Readonly<Record<string, ExprType>>>> = dict(
  Object.fromEntries(Object.entries(LIST_FIELD_INFO).map(([list, info]) => [list, typesOf(info)])),
);

/**
 * The list values whose items a `repeat` may move (`key` and `move`), with the fields the `key`
 * of an item may read. The application records how such a list changes over the whole play, so
 * that the place of an item at any time is known without keeping anything between frames; the
 * fields listed are the ones every state of that record has right (who an item is and where it
 * stands), whatever else it holds.
 */
export const MOVE_LISTS: Readonly<Record<string, readonly string[]>> = dict<readonly string[]>({
  'leaderboard.rows': ['name', 'live', 'rank'],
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
  'scene.exit': { description: 'The scene ends.', scenes: true },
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
  // How the theme draws plates and labels: the plate (`solid`, `outline` or `none`), the strength
  // of the shadow under free text (0–1), the extra space between the letters of labels (in ems)
  // and whether labels are in capitals.
  'theme.plate': field('text', 'How the theme draws plates: `solid`, `outline` or `none`.'),
  'theme.shadow': field('number', 'Strength of the shadow under free text, 0 to 1.'),
  'theme.letterSpacing': field('number', 'Extra space between the letters of labels.', 'em'),
  'theme.uppercase': field('boolean', 'True when labels are in capitals.'),
  'theme.display': field('font', 'The font of titles.'),
  'theme.body': field('font', 'The font of running text.'),
  'theme.numbers': field('font', 'The font of numbers.'),
});

export const THEME_NAMES: Readonly<Record<string, ExprType>> = typesOf(THEME_INFO);

/** The values only scenes have (`SCENE_FIELDS` in their raw form), and the scene clock. */
export const SCENE_VALUE_INFO: Readonly<Record<string, NameInfo>> = dict<NameInfo>({
  'scene.time': field('number', 'Time since the scene started.', 'ms'),
  'scene.length': field('number', 'How long the scene lasts.', 'ms'),
});

export const SCENE_VALUES: Readonly<Record<string, ExprType>> = typesOf(SCENE_VALUE_INFO);

export function isSceneType(type: StyledType): boolean {
  return (SCENE_KINDS as readonly string[]).includes(type);
}

/** The easing names an animation or `transition()` may use besides `cubic-bezier` and `steps`. */
export const EASING_NAMES = [
  'linear',
  'ease',
  'ease-in',
  'ease-out',
  'ease-in-out',
  'in-quad',
  'out-quad',
  'out-cubic',
  'out-quint',
  'out-back',
  'out-elastic',
] as const;

/** How a function is called: its argument types, and the type it gives. */
export interface FunctionSignature {
  /** What the function does, in one line (printed in the generated reference). */
  description: string;
  args: readonly ExprType[];
  result: ExprType;
  /** Arguments from this index on may repeat the last type. */
  variadicFrom?: number;
  /** The fewest arguments (all of them when left out). */
  minArgs?: number;
}

export const FUNCTIONS: Readonly<Record<string, FunctionSignature>> = dict<FunctionSignature>({
  min: {
    description: 'The smallest of the numbers.',
    args: ['number', 'number'],
    result: 'number',
    variadicFrom: 1,
  },
  max: {
    description: 'The largest of the numbers.',
    args: ['number', 'number'],
    result: 'number',
    variadicFrom: 1,
  },
  clamp: {
    description: '`clamp(x, low, high)`: x held between low and high.',
    args: ['number', 'number', 'number'],
    result: 'number',
  },
  abs: { description: 'The number without its sign.', args: ['number'], result: 'number' },
  round: { description: 'The nearest whole number.', args: ['number'], result: 'number' },
  floor: { description: 'The whole number at or below.', args: ['number'], result: 'number' },
  ceil: { description: 'The whole number at or above.', args: ['number'], result: 'number' },
  mod: {
    description: '`mod(a, b)`: the remainder of a divided by b, with the sign of b.',
    args: ['number', 'number'],
    result: 'number',
  },
  lerp: {
    description: '`lerp(a, b, t)`: a at t = 0, b at t = 1.',
    args: ['number', 'number', 'number'],
    result: 'number',
  },
  fixed: {
    description: '`fixed(x, n)`: the number written with n decimals.',
    args: ['number', 'number'],
    result: 'text',
  },
  thousands: {
    description:
      '`thousands(x, sep)`: the number rounded to a whole number and written with sep (at most 2 characters; a comma when left out) between thousands: `1,284`, or `1 284` with a space.',
    args: ['number', 'text'],
    result: 'text',
    minArgs: 1,
  },
  pad: {
    description: '`pad(x, n)`: the whole number written with leading zeros to n digits.',
    args: ['number', 'number'],
    result: 'text',
  },
  alpha: {
    description: '`alpha(colour, a)`: the colour with its opacity multiplied by a (0 to 1).',
    args: ['colour', 'number'],
    result: 'colour',
  },
  mix: {
    description: '`mix(a, b, t)`: the colour a at t = 0, b at t = 1.',
    args: ['colour', 'colour', 'number'],
    result: 'colour',
  },
  'linear-gradient': {
    description:
      'A gradient: an angle, then colour stops (`linear-gradient(90deg, #fff, #000 80%)`).',
    args: [],
    result: 'gradient',
  },
  transition: {
    description:
      '`transition(value, ms, easing)`: the value glides to each change over ms (only the values listed under Values `transition()` can smooth).',
    args: ['number', 'number', 'easing'],
    result: 'number',
  },
  since: {
    description:
      '`since(event)`: milliseconds since the event last happened; no value if it has not.',
    args: ['text'],
    result: 'number',
  },
  // Texts. Characters are Unicode code points; a text is at most `textValueChars` long. A
  // missing argument gives no value, and so does a call outside what a function is defined for
  // (`ellipsis` below 1 character, `initial` of an empty text, an index `pick` has no argument
  // for). `hash` is the 32-bit FNV-1a of the text's UTF-16 code units: start at 2166136261, for
  // each unit xor it in and multiply by 16777619 modulo 2^32; the result is 0 to 4294967295.
  // `length` also counts the items of a list value (checked by hand, see `checkCall`).
  length: {
    description: 'The number of characters of a text, or of items of a list.',
    args: ['text'],
    result: 'number',
  },
  slice: {
    description:
      '`slice(text or list, from, to)`: the part from `from` up to `to`; a negative index counts from the end.',
    args: ['text', 'number', 'number'],
    result: 'text',
    minArgs: 2,
  },
  // Lists (checked by hand, see `checkCall`): `slice` also cuts a list value, `take(list, n)`
  // keeps its first `n` items (with a boolean field's name as a third argument, the first item
  // with that field true stays among them), and `indexOf(list, 'field')` is the place of the
  // first item with that field true. `bins(list, n)` merges a longer list into `n` items (the
  // peak of each stretch). `slice`, `take` and `bins` build a list, which only a variable and
  // the `each` of a `repeat` or `polygon` may hold.
  take: {
    description:
      '`take(list, n, field)`: the first n items; with a boolean field, the first item that has it true stays among them.',
    args: ['list', 'number', 'text'],
    result: 'list',
    minArgs: 2,
  },
  bins: {
    description:
      '`bins(list, n)`: the list cut into n (1 to 200) bins when it has more than n items, as it is otherwise; a bin is one item whose number fields are the largest of the bin’s and whose other fields are the first item’s.',
    args: ['list', 'number'],
    result: 'list',
  },
  indexOf: {
    description: '`indexOf(list, field)`: the place of the first item with the boolean field true.',
    args: ['list', 'text'],
    result: 'number',
  },
  ellipsis: {
    description:
      '`ellipsis(text, n)`: the text as it is when it has at most n characters, else its first n - 1 and …',
    args: ['text', 'number'],
    result: 'text',
  },
  initial: {
    description: 'The first character of the text, in capitals.',
    args: ['text'],
    result: 'text',
  },
  initials: {
    description:
      '`initials(text, n)`: the first letters of the first n words (1 to 8), in capitals.',
    args: ['text', 'number'],
    result: 'text',
  },
  upper: { description: 'The text in capitals.', args: ['text'], result: 'text' },
  hash: {
    description:
      'The 32-bit FNV-1a hash of the text, 0 to 4294967295: the same text gives the same number on every computer.',
    args: ['text'],
    result: 'number',
  },
  // `pick(i, a, b, …)`: the argument after `i` that is numbered `i` from 0; its type is the
  // type of the candidates, which must all be of one type (checked by hand, see `checkCall`).
  pick: {
    description: '`pick(i, a, b, …)`: the candidate numbered i from 0.',
    args: ['number', 'null', 'null'],
    result: 'null',
    variadicFrom: 2,
  },
  'cubic-bezier': {
    description: 'An easing curve, for an animation or `transition()`.',
    args: ['number', 'number', 'number', 'number'],
    result: 'easing',
  },
  steps: {
    description: 'An easing that jumps in n equal steps.',
    args: ['number'],
    result: 'easing',
  },
});

/**
 * The call the parser makes of a gradient's colour stop with a position
 * (`#ffffff00 80%`); it is not a function an author writes.
 */
export const STOP_FUNCTION = 'stop';
