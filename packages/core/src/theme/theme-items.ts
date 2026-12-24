/**
 * The items of a component theme that a person can change one by one, and the pure functions that
 * change them. A theme is stored whole on every clip (see `ComponentTheme`); an edit writes one
 * value into a copy of it, and every layer of the copy is new, so that no clip shares an object
 * with another clip or with a built-in theme (the key a look is cached by is made once for each
 * theme object, so a theme that was changed in place would leave a stale key).
 *
 * An item is "edited" when its value differs from the built-in theme the clip's theme started from
 * (`baseId`); a whole theme is "unedited" when it has no difference at all, including the parts no
 * row shows.
 */

import { HEX_COLOUR, copyData } from '../field-checks.ts';
import {
  BUILTIN_THEMES,
  FONT_IDS,
  OUTLINE_GROUPS,
  OUTLINE_GROUP_NAMES,
  PLATES,
  isBuiltinThemeId,
} from './theme.ts';
import type { BuiltinThemeId, ComponentTheme, OutlineGroup } from './theme.ts';

/** The value of an item: a colour, a number, a font id, a plate or a switch. */
export type ThemeItemValue = string | number | boolean;

/** What an optional item reads where the theme does not have it: the style draws its own. */
export const AUTO_ITEM = 'auto';

/** Where in the Inspector an item is listed. */
export type ThemeItemSection = 'colours' | 'type' | 'plates';

interface ItemBase {
  /** Names it in the property catalogue (`theme:<id>`) and in an edit. */
  readonly id: string;
  /** Where the value is in a theme. */
  readonly path: readonly string[];
  /** What the Inspector calls it and what a step of the history is named after (English). */
  readonly label: string;
  readonly section: ThemeItemSection;
  /** The theme may lack it, and then it reads {@link AUTO_ITEM}, which also takes it away. */
  readonly optional?: true;
  /** The id of the item whose row this one is a detail of. */
  readonly under?: ThemeItemId;
  /**
   * A second field the item stands for: it counts as edited where this one differs from the
   * built-in theme, and its reset writes it back. Setting a value leaves it alone.
   */
  readonly also?: readonly string[];
  /** The group of letters an outline item is for; absent: every group that has none of its own. */
  readonly group?: OutlineGroup;
}

/**
 * One item of a theme.
 * - `colour`: `#rrggbb` in lower case.
 * - `percent`: 0–1 in steps of 0.01 (the Inspector shows 0–100 and stores the whole number
 *   divided by 100, so that 7 is stored as 0.07 and not as 0.07000000000000001).
 * - `spacing`: ems between letters, in steps of 0.01.
 * - `radius`: reference pixels, whole numbers.
 * - `degrees`: whole degrees, 0 to the right, clockwise.
 * - `font`, `plate`, `toggle`: one of the shipped fonts, one of the plates, a switch.
 */
export type ThemeItem = ItemBase &
  (
    | { readonly kind: 'colour' }
    | { readonly kind: 'percent'; readonly min: 0; readonly max: number; readonly step: 0.01 }
    | { readonly kind: 'spacing'; readonly min: -0.1; readonly max: 0.5; readonly step: 0.01 }
    | { readonly kind: 'radius'; readonly min: 0; readonly max: 64; readonly step: 1 }
    | { readonly kind: 'degrees'; readonly min: 0; readonly max: 359; readonly step: 1 }
    | { readonly kind: 'font' }
    | { readonly kind: 'plate' }
    | { readonly kind: 'toggle' }
  );

const colour = (
  id: string,
  path: string[],
  label: string,
  section: ThemeItemSection,
): ThemeItem => ({
  id,
  path,
  label,
  section,
  kind: 'colour',
});
const percent = (
  id: string,
  path: string[],
  label: string,
  section: ThemeItemSection,
): Extract<ThemeItem, { kind: 'percent' }> => ({
  id,
  path,
  label,
  section,
  kind: 'percent',
  min: 0,
  max: 1,
  step: 0.01,
});
/** The widest outline, a share of the letter height. */
const WIDEST_OUTLINE = 0.12;

