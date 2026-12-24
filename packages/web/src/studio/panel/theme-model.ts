/**
 * What the Inspector's Theme section shows for the themes of the things it is for (one clip,
 * several clips selected together, or the thumbnail), worked out without any DOM: the value of each
 * row (null where the themes differ, and for an outline item the value drawn where none is stored), whether it is edited (differs from the built-in theme its
 * theme started from, in at least one of them), whether the style draws from it (a row the style
 * does not use is greyed out, and its value stays), and the heading's name, tips and accent.
 */

import {
  AUTO_ITEM,
  BUILTIN_THEME_IDS,
  BUILTIN_THEME_NAMES,
  THEME_ITEMS,
  baseThemeOf,
  editedThemeItems,
  groupOutline,
  isBuiltinThemeId,
  isThemeUnedited,
  letterItemShown,
  themeItemOf,
  themeItemValue,
  themeResetItems,
} from '@ord/core';
import type { LetterFacts } from '@ord/core/edit';
import type {
  BuiltinThemeId,
  ComponentTheme,
  ThemeItem,
  ThemeItemId,
  ThemeItemValue,
} from '@ord/core';

/** Whose themes a section shows: clips (one or several), or the thumbnail. */
export type ThemeOwnerKind = 'clips' | 'thumbnail';

/** What the model is made from. */
export interface ThemeView {
  /** The themes shown, one for each clip (the thumbnail's own for the thumbnail). */
  readonly themes: readonly Readonly<ComponentTheme>[];
  /** The items at least one of them is drawn from. */
  readonly used: ReadonlySet<ThemeItemId>;
  /** What is known of the letters each theme is drawn with, in the order of `themes`. */
  readonly letters: readonly LetterFacts[];
  readonly owner: ThemeOwnerKind;
}

/** One item as the section shows it. */
export interface ThemeRowModel {
  readonly item: ThemeItem;
  /** The value they share; null when they differ. */
  readonly value: ThemeItemValue | null;
  /** The value differs from the built-in theme it started from in at least one theme. */
  readonly edited: boolean;
  /** Some theme has a value of the item's own, which emptying the field takes away. */
  readonly own: boolean;
  /** Something the style draws is read from it: the row can be changed. */
  readonly used: boolean;
  /** The label of the row that has to be set first, for a row that is greyed only for that. */
  readonly waitsFor?: string;
}

/** Why a row is greyed out. */
export function unusedTip(view: Pick<ThemeView, 'themes' | 'owner'>): string {
  if (view.owner === 'thumbnail') return 'This thumbnail’s style does not use it.';
  return view.themes.length > 1
    ? 'No selected clip’s style uses it.'
    : 'This clip’s style does not use it.';
}

/** What a row says when its value differs between the clips shown. */
export const MIXED_TIP = 'The selected clips differ: setting a value sets it for all of them';

/** What all of `values` are, or null when they differ. */
function shared<T>(values: readonly T[]): T | null {
  const first = values[0];
  return first !== undefined && values.every((value) => value === first) ? first : null;
}

/** The value of `item` in every theme, or null when they differ. */
export function sharedValue(
  themes: readonly Readonly<ComponentTheme>[],
  item: Readonly<ThemeItem>,
): ThemeItemValue | null {
  return shared(themes.map((theme) => themeItemValue(theme, item)));
}

/** What `item` is drawn with in each theme, its own value or what stands for none. */
function shownValues(
  view: Pick<ThemeView, 'themes' | 'letters'>,
  item: Readonly<ThemeItem>,
): ThemeItemValue[] {
  return view.themes.map((theme, at) => letterItemShown(theme, view.letters[at]!, item));
}

/** The value the row of `item` shows; null when the themes differ. */
export const rowValue = (
  view: Pick<ThemeView, 'themes' | 'letters'>,
  item: Readonly<ThemeItem>,
): ThemeItemValue | null => shared(shownValues(view, item));

/** Whether some theme draws a width above 0 by one of `items`. */
export const someEdge = (
  view: Pick<ThemeView, 'themes' | 'letters'>,
  items: readonly ThemeItem[],
): boolean =>
  items.some((item) =>
    shownValues(view, item).some((value) => typeof value === 'number' && value > 0),
  );

/** Whether some letters or lines shown take the surface colour for an edge the themes set. */
function surfaceEdges(view: ThemeView): boolean {
  return view.themes.some((theme, at) => {
    const { groups, lineEdges } = view.letters[at]!;
    const { outline = 0, outlineColour } = theme.text;
    return (
      (lineEdges === true && outline > 0 && outlineColour === undefined) ||
      [...groups].some((group) => {
        const { width = 0, colour } = groupOutline(theme, group);
        return width > 0 && colour === undefined;
      })
    );
  });
}

/** The ids of the items edited in each theme. */
function editedIn(themes: readonly Readonly<ComponentTheme>[]): Set<string> {
  const edited = new Set<string>();
  for (const theme of themes) for (const item of editedThemeItems(theme)) edited.add(item.id);
  return edited;
}

