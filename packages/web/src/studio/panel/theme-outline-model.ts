/**
 * What the outline rows of the Theme section say: the groups of letters that were changed, what
 * each reset puts back, and which letters take black or white for a colour nobody chose.
 */

import {
  OUTLINE_GROUPS,
  automaticOutlineColour,
  themeItemOf,
  themeItemValue,
  AUTO_ITEM,
} from '@ord/core';
import type { ComponentTheme, OutlineGroup, ThemeItem, ThemeItemValue } from '@ord/core';
import { rowValue } from './theme-model.ts';
import type { ThemeView } from './theme-model.ts';

export const WIDTH = themeItemOf('textOutline')!;
export const COLOUR = themeItemOf('textOutlineColour')!;

export const widthOf = (group: OutlineGroup): ThemeItem => themeItemOf(`textOutline.${group}`)!;
export const colourOf = (group: OutlineGroup): ThemeItem =>
  themeItemOf(`textOutlineColour.${group}`)!;

export const GROUP_NAMES: Readonly<Record<OutlineGroup, string>> = {
  text: 'Text',
  accent: 'Accent',
  muted: 'Muted',
  others: 'Others',
};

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
    .map((group) => `${GROUP_NAMES[group]} ${say(rowValue(view, of(group)))}`)
    .join(', ');
}

const colourText = (value: ThemeItemValue | null): string =>
  value === null ? 'Mixed' : String(value);

/** The names of the letters that take black, and white, where no colour is chosen for them. */
function contrasted(view: ThemeView): string {
  const taken = new Map<string, Set<string>>();
  view.themes.forEach((theme, at) => {
    const { groups, inks, own } = view.outlines[at]!;
    const { surface } = theme.colours;
    if (theme.text.outlineColour !== undefined) return;
    for (const group of groups) {
      const set = theme.text.outlineGroups?.[group];
      const width = set?.width ?? theme.text.outline ?? own;
      if (width === 0 || set?.colour !== undefined) continue;
      const letters =
        group === 'others' ? inks : [group === 'accent' ? theme.accent : theme.colours[group]];
      for (const ink of letters) {
        const colour = automaticOutlineColour(surface, [ink]);
        if (colour === surface) continue;
        const name = colour === '#000000' ? 'black' : 'white';
        const names = taken.get(name) ?? new Set();
        taken.set(name, names.add(group === 'others' ? 'some other' : GROUP_NAMES[group]));
      }
    }
  });
  return [...taken]
    .map(([colour, names]) => `${[...names].join(' and ')} letters take ${colour}`)
    .join(', ');
}

export interface OutlineModel {
  /** A group has a width or a colour of its own: the arrow says so while the groups are folded. */
  readonly inside: boolean;
  /** A group has a width, and a colour, of its own: the row above can put them back. */
  readonly widthInside: boolean;
  readonly colourInside: boolean;
  readonly widthTip: string;
  readonly widthBack: string;
  /** Empty for nothing to say. */
  readonly colourTip: string;
  readonly colourBack: string;
  readonly groupBack: string;
}

export function outlineModel(view: ThemeView): OutlineModel {
  const widths = changed(view, widthOf, percent);
  const colours = changed(view, colourOf, colourText);
  const own = view.outlines.every((facts) => facts.own === view.outlines[0]!.own)
    ? percent(view.outlines[0]?.own ?? 0)
    : 'each clip’s own';
  const surfaces = new Set(view.themes.map((theme) => theme.colours.surface));
  const surface = surfaces.size === 1 ? [...surfaces][0]! : 'each clip’s own';
  const above = rowValue(view, WIDTH);
  const note = contrasted(view);
  const blank = 'with every colour of letters';
  return {
    inside: widths !== '' || colours !== '',
    widthInside: widths !== '',
    colourInside: colours !== '',
    widthTip: [widths, colours].filter(Boolean).join(', ') || WIDTH_TIP,
    widthBack: `Back to ${own}, ${blank}`,
    colourTip: [colours, note].filter(Boolean).join('. '),
    colourBack: `Back to ${surface}, ${blank}`,
    groupBack:
      above === null ? 'Back to each clip’s own' : `Back to ${percent(above)} and the colour above`,
  };
}