/** The width and the colour of the outline of one group of letters. */
const outlineOfGroup = (group: OutlineGroup): ThemeItem[] => [
  {
    ...percent(
      `textOutline.${group}`,
      ['text', 'outlineGroups', group, 'width'],
      `${OUTLINE_GROUP_NAMES[group]} outline`,
      'type',
    ),
    max: WIDEST_OUTLINE,
    optional: true,
    group,
  },
  {
    ...colour(
      `textOutlineColour.${group}`,
      ['text', 'outlineGroups', group, 'colour'],
      `${OUTLINE_GROUP_NAMES[group]} outline colour`,
      'type',
    ),
    optional: true,
    group,
  },
];

/** A row behind the arrow of `Text shadow`. */
const ofShadow = (item: ThemeItem): ThemeItem => ({ ...item, optional: true, under: 'textShadow' });

const shadowShare = (id: string, label: string, max: number): ThemeItem =>
  ofShadow({ ...percent(id, ['text', id], label, 'type'), max });

const SHADOW_DETAILS: readonly ThemeItem[] = [
  shadowShare('shadowDistance', 'Shadow distance', 0.25),
  shadowShare('shadowBlur', 'Shadow blur', 0.4),
  ofShadow({
    id: 'shadowAngle',
    path: ['text', 'shadowAngle'],
    label: 'Shadow angle',
    section: 'type',
    kind: 'degrees',
    min: 0,
    max: 359,
    step: 1,
  }),
  ofShadow(colour('shadowColour', ['text', 'shadowColour'], 'Shadow colour', 'type')),
];

const font = (role: string): ThemeItem => ({
  id: `fonts.${role}`,
  path: ['fonts', role],
  label: `Theme ${role}`,
  section: 'type',
  kind: 'font',
});

/**
 * Every item that has something drawn from it, in the order the Inspector lists them. The theme's
 * `motion` and `card.shadow` are not here: nothing draws them and the style packs cannot read
 * them, so there is nothing to change (they are stored and carried as they are).
 */
export const THEME_ITEMS: readonly ThemeItem[] = Object.freeze([
  colour('accent', ['accent'], 'Theme accent', 'colours'),
  colour('text', ['colours', 'text'], 'Theme text', 'colours'),
  colour('muted', ['colours', 'muted'], 'Theme muted', 'colours'),
  colour('surface', ['colours', 'surface'], 'Theme surface', 'colours'),
  percent('surfaceAlpha', ['colours', 'surfaceAlpha'], 'Surface opacity', 'colours'),
  colour('border', ['colours', 'border'], 'Border', 'colours'),
  percent('borderAlpha', ['colours', 'borderAlpha'], 'Border opacity', 'colours'),
  colour('judgement.great', ['colours', 'judgement', 'great'], 'Great colour', 'colours'),
  colour('judgement.ok', ['colours', 'judgement', 'ok'], 'Ok colour', 'colours'),
  colour('judgement.meh', ['colours', 'judgement', 'meh'], 'Meh colour', 'colours'),
  colour('judgement.miss', ['colours', 'judgement', 'miss'], 'Miss colour', 'colours'),
  font('display'),
  font('body'),
  font('numbers'),
  {
    ...percent('textOutline', ['text', 'outline'], 'Text outline', 'type'),
    max: WIDEST_OUTLINE,
    optional: true,
  },
  {
    ...colour('textOutlineColour', ['text', 'outlineColour'], 'Outline colour', 'type'),
    optional: true,
    under: 'textOutline',
  },
  ...OUTLINE_GROUPS.flatMap(outlineOfGroup),
  {
    ...percent('textShadow', ['text', 'shadowOpacity'], 'Text shadow', 'type'),
    optional: true,
    also: ['text', 'shadow'],
  },
  ...SHADOW_DETAILS,
  {
    id: 'letterSpacing',
    path: ['text', 'letterSpacing'],
    label: 'Letter spacing',
    section: 'type',
    kind: 'spacing',
    min: -0.1,
    max: 0.5,
    step: 0.01,
  },
  {
    id: 'uppercaseLabels',
    path: ['text', 'uppercaseLabels'],
    label: 'Capital labels',
    section: 'type',
    kind: 'toggle',
  },
  { id: 'plate', path: ['plate'], label: 'Widget plate', section: 'plates', kind: 'plate' },
  {
    id: 'card.plate',
    path: ['card', 'plate'],
    label: 'Card plate',
    section: 'plates',
    kind: 'plate',
  },
  {
    id: 'card.radius',
    path: ['card', 'radius'],
    label: 'Card corners',
    section: 'plates',
    kind: 'radius',
    min: 0,
    max: 64,
    step: 1,
  },
]);

