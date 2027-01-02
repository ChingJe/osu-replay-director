/**
 * What a style pack may read: the values (`catalogue-values.ts`) and events each kind of element
 * opens to it, the theme's names (the expression language's functions: `catalogue-functions.ts`).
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
import { FORMAT_VERSION_3, FORMAT_VERSION_5 } from './types.ts';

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
