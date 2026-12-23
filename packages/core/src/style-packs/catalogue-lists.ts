/**
 * The fields of the items of each list value a pack reads (`item.<field>`, with their types and
 * notes), the format version that added a field, and which lists a `repeat` may move. Part of the
 * catalogue (`catalogue.ts`), which has the values, the events and the theme's names.
 */

import { dict, field, fields, typesOf } from './catalogue.ts';
import type { ExprType, NameInfo } from './catalogue.ts';
import { FOLLOW_ROW_FIELDS } from './follow-names.ts';
import { FORMAT_VERSION_3, FORMAT_VERSION_5 } from './types.ts';

/**
 * The fields every list of mods has: the mod's acronym and, when the clip chose a skin that has an
 * icon for the mod, the icon and its shape. A mod written as more than its acronym (`DT(1.3x)`)
 * and one the skin has no icon for have none.
 */
function modFields(acronymNote: string): Readonly<Record<string, NameInfo>> {
  return fields({
    acronym: field('text', acronymNote),
    icon: field(
      'image',
      'The skin’s icon for the mod, its transparent edges trimmed; no value when the clip chose no skin, the skin has no icon for the mod, or the mod is written as more than its acronym.',
      undefined,
      FORMAT_VERSION_3,
    ),
    'icon.aspect': field(
      'number',
      'The icon’s width divided by its height after the trim, at most 2.1; no value without an icon.',
      undefined,
      FORMAT_VERSION_3,
    ),
  });
}

const PRESS_TIMES: Readonly<Record<string, NameInfo>> = {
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
};

/**
 * The fields of the items of each list value, by `item.<field>`. A list holds a bounded number of
 * items (`STYLE_PACK_LIMITS`); `keys.presses` and `keys.usedPresses` keep the newest, and a
 * `repeat` draws at most `repeatItems` of a list (see `take`, `slice` and `bins` to choose which).
 */
