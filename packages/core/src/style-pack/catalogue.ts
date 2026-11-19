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
}

function general(type: ExprType, need?: StyleNeed | readonly StyleNeed[]): ValueInfo {
  return need === undefined ? { type, scope: 'general' } : { type, scope: 'general', need };
}

function only(
  scope: StyledType,
  type: ExprType,
  need?: StyleNeed | readonly StyleNeed[],
): ValueInfo {
  return need === undefined ? { type, scope } : { type, scope, need };
}

/** Every value a pack can read in play, by name. */
export const VALUES: Readonly<Record<string, ValueInfo>> = dict<ValueInfo>({
  time: general('number'),
  beatmapTime: general('number'),
  rate: general('number'),
  client: general('text'),
  failed: general('boolean'),
  inBreak: general('boolean'),
  'beat.index': general('number'),
  'beat.phase': general('number'),
  'beat.length': general('number'),
  'beat.inMeasure': general('number'),
  bpm: general('number'),
  kiai: general('boolean'),
  'player.name': general('text'),
  'player.avatar': general('image', 'online'),
  'player.country': general('text', 'online'),
  hp: general('number'),
  combo: general('number', 'hits'),
  'combo.max': general('number', 'hits'),
  'beatmap.maxCombo': general('number'),
  score: general('number'),
  accuracy: general('number'),
  'accuracy.text': general('text'),
  // The letter the play shows (`SS`, `S`, `A`…, `F`): silver and gold SS and S are one letter;
  // `grade.colour` tells them apart.
  grade: general('text'),
  'grade.colour': general('colour'),
  'hitError.ur': general('number', 'hits'),
  'windows.hit300': general('number'),
  'windows.hit100': general('number'),
  'windows.hit50': general('number'),
  'count.great': general('number', 'hits'),
  'count.ok': general('number', 'hits'),
  'count.meh': general('number', 'hits'),
  'count.miss': general('number', 'hits'),
  'count.sliderBreak': general('number', 'hits'),
  pp: general('number', 'performance'),
  'pp.fc': general('number', 'performance'),
  'pp.ss': general('number', 'performance'),
  stars: general('number', 'performance'),
  // The rating as written, rounded down to two decimals; `stars.colour` is the colour of this number.
  'stars.text': general('text', 'performance'),
  'stars.colour': general('colour', 'performance'),
  'k1.pressed': general('boolean', 'keys'),
  'k2.pressed': general('boolean', 'keys'),
  'k1.count': general('number', 'keys'),
  'k2.count': general('number', 'keys'),
  'k1.label': general('text', 'keys'),
  'k2.label': general('text', 'keys'),
  progress: general('number'),
  'progress.elapsed': general('number'),
  'progress.total': general('number'),
  'progress.intro': general('boolean'),
  'leaderboard.liveRank': general('number', ['online', 'performance']),
  // How the leaderboards rank the play, `pp` or `score` (every leaderboard follows the first
  // one's setting); no value without a leaderboard.
  'leaderboard.order': general('text', ['online', 'performance']),
  'player.globalRank': general('number', 'online'),
  'player.countryRank': general('number', 'online'),
  'player.pp': general('number', 'online'),
  'player.accuracy': general('number', 'online'),
  'player.playCount': general('number', 'online'),
  'player.level': general('number', 'online'),
  'beatmap.title': general('text'),
  'beatmap.artist': general('text'),
  'beatmap.version': general('text'),
  'beatmap.creator': general('text'),
  'beatmap.stars': general('number', 'performance'),
  'beatmap.bpm': general('number'),
  'beatmap.length': general('number'),
  'beatmap.cs': general('number'),
  'beatmap.ar': general('number'),
  'beatmap.od': general('number'),
  'beatmap.hp': general('number'),
  'beatmap.background': general('image'),
  'play.mods': general('text'),
  'play.modList': general('list'),
  'countdown.active': general('boolean'),
  'countdown.seconds': general('number'),
  'countdown.progress': general('number'),
  'countdown.opacity': general('number'),
  'skip.visible': general('boolean'),
  // Specific: lists and an element's own smoothed or laid-out data.
  'hitError.average': only('hitError', 'number', 'hits'),
  'hitError.marks': only('hitError', 'list', 'hits'),
  'keys.presses': only('keys', 'list', 'keys'),
  strains: only('strainGraph', 'list', 'performance'),
  'strains.position': only('strainGraph', 'number', 'performance'),
  'leaderboard.rows': only('leaderboard', 'list', ['online', 'performance']),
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

/** What the `before` and `after` points of a polygon may read: its first and last point. */
export const ENDS: readonly string[] = ['first.x', 'first.y', 'last.x', 'last.y'];

/**
 * The fields of the items of each list value, by `item.<field>`. A list holds a bounded number of
 * items (`STYLE_PACK_LIMITS`); `keys.presses` keeps the newest, and a `repeat` draws at most
 * `repeatMax` of a list (see `take` and `slice` to choose which).
 */
export const LIST_FIELDS: Readonly<Record<string, Readonly<Record<string, ExprType>>>> = dict({
  'hitError.marks': dict<ExprType>({ offset: 'number', result: 'number', fade: 'number' }),
  'keys.presses': dict<ExprType>({
    key: 'number',
    start: 'number',
    end: 'number',
    beatmapStart: 'number',
    beatmapEnd: 'number',
  }),
  strains: dict<ExprType>({ x: 'number', aim: 'number', speed: 'number', total: 'number' }),
  'leaderboard.rows': dict<ExprType>({
    rank: 'number',
    name: 'text',
    avatar: 'image',
    pp: 'number',
    score: 'number',
    accuracy: 'number',
    combo: 'number',
    misses: 'number',
    mods: 'text',
    grade: 'text',
    gradeColour: 'colour',
    accuracyText: 'text',
    live: 'boolean',
  }),
  // The mods of the play, without Classic on a stable play; at most `modListItems`.
  'play.modList': dict<ExprType>({ acronym: 'text' }),
});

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
  fields: Readonly<Record<string, ExprType>>;
  need?: StyleNeed;
  scenes?: true;
}

const EVENT_LIST: Readonly<Record<string, EventInfo>> = {
  hit: { fields: { result: 'number', offset: 'number' }, need: 'hits' },
  miss: { fields: {}, need: 'hits' },
  sliderBreak: { fields: {}, need: 'hits' },
  'combo.increase': { fields: { value: 'number' }, need: 'hits' },
  'combo.break': { fields: { lost: 'number' }, need: 'hits' },
  fail: { fields: {} },
  'break.start': { fields: {} },
  'break.end': { fields: {} },
  'key.down': { fields: { key: 'number' }, need: 'keys' },
  'key.up': { fields: { key: 'number' }, need: 'keys' },
  'scene.enter': { fields: {}, scenes: true },
  'scene.exit': { fields: {}, scenes: true },
};

export const EVENTS: Readonly<Record<string, EventInfo>> = dict(
  Object.fromEntries(
    Object.entries(EVENT_LIST).map(([name, info]) => [
      name,
      { ...info, fields: dict(info.fields) },
    ]),
  ),
);

/** The theme entries an expression can name. */
export const THEME_NAMES: Readonly<Record<string, ExprType>> = dict<ExprType>({
  'theme.accent': 'colour',
  'theme.text': 'colour',
  'theme.muted': 'colour',
  'theme.surface': 'colour',
  // The surface as a solid colour (without the theme's opacity) and that opacity as a number
  // from 0 to 1: a plate takes `theme.surface`, a shade mixed from the surface or a swatch
  // standing on the plate takes `theme.surfaceSolid`, and a colour that is to look like the
  // plate is `alpha(colour, theme.surfaceAlpha)`.
  'theme.surfaceSolid': 'colour',
  'theme.surfaceAlpha': 'number',
  'theme.border': 'colour',
  'theme.judgement.great': 'colour',
  'theme.judgement.ok': 'colour',
  'theme.judgement.meh': 'colour',
  'theme.judgement.miss': 'colour',
  // How the theme draws plates and labels: the plate (`solid`, `outline` or `none`), the strength
  // of the shadow under free text (0–1), the extra space between the letters of labels (in ems)
  // and whether labels are in capitals.
  'theme.plate': 'text',
  'theme.shadow': 'number',
  'theme.letterSpacing': 'number',
  'theme.uppercase': 'boolean',
  'theme.display': 'font',
  'theme.body': 'font',
  'theme.numbers': 'font',
});

/** The values only scenes have (`SCENE_FIELDS` in their raw form), and the scene clock. */
export const SCENE_VALUES: Readonly<Record<string, ExprType>> = dict<ExprType>({
  'scene.time': 'number',
  'scene.length': 'number',
});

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
  args: readonly ExprType[];
  result: ExprType;
  /** Arguments from this index on may repeat the last type. */
  variadicFrom?: number;
  /** The fewest arguments (all of them when left out). */
  minArgs?: number;
}

