// The value the tip of a reset names is the one its row shows after the reset, for every built-in
// style that draws an edge of its own.
import { describe, expect, it } from 'vitest';
import {
  AUTO_ITEM,
  BUILTIN_THEMES,
  isBuiltinThemeId,
  themeResetItems,
  withThemeItem,
} from '@ord/core';
import type { ComponentTheme, OutlineGroup, ThemeResetTarget } from '@ord/core';
import { BUILTIN_STYLES } from '../../core/src/style-packs/builtin-styles.ts';
import { outlineFactsOf } from '../../core/src/style-packs/outline-reads.ts';
import type { StyleDefinition } from '../../core/src/styles/registry.ts';
import { rowValue } from '../src/studio/panel/theme-model.ts';
import type { ThemeView } from '../src/studio/panel/theme-model.ts';
import {
  COLOUR,
  WIDTH,
  colourOf,
  outlineModel,
  widthOf,
} from '../src/studio/panel/theme-outline-model.ts';

const viewOf = (style: StyleDefinition, theme: ComponentTheme): ThemeView => ({
  themes: [theme],
  used: new Set(),
  owner: 'clips',
  outlines: [outlineFactsOf(style, {}, theme)],
});

function themeOf({ id }: StyleDefinition): ComponentTheme {
  const family = id.split('.')[1]!.split('-')[0]!;
  return isBuiltinThemeId(family) ? BUILTIN_THEMES[family] : BUILTIN_THEMES.classic;
}

const EDGED = BUILTIN_STYLES.styles.filter(
  (style) => outlineFactsOf(style, {}, themeOf(style)).own.all !== null,
);

/** `theme` as it is after the reset of `target`. */
const reset = (theme: ComponentTheme, target: ThemeResetTarget): ComponentTheme =>
  themeResetItems(target).items.reduce((now, item) => withThemeItem(now, item, AUTO_ITEM), theme);

const percent = (share: unknown): string => `${Math.round((share as number) * 100)} %`;

/** The tips of `theme` against the rows after each reset. */
function check(style: StyleDefinition, theme: ComponentTheme, groups: Iterable<OutlineGroup>) {
  const tips = outlineModel(viewOf(style, theme));
  const rows = (target: ThemeResetTarget) => viewOf(style, reset(theme, target));
  const blank = 'with every colour of letters';
  expect([style.id, tips.widthBack]).toEqual([
    style.id,
    `Back to ${percent(rowValue(rows('textOutline'), WIDTH))}, ${blank}`,
  ]);
  expect([style.id, tips.colourBack]).toEqual([
    style.id,
    `Back to ${String(rowValue(rows('textOutlineColour'), COLOUR))}, ${blank}`,
  ]);
  for (const group of groups) {
    const back = rows(`outlineGroup.${group}`);
    const colour = rowValue(back, colourOf(group));
    const said = colour === rowValue(back, COLOUR) ? 'the colour above' : String(colour);
    expect([style.id, group, tips.groupBack[group]]).toEqual([
      style.id,
      group,
      `Back to ${percent(rowValue(back, widthOf(group)))} and ${said}`,
    ]);
  }
}

describe('the tips of the outline resets', () => {
  it('name the value each row shows once its reset is used', () => {
    expect(EDGED.length).toBeGreaterThan(20);
    for (const style of EDGED) {
      const base = themeOf(style);
      const { groups } = outlineFactsOf(style, {}, base);
      const coloured = withThemeItem(base, 'textOutlineColour', '#ff0000');
      check(style, coloured, []);
      check(style, withThemeItem(coloured, 'textOutline', 0.08), groups);
      for (const group of groups) {
        check(style, withThemeItem(base, `textOutline.${group}`, 0.02), [group]);
        const set = withThemeItem(base, `textOutlineColour.${group}`, '#00ff00');
        check(style, set, [group]);
        check(style, withThemeItem(set, 'textOutline', 0.08), [group]);
      }
    }
  });
});
