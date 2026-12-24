/**
 * What the outline rows of the Theme section say: the groups of letters that were changed, what
 * each reset puts back, and which letters take black or white for a colour nobody chose.
 */

import {
  OUTLINE_GROUPS,
  OUTLINE_GROUP_NAMES,
  groupOutline,
  letterItemShown,
  themeItemOf,
  themeItemValue,
  themeResetItems,
  withThemeItem,
  AUTO_ITEM,
} from '@ord/core';
import type {
  ComponentTheme,
  OutlineGroup,
  ThemeItem,
  ThemeItemValue,
  ThemeResetTarget,
} from '@ord/core';
import { MIXED_TIP, rowValue } from './theme-model.ts';
import type { ThemeView } from './theme-model.ts';

export const WIDTH = themeItemOf('textOutline')!;
export const COLOUR = themeItemOf('textOutlineColour')!;

export const widthOf = (group: OutlineGroup): ThemeItem => themeItemOf(`textOutline.${group}`)!;
export const colourOf = (group: OutlineGroup): ThemeItem =>
  themeItemOf(`textOutlineColour.${group}`)!;

export const GROUP_TIPS: Readonly<Record<OutlineGroup, string>> = {
  text: 'Letters in Theme text',
  accent: 'Letters in Theme accent',
  muted: 'Letters in Theme muted',
  others: 'Letters in other colours: judgements, mods, grades',
};

const WIDTH_TIP = 'The edge around the letters, as a share of their height';

const percent = (value: ThemeItemValue | null): string =>
  value === null ? 'Mixed' : `${Math.round((value as number) * 100)} %`;

const stored = (theme: Readonly<ComponentTheme>, item: Readonly<ThemeItem>): boolean =>
  themeItemValue(theme, item) !== AUTO_ITEM;

/** The groups some theme has a value of its own for, each with what it shows. */
function changed(
  view: ThemeView,
  of: (group: OutlineGroup) => ThemeItem,
  say: (value: ThemeItemValue | null) => string,
): string {
  return OUTLINE_GROUPS.filter((group) => view.themes.some((theme) => stored(theme, of(group))))
    .map((group) => `${OUTLINE_GROUP_NAMES[group]} ${say(rowValue(view, of(group)))}`)
    .join(', ');
}

const colourText = (value: ThemeItemValue | null): string =>
  value === null ? 'Mixed' : String(value);

/** What `view` shows once the reset of `target` has taken its values off every theme. */
function after(view: ThemeView, target: ThemeResetTarget): ThemeView {
  const { items } = themeResetItems(target);
  const themes = view.themes.map((theme) =>
    items.reduce<ComponentTheme>((now, item) => withThemeItem(now, item, AUTO_ITEM), theme),
  );
  return { ...view, themes };
}

/** What the reset of the outline of `group` names: its width, and the colour it takes. */
function groupBack(view: ThemeView, group: OutlineGroup): string {
  const back = after(view, `outlineGroup.${group}`);
  const width = rowValue(back, widthOf(group));
  if (width === null) return 'Back to each clip’s own';
  const follows = back.themes.every((theme, at) => {
    const shown = (item: ThemeItem) => letterItemShown(theme, back.outlines[at]!, item);
    return shown(colourOf(group)) === shown(COLOUR);
  });
  const colour = follows ? 'the colour above' : (rowValue(back, colourOf(group)) ?? 'its own');
  return `Back to ${percent(width)} and ${String(colour)}`;
}

/** The names of the letters drawn black, and white, where no colour is chosen for them. */
function contrasted(view: ThemeView): string {
  const taken = new Map<string, Set<string>>();
  view.themes.forEach((theme, at) => {
    const { surface } = theme.colours;
    for (const [group, edge] of Object.entries(view.outlines[at]!.drawn)) {
      const { width, colour } = groupOutline(theme, group as OutlineGroup);
      if (!width || colour !== undefined || edge.colour === surface) continue;
      if (edge.colour !== '#000000' && edge.colour !== '#ffffff') continue;
      const name = edge.colour === '#000000' ? 'black' : 'white';
      const names = taken.get(name) ?? new Set();
      const letters =
        group === 'others' ? 'some other' : OUTLINE_GROUP_NAMES[group as OutlineGroup];
      taken.set(name, names.add(letters));
    }
  });
  return [...taken]
    .map(([colour, names]) => `${[...names].join(' and ')} letters take ${colour}`)
    .join(', ');
}

export interface OutlineModel {
  /** A group has a width or a colour of its own: the arrow says so while the groups are folded. */
  readonly inside: boolean;
  readonly widthTip: string;
  readonly widthBack: string;
  /** Empty for nothing to say. */
  readonly colourTip: string;
  readonly colourBack: string;
  readonly groupBack: Readonly<Record<OutlineGroup, string>>;
}

export function outlineModel(view: ThemeView): OutlineModel {
  const widths = changed(view, widthOf, percent);
  const colours = changed(view, colourOf, colourText);
  const width = rowValue(after(view, 'textOutline'), WIDTH);
  const colour = rowValue(after(view, 'textOutlineColour'), COLOUR);
  const note = contrasted(view);
  const differs = (item: Readonly<ThemeItem>): string =>
    rowValue(view, item) === null ? MIXED_TIP : '';
  const blank = 'with every colour of letters';
  return {
    inside: widths !== '' || colours !== '',
    widthTip:
      [differs(WIDTH), [widths, colours].filter(Boolean).join(', ')].filter(Boolean).join('. ') ||
      WIDTH_TIP,
    widthBack: `Back to ${width === null ? 'each clip’s own' : percent(width)}, ${blank}`,
    colourTip: [differs(COLOUR), colours, note].filter(Boolean).join('. '),
    colourBack: `Back to ${colour === null ? 'each clip’s own' : String(colour)}, ${blank}`,
    groupBack: {
      text: groupBack(view, 'text'),
      accent: groupBack(view, 'accent'),
      muted: groupBack(view, 'muted'),
      others: groupBack(view, 'others'),
    },
  };
}