export const FUNCTIONS: Readonly<Record<string, FunctionSignature>> = dict<FunctionSignature>({
  min: { args: ['number', 'number'], result: 'number', variadicFrom: 1 },
  max: { args: ['number', 'number'], result: 'number', variadicFrom: 1 },
  clamp: { args: ['number', 'number', 'number'], result: 'number' },
  abs: { args: ['number'], result: 'number' },
  round: { args: ['number'], result: 'number' },
  floor: { args: ['number'], result: 'number' },
  ceil: { args: ['number'], result: 'number' },
  mod: { args: ['number', 'number'], result: 'number' },
  lerp: { args: ['number', 'number', 'number'], result: 'number' },
  fixed: { args: ['number', 'number'], result: 'text' },
  thousands: { args: ['number'], result: 'text' },
  pad: { args: ['number', 'number'], result: 'text' },
  alpha: { args: ['colour', 'number'], result: 'colour' },
  mix: { args: ['colour', 'colour', 'number'], result: 'colour' },
  'linear-gradient': { args: [], result: 'gradient' },
  transition: { args: ['number', 'number', 'easing'], result: 'number' },
  since: { args: ['text'], result: 'number' },
  // Texts. Characters are Unicode code points; a text is at most `textValueChars` long. A
  // missing argument gives no value, and so does a call outside what a function is defined for
  // (`ellipsis` below 1 character, `initial` of an empty text, an index `pick` has no argument
  // for). `hash` is the 32-bit FNV-1a of the text's UTF-16 code units: start at 2166136261, for
  // each unit xor it in and multiply by 16777619 modulo 2^32; the result is 0 to 4294967295.
  // `length` also counts the items of a list value (checked by hand, see `checkCall`).
  length: { args: ['text'], result: 'number' },
  slice: { args: ['text', 'number', 'number'], result: 'text', minArgs: 2 },
  // Lists (checked by hand, see `checkCall`): `slice` also cuts a list value, `take(list, n)`
  // keeps its first `n` items (with a boolean field's name as a third argument, the first item
  // with that field true stays among them), and `indexOf(list, 'field')` is the place of the
  // first item with that field true. `slice` and `take` build a list, which only a variable
  // and the `each` of a `repeat` or `polygon` may hold.
  take: { args: ['list', 'number', 'text'], result: 'list', minArgs: 2 },
  indexOf: { args: ['list', 'text'], result: 'number' },
  ellipsis: { args: ['text', 'number'], result: 'text' },
  initial: { args: ['text'], result: 'text' },
  initials: { args: ['text', 'number'], result: 'text' },
  upper: { args: ['text'], result: 'text' },
  hash: { args: ['text'], result: 'number' },
  // `pick(i, a, b, …)`: the argument after `i` that is numbered `i` from 0; its type is the
  // type of the candidates, which must all be of one type (checked by hand, see `checkCall`).
  pick: { args: ['number', 'null', 'null'], result: 'null', variadicFrom: 2 },
  'cubic-bezier': { args: ['number', 'number', 'number', 'number'], result: 'easing' },
  steps: { args: ['number'], result: 'easing' },
});

/**
 * The call the parser makes of a gradient's colour stop with a position
 * (`#ffffff00 80%`); it is not a function an author writes.
 */
export const STOP_FUNCTION = 'stop';