/** The id of an item of a theme. */
export type ThemeItemId =
  | 'accent'
  | 'text'
  | 'muted'
  | 'surface'
  | 'surfaceAlpha'
  | 'border'
  | 'borderAlpha'
  | 'judgement.great'
  | 'judgement.ok'
  | 'judgement.meh'
  | 'judgement.miss'
  | 'fonts.display'
  | 'fonts.body'
  | 'fonts.numbers'
  | 'textOutline'
  | 'textOutlineColour'
  | `textOutline.${OutlineGroup}`
  | `textOutlineColour.${OutlineGroup}`
  | 'letterSpacing'
  | 'uppercaseLabels'
  | 'textShadow'
  | 'shadowDistance'
  | 'shadowBlur'
  | 'shadowAngle'
  | 'shadowColour'
  | 'plate'
  | 'card.plate'
  | 'card.radius';

const BY_ID: ReadonlyMap<string, ThemeItem> = new Map(THEME_ITEMS.map((item) => [item.id, item]));

/** The item `id`; undefined for an id that is none. */
export function themeItemOf(id: string): ThemeItem | undefined {
  return BY_ID.get(id);
}

function valueAt(theme: Readonly<ComponentTheme>, path: readonly string[]): ThemeItemValue {
  let at: unknown = theme;
  for (const key of path) at = (at as Record<string, unknown> | undefined)?.[key];
  return (at ?? AUTO_ITEM) as ThemeItemValue;
}

/** The value `theme` has for `item`. */
export function themeItemValue(
  theme: Readonly<ComponentTheme>,
  item: Readonly<ThemeItem>,
): ThemeItemValue {
  return valueAt(theme, item.path);
}

/** `value` rounded to a multiple of `step` (steps that are hundredths come out as `n / 100`). */
function onStep(value: number, step: number): number {
  return step === 1 ? Math.round(value) : Math.round(value / step) / (1 / step);
}

/**
 * What is wrong with `value` as the value of `item`, in a sentence; null when it is a value the
 * item takes.
 */
export function themeItemProblem(item: Readonly<ThemeItem>, value: unknown): string | null {
  if (item.optional === true && value === AUTO_ITEM) return null;
  switch (item.kind) {
    case 'colour':
      return typeof value === 'string' && HEX_COLOUR.test(value)
        ? null
        : `${String(value)} is not a colour #rrggbb`;
    case 'percent':
    case 'spacing':
    case 'radius':
    case 'degrees':
      return typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= item.min &&
        value <= item.max
        ? null
        : `${item.label} is a number from ${item.min} to ${item.max}`;
    case 'font':
      return (FONT_IDS as readonly unknown[]).includes(value)
        ? null
        : `${String(value)} is not one of the fonts`;
    case 'plate':
      return (PLATES as readonly unknown[]).includes(value)
        ? null
        : `${String(value)} is not a plate`;
    case 'toggle':
      return typeof value === 'boolean' ? null : `${item.label} is on or off`;
  }
}

/** Thrown for a value an item does not take. */
export class ThemeItemError extends Error {}

/**
 * A copy of `theme` with `value` as the value of `item`. Every layer of the copy is a new object.
 * `itemOrId` is the item or its id. A number is put on the item's step (the percentages and the letter spacing to hundredths, the
 * corners to whole pixels, an angle to whole degrees). Throws {@link ThemeItemError} for a value the item does not take.
 */