const PLAIN_LIST_FIELD_INFO: Readonly<Record<string, Readonly<Record<string, NameInfo>>>> = {
  'hitError.marks': fields({
    offset: field('number', 'How early (negative) or late (positive) the hit was.', 'ms'),
    result: field('number', 'What the hit was: 300, 100 or 50.'),
    fade: field('number', 'How far the mark has faded, from 0 (new) to just under 1.'),
  }),
  'hitError.bins': fields({
    offset: field(
      'number',
      'The middle of the bin: how early (negative) or late (positive) a hit in its middle was, in beatmap ms like `hitWindow.*` and the offsets of `hitError.marks`, whatever the speed of the play.',
      'ms',
    ),
    count: field('number', 'How many hits are in the bin so far.'),
    height: field(
      'number',
      '`count` as a share of the highest count of the bins, or of 4 while that is lower, 0 to 1.',
    ),
    result: field(
      'number',
      'The window the middle of the bin is in: 300, 100 or 50 (a hit in the bin may be in the next window).',
    ),
    lit: field(
      'number',
      'How new the latest hit in the bin is: 1 as it lands, falling to 0 over 350 ms of real time; 0 for the other bins.',
    ),
  }),
  'keys.presses': fields({
    key: field('number', 'Which key: 1 or 2.'),
    ...PRESS_TIMES,
  }),
  'keys.used': fields({
    key: field(
      'number',
      'Which key: 1 and 2 are the left and the right key, 3 and 4 the mouse buttons of a play on the keyboard.',
    ),
    label: field('text', 'The key’s name: `K1`, `K2`, `M1` or `M2`.'),
    pressed: field('boolean', 'True while the key is down.'),
  }),
  'keys.usedPresses': fields({
    lane: field('number', 'Which item of `keys.used` the key is, from 1.'),
    ...PRESS_TIMES,
  }),
  strains: fields({
    x: field('number', 'Middle of the section, 0 to 1 of the graph’s width.'),
    aim: field(
      'number',
      'Aim strain of the section, smoothed, 0 to 1 (1 is the highest of aim, speed and reading).',
    ),
    speed: field(
      'number',
      'Speed strain of the section, smoothed, 0 to 1 (1 is the highest of aim, speed and reading).',
    ),
    reading: field(
      'number',
      'Reading strain of the section, smoothed, 0 to 1 (1 is the highest of aim, speed and reading).',
    ),
    total: field(
      'number',
      'Aim, speed, reading and flashlight strain of the section added and smoothed, 0 to 1 of its own highest.',
    ),
    readingPart: field(
      'number',
      'The part of `total` that reading makes up, 0 to `total`: the top segment of a bar.',
    ),
  }),
  'leaderboard.rows': fields({
    rank: field(
      'number',
      'Place of the row, from 1; no value for the live row where its place is not known.',
    ),
    'rank.text': field('text', 'The place as text, without `#` (`4`), `—` where it is not known.'),
    name: field('text', 'Player’s name.'),
    avatar: field('image', 'Player’s avatar; no value without one.'),
    pp: field('number', 'pp of the score; no value for the live row of Auto.', 'pp'),
    score: field('number', 'Score, in the units of the leaderboard’s `order`.'),
    'score.total': field(
      'number',
      'The total score whatever the `order`: stable’s score for a stable play, the standardised total for a lazer play; this play’s so far for the live row. No value for a score set only in lazer when the play is stable.',
      undefined,
      2,
    ),
    accuracy: field('number', 'Accuracy, 0 to 1.'),
    'combo.max': field('number', 'Highest combo of the score.'),
    'count.miss': field('number', 'Misses of the score.'),
    mods: field(
      'text',
      'Mods as acronyms written together in the order players write them (`HDDTHR`), without Classic.',
    ),
    speed: field(
      'number',
      'How fast the score’s speed mod runs when that is a rate of its own (1.15 for `DT` at 1.15×); no value at the mod’s usual rate, without a speed mod, and when it is not known.',
      undefined,
      FORMAT_VERSION_5,
    ),
    grade: field('text', 'Grade letter of the score (`F` once the live play failed).'),
    'grade.colour': field('colour', 'The colour the grade is drawn in.'),
    'accuracy.text': field(
      'text',
      'Accuracy as the client writes it, without the percent sign (`98.76`; write `{item.accuracy.text}%` to show one).',
    ),
    live: field('boolean', 'True for the row of the play being shown.'),
    modStart: field(
      'number',
      'Where the row’s mods start in `leaderboard.rowMods`.',
      undefined,
      FORMAT_VERSION_3,
    ),
    modEnd: field(
      'number',
      'Where the row’s mods end in `leaderboard.rowMods` (not included).',
      undefined,
      FORMAT_VERSION_3,
    ),
    hasModIcons: field(
      'boolean',
      'True when the skin the clip chose has an icon for at least one of the row’s mods (not merely when a skin is chosen). A style draws the mods it has no icon for as badges next to the icons, and all of them in its own way when this is false.',
      undefined,
      FORMAT_VERSION_3,
    ),
  }),
  // The mods of the play, without Classic on a stable play; at most `STYLE_PACK_LIMITS.mods`.
  'play.modList': modFields('The mod’s acronym (`HD`).'),
  // The facts of the status of a thumbnail's play (see `thumbnail-names.ts`).
  'status.list': fields({
    text: field('text', 'The fact (`#1`, `NEW TOP PLAY`, `FC`, `2 MISSES`).'),
    kind: field(
      'text',
      'What kind of fact it is: `first`, `topPlay`, `fc` or `miss`; no value for none.',
    ),
  }),
  // The runs of a thumbnail's caption (see `thumbnail-names.ts`).
  'caption.parts': fields({
    text: field('text', 'The words of the run, without the braces and the spaces at its ends.'),
    accent: field('boolean', 'True for the words that were inside `{…}`.'),
    space: field('boolean', 'True when a space came before the run (not for the first run).'),
  }),
  // The lists of the scenes (see `SCENE_VALUE_INFO` in `scene-names.ts`).
  'player.badgeImages': fields({
    image: field('image', 'The badge’s picture.'),
    description: field('text', 'What the badge was awarded for.'),
  }),
  'play.modBadges': modFields('The mod’s acronym (`HD`), or `NM`.'),
  'player.monthlyPlays': fields({
    x: field('number', 'Where the month is along the chart, 0 to 1.'),
    y: field('number', 'The month’s count as a share of the axis’s top, 0 to 1.'),
    count: field('number', 'Plays in the month.'),
    month: field('text', 'The month written short (`Mar 2024`).'),
    year: field('text', 'The month’s year (`2024`).'),
    yearLabel: field(
      'text',
      'The year, for the months the axis writes a year under (a January, not every year); no value for the others.',
    ),
    peak: field('boolean', 'True for the month with the most plays (the first of them).'),
  }),
  'player.monthlyPlays.ticks': fields({
    y: field('number', 'Where the tick is, as a share of the axis’s top, 0 to 1.'),
    label: field('text', 'The tick’s number written short (`1.5k`).'),
  }),
  'player.monthlyPlays.years': fields({
    x: field('number', 'Where the year’s January is along the chart, 0 to 1.'),
    label: field('text', 'The year (`2024`).'),
  }),
  'beatmap.strainCurve': fields({
    x: field('number', 'Where the section is along the beatmap, 0 to 1.'),
    value: field(
      'number',
      'The strain of the section: the skills added (aim, speed, reading and flashlight), smoothed over three sections, as a share of the highest, 0 to 1. It is `aim + speed + reading + flashlight`.',
    ),
    aim: field('number', 'The aim part of `value`, 0 to 1.'),
    speed: field('number', 'The speed part of `value`, 0 to 1.'),
    reading: field('number', 'The reading part of `value`, 0 to 1.'),
    flashlight: field('number', 'The flashlight part of `value`, 0 to 1; 0 without flashlight.'),
  }),
  'beatmap.strainCurve.ticks': fields({
    x: field('number', 'Where the tick is along the curve, 0 to 1.'),
    label: field('text', 'The time of the tick since the first strain section, `m:ss`.'),
  }),
  'play.judgements': fields({
    name: field('text', 'The judgement’s name: `300`, `100`, `50` or `Miss`.'),
    kind: field('text', 'Which it is: `great`, `ok`, `meh` or `miss`.'),
    count: field('number', 'How many of them the play has.'),
    text: field('text', 'The count as written (`1,284`).'),
    share: field('number', 'The count as a share of all four, 0 to 1 (0 when there are none).'),
    countBefore: field(
      'number',
      'The counts of the judgements before this one added up: where a bar of the counts starts this one.',
    ),
    usedBefore: field('number', 'How many of the judgements before this one have a count.'),
  }),
  'online.topPlays': fields({
    at: field(
      'number',
      'Where the score is in the website’s list of the player’s best, from 0 (for this play, where it takes a place).',
    ),
    rank: field('number', 'The place of the row once this play is among them, from 1.'),
    live: field('boolean', 'True for the row of this play.'),
    grade: field('text', 'Grade letter of the score.'),
    'grade.colour': field('colour', 'The colour the grade is drawn in.'),
    'combo.max': field('number', 'Highest combo of the score.'),
    'accuracy.text': field(
      'text',
      'Accuracy as the client writes it, with the percent sign (`98.76%`); unlike the rows of a leaderboard.',
    ),
    pp: field('number', 'pp of the score; no value for a score without pp.', 'pp'),
    ago: field(
      'text',
      'How long ago it was set, as of when the website was asked (`5d ago`); `this play` for this play.',
    ),
    title: field(
      'text',
      'The beatmap’s title; this play’s own for this play; no value when the website sent none.',
    ),
    version: field('text', 'The difficulty’s name; no value when the website sent none.'),
    cover: field(
      'image',
      'The beatmap’s cover; the background of this beatmap for this play. No value for a row out of view (see `online.topPlays.first`) or when it could not be had.',
    ),
    modStart: field('number', 'Where the row’s mods start in `online.topPlays.mods`.'),
    modEnd: field('number', 'Where the row’s mods end in `online.topPlays.mods` (not included).'),
    hasModIcons: field(
      'boolean',
      'True when the skin the clip chose has an icon for at least one of the row’s mods (not merely when a skin is chosen).',
      undefined,
      FORMAT_VERSION_3,
    ),
  }),
  'online.topPlays.mods': modFields('The mod’s acronym (`HD`).'),
  'leaderboard.rowMods': modFields('The mod’s acronym (`HD`).'),
};

/** The fields of the items of each list value, those of the window a follow gives included. */
export const LIST_FIELD_INFO: Readonly<Record<string, Readonly<Record<string, NameInfo>>>> = dict({
  ...PLAIN_LIST_FIELD_INFO,
  'follow.rows': fields({ ...PLAIN_LIST_FIELD_INFO['leaderboard.rows'], ...FOLLOW_ROW_FIELDS }),
});

/** The format version each list field that a later version added needs, by list and field. */
export const LIST_FIELD_SINCE: Readonly<Record<string, Readonly<Record<string, number>>>> = dict(
  Object.fromEntries(
    Object.entries(LIST_FIELD_INFO).map(([list, info]) => [
      list,
      dict(
        Object.fromEntries(
          Object.entries(info).flatMap(([name, one]) =>
            one.since === undefined ? [] : [[name, one.since]],
          ),
        ),
      ),
    ]),
  ),
);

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