/** The model of every item of the list, in the order of the list. */
export function themeRows(view: ThemeView): Map<string, ThemeRowModel> {
  const edited = editedIn(view.themes);
  return new Map(
    THEME_ITEMS.map((item) => {
      const used =
        view.used.has(item.id as ThemeItemId) || (item.id === 'surface' && surfaceEdges(view));
      const waitsFor = used ? unsetAbove(view, item) : undefined;
      return [
        item.id,
        {
          item,
          value: rowValue(view, item),
          edited: edited.has(item.id),
          own: view.themes.some((theme) => themeItemValue(theme, item) !== AUTO_ITEM),
          used: used && waitsFor === undefined,
          ...(waitsFor === undefined ? {} : { waitsFor }),
        },
      ];
    }),
  );
}

/**
 * For a detail of another row: that row's label while none of the themes has it set above 0. The
 * outline colour waits for a width that is drawn, the style's own or a group's; the rows of the
 * shadow wait for a strength of the theme's own.
 */
function unsetAbove(view: ThemeView, item: Readonly<ThemeItem>): string | undefined {
  if (item.under === undefined) return undefined;
  const set =
    item.under === 'textShadow'
      ? view.themes.some((theme) => (theme.text.shadowOpacity ?? 0) > 0)
      : someEdge(view, themeResetItems(item.under).items);
  return set ? undefined : themeItemOf(item.under)!.label;
}

/** What the themes are based on, as the section says it. */
export type BaseModel =
  | { readonly kind: 'builtin'; readonly id: BuiltinThemeId; readonly label: string }
  /** The themes are based on different themes. */
  | { readonly kind: 'mixed'; readonly label: 'Mixed' }
  /** The theme is based on one that is not built in (a file made by hand). */
  | { readonly kind: 'other'; readonly label: 'Other' };

/** The built-in themes the section offers in `Based on`, in order. */
export const BASE_CHOICES: readonly { readonly value: BuiltinThemeId; readonly label: string }[] =
  BUILTIN_THEME_IDS.map((id) => ({ value: id, label: BUILTIN_THEME_NAMES[id] }));

/** What `view`'s themes are based on. */
export function baseModel(themes: readonly Readonly<ComponentTheme>[]): BaseModel {
  const first = themes[0]?.baseId;
  if (first === undefined || themes.some((theme) => theme.baseId !== first)) {
    return { kind: 'mixed', label: 'Mixed' };
  }
  return isBuiltinThemeId(first)
    ? { kind: 'builtin', id: first, label: BUILTIN_THEME_NAMES[first] }
    : { kind: 'other', label: 'Other' };
}

/** The heading of the section: what it says and what its parts do. */
export interface HeadModel {
  readonly base: BaseModel;
  /** Something is edited: the name is in the colour of an edited label and the reset is on. */
  readonly edited: boolean;
  /** The accessible name of the fold button. */
  readonly ariaLabel: string;
  /** The tooltip of the name. */
  readonly nameTip: string;
  /** The accent they share; null when they differ. */
  readonly accent: string | null;
  /** The style draws from the accent: the swatch can be used. */
  readonly accentUsed: boolean;
  readonly accentTip: string;
  readonly resetTip: string;
  readonly resetDisabled: boolean;
}

/** Whether `theme` has anything edited: an item that differs, or a part no row shows. */
function hasEdits(theme: Readonly<ComponentTheme>): boolean {
  return baseThemeOf(theme) !== undefined && !isThemeUnedited(theme);
}

/** The name the tips use for the theme the themes started from. */
export function baseNameOf(themes: readonly Readonly<ComponentTheme>[]): string {
  const base = baseModel(themes);
  return base.kind === 'builtin' ? base.label : 'the theme it is based on';
}

/** The tip of a row's reset: what the item goes back to (one built-in theme, or each clip's own). */
export function backTip(themes: readonly Readonly<ComponentTheme>[]): string {
  const base = baseModel(themes);
  return base.kind === 'builtin' ? `Back to ${base.label}’s` : 'Back to each clip’s built-in value';
}

/** The heading's model. */
export function headModel(view: ThemeView): HeadModel {
  const base = baseModel(view.themes);
  const edited = view.themes.some(hasEdits);
  const spoken =
    base.kind === 'mixed'
      ? 'different themes'
      : base.kind === 'other'
        ? 'another theme'
        : base.label;
  const accentItem = THEME_ITEMS.find((item) => item.id === 'accent')!;
  const accent = sharedValue(view.themes, accentItem) as string | null;
  const accentUsed = view.used.has('accent');
  const name = baseNameOf(view.themes);
  return {
    base,
    edited,
    ariaLabel: `Theme, based on ${spoken}${edited ? ', edited' : ''}`,
    nameTip:
      base.kind === 'mixed'
        ? 'The selected clips are based on different themes'
        : base.kind === 'other'
          ? 'Based on a theme that is not built in'
          : `Based on ${base.label}${edited ? ', edited' : ''}`,
    accent,
    accentUsed,
    accentTip: `Theme accent · ${accentUsed ? (accent ?? 'Mixed') : unusedTip(view)}`,
    resetTip: edited
      ? view.themes.length > 1
        ? 'Reset each clip’s theme to the one it is based on'
        : `Reset the theme to ${name}`
      : `Same as ${name}`,
    resetDisabled: !edited,
  };
}