export function withThemeItem(
  theme: Readonly<ComponentTheme>,
  itemOrId: Readonly<ThemeItem> | ThemeItemId,
  value: unknown,
): ComponentTheme {
  const item = typeof itemOrId === 'string' ? themeItemOf(itemOrId) : itemOrId;
  if (item === undefined) throw new ThemeItemError(`There is no theme item ${String(itemOrId)}`);
  const problem = themeItemProblem(item, value);
  if (problem !== null) throw new ThemeItemError(problem);
  const stored =
    value !== AUTO_ITEM && 'step' in item ? onStep(value as number, item.step) : value;
  const copy = copyData(theme) as ComponentTheme;
  write(copy, item.path, stored as ThemeItemValue);
  return copy;
}

/** Puts `value` at `path` of `theme`; {@link AUTO_ITEM} takes the field away. */
function write(theme: ComponentTheme, path: readonly string[], value: ThemeItemValue): void {
  if (value === AUTO_ITEM) {
    remove(theme as unknown as Record<string, unknown>, path);
    return;
  }
  let at = theme as unknown as Record<string, unknown>;
  for (const key of path.slice(0, -1)) {
    at[key] ??= {};
    at = at[key] as Record<string, unknown>;
  }
  at[path[path.length - 1]!] = value;
}

/** Takes the field at `path` out of `at`, and every object that leaves empty on the way. */
function remove(at: Record<string, unknown>, path: readonly string[]): void {
  const [key, ...rest] = path;
  const inner = at[key!] as Record<string, unknown> | undefined;
  if (rest.length === 0) delete at[key!];
  else if (inner !== undefined) {
    remove(inner, rest);
    if (Object.keys(inner).length === 0) delete at[key!];
  }
}

/**
 * What a reset in the Inspector is named after: an item, the four judgement colours, or one group
 * of letters.
 */
export type ThemeResetTarget = ThemeItemId | 'judgements' | `outlineGroup.${OutlineGroup}`;

/**
 * The items the reset of `target` puts back, and what a step of the history calls them. The width
 * row of the outline takes the widths of the groups with it, the colour row their colours, and
 * `Text shadow` the rows behind it.
 */
export function themeResetItems(target: ThemeResetTarget): { items: ThemeItem[]; label: string } {
  if (target === 'judgements') {
    return {
      items: THEME_ITEMS.filter((item) => item.id.startsWith('judgement.')),
      label: 'Judgements',
    };
  }
  const group = OUTLINE_GROUPS.find((name) => target === `outlineGroup.${name}`);
  if (group !== undefined) {
    return { items: outlineOfGroup(group), label: `${OUTLINE_GROUP_NAMES[group]} outline` };
  }
  const item = themeItemOf(target);
  if (item === undefined) throw new ThemeItemError(`There is no theme item ${target}`);
  const withGroups = item.id === 'textOutline' || item.id === 'textOutlineColour';
  if (withGroups) {
    const groups = OUTLINE_GROUPS.map((name) => themeItemOf(`${item.id}.${name}`)!);
    return { items: [item, ...groups], label: item.label };
  }
  const items = item.id === 'textShadow' ? [item, ...SHADOW_DETAILS] : [item];
  return { items, label: item.label };
}

/** A copy of `theme` that is the built-in theme `id`, whole (its `baseId` too). */
export function withBuiltinTheme(id: BuiltinThemeId): ComponentTheme {
  return copyData(BUILTIN_THEMES[id]) as ComponentTheme;
}

/** The built-in theme `theme` started from; undefined when its `baseId` is none (a hand-made file). */
export function baseThemeOf(theme: Readonly<ComponentTheme>): Readonly<ComponentTheme> | undefined {
  return isBuiltinThemeId(theme.baseId) ? BUILTIN_THEMES[theme.baseId] : undefined;
}

/** Whether a field `item` stands for differs between `theme` and `base`. */
function differs(
  theme: Readonly<ComponentTheme>,
  base: Readonly<ComponentTheme>,
  { path, also }: Readonly<ThemeItem>,
): boolean {
  return [path, ...(also === undefined ? [] : [also])].some(
    (at) => valueAt(theme, at) !== valueAt(base, at),
  );
}

/** The items of `theme` whose value is not the one of the built-in theme it started from. */
export function editedThemeItems(theme: Readonly<ComponentTheme>): ThemeItem[] {
  const base = baseThemeOf(theme);
  if (base === undefined) return [];
  return THEME_ITEMS.filter((item) => differs(theme, base, item));
}

/**
 * Whether the value of the item `id` was picked for `theme`: it is not the one of the built-in theme
 * it started from. In a theme that started from none (a hand-made file) every value was.
 */
export function isThemeItemEdited(theme: Readonly<ComponentTheme>, id: ThemeItemId): boolean {
  const base = baseThemeOf(theme);
  return base === undefined || differs(theme, base, themeItemOf(id)!);
}

/** `value` with the fields of every object in order of their names; an empty object is left out. */
function ordered(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
  const fields = Object.entries(value)
    .map(([name, field]) => [name, ordered(field)] as const)
    .filter(([, field]) => field !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return fields.length === 0 ? undefined : Object.fromEntries(fields);
}

const canonical = (value: unknown): string => JSON.stringify(ordered(value));

/**
 * Whether `theme` is the built-in theme its `baseId` names, with no difference in any field (the
 * `motion` and the card's shadow, which have no row, count too). A `baseId` that names no
 * built-in theme has nothing to compare with: such a theme is never unedited.
 */
export function isThemeUnedited(theme: Readonly<ComponentTheme>): boolean {
  const base = baseThemeOf(theme);
  return base !== undefined && canonical(theme) === canonical(base);
}

/**
 * A copy of `theme` with `item` back at the value of the built-in theme it started from. Throws
 * {@link ThemeItemError} when its `baseId` names no built-in theme.
 */
export function withThemeItemReset(
  theme: Readonly<ComponentTheme>,
  item: Readonly<ThemeItem>,
): ComponentTheme {
  const base = baseThemeOf(theme);
  if (base === undefined) throw new ThemeItemError(`${theme.baseId} is not a built-in theme`);
  const reset = withThemeItem(theme, item, themeItemValue(base, item));
  if (item.also !== undefined) write(reset, item.also, valueAt(base, item.also));
  return reset;
}

/**
 * A copy of the built-in theme `theme` started from. Throws {@link ThemeItemError} when its
 * `baseId` names no built-in theme.
 */
export function withThemeReset(theme: Readonly<ComponentTheme>): ComponentTheme {
  if (baseThemeOf(theme) === undefined) {
    throw new ThemeItemError(`${theme.baseId} is not a built-in theme`);
  }
  return withBuiltinTheme(theme.baseId as BuiltinThemeId);
}

/**
 * Values of `item` other than `current` that it takes and that a person might pick: for a
 * number the ends of its range and a value between, for the rest the choices (a few colours).
 */
export function themeItemSamples(
  item: Readonly<ThemeItem>,
  current: ThemeItemValue,
): ThemeItemValue[] {
  let candidates: ThemeItemValue[];
  switch (item.kind) {
    case 'degrees':
      candidates = [200, 270];
      break;
    case 'colour':
      candidates =
        item.group !== undefined
          ? ['#34ab12', '#1234ab']
          : item.optional === true
            ? ['#12ab34', '#3412ab']
            : ['#12ab34', '#ab3412'];
      break;
    case 'percent':
      // A value that draws what a theme draws without the item is not stored (a style's own
      // width, or for a group the row above): the first sample is one no built-in style draws so.
      candidates =
        item.group !== undefined
          ? [0.07, 0.05]
          : item.optional === true
            ? [0.02, 0.07]
            : [0, 0.07, item.max];
      break;
    case 'spacing':
      candidates = [-0.1, 0.13, 0.5];
      break;
    case 'radius':
      candidates = [0, 12, 64];
      break;
    case 'font':
      candidates = [...FONT_IDS];
      break;
    case 'plate':
      candidates = [...PLATES];
      break;
    case 'toggle':
      candidates = [!(current as boolean)];
      break;
  }
  return candidates.filter((value) => value !== current);
}
