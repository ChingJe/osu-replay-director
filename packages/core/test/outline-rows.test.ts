// What the outline rows show of every built-in style, against the frames that are drawn.
import { describe, expect, it } from 'vitest';
import { isRedundantLetterItem } from '../src/edit/clip-letters.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { letterItemShown } from '../src/style-packs/letter-defaults.ts';
import { drawnTexts, ofPlay } from '../src/style-packs/letter-frames.ts';
import type { DrawnText } from '../src/style-packs/letter-frames.ts';
import { canOutline, letterFactsOf, styleTexts } from '../src/style-packs/letter-reads.ts';
import { packStyleDefinition } from '../src/style-packs/pack-style.ts';
import { AFTER_BREAK, TIME } from '../src/style-packs/sample-play.ts';
import { manifestOf } from '../src/style-packs/theme-reads.ts';
import { createStyleRegistry } from '../src/styles/registry.ts';
import type { StyleDefinition } from '../src/styles/registry.ts';
import { themeItemOf, withThemeItem } from '../src/theme/theme-items.ts';
import type { ThemeItemId } from '../src/theme/theme-items.ts';
import { BUILTIN_THEMES, isBuiltinThemeId } from '../src/theme/theme.ts';
import type { ComponentTheme, OutlineGroup } from '../src/theme/theme.ts';
import { element, scene } from './edit-fixtures.ts';
import { packWith } from './style-pack-run-fixtures.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';
import type { LookId } from '../src/theme/looks.ts';

const OUTLINED = BUILTIN_STYLES.styles.filter(canOutline);

/** The theme a built-in style is drawn for, by the family in its id. */
function themeOf({ id }: StyleDefinition): ComponentTheme {
  const family = id.split('.')[1]!.split('-')[0]!;
  return isBuiltinThemeId(family)
    ? BUILTIN_THEMES[themeIdOfLook(family as LookId)]
    : BUILTIN_THEMES.classic;
}

const hex = ({ r, g, b }: { r: number; g: number; b: number }): string =>
  `#${[r, g, b].map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')}`;

/** The edge on the largest letters of `texts` that have one, as a row would show it. */
function widest(texts: readonly DrawnText[]) {
  const [text] = texts
    .filter((one) => (one.outline?.width ?? 0) > 0)
    .sort((a, b) => b.size - a.size);
  if (text === undefined) return null;
  const percent = Math.round((100 * text.outline!.width) / text.size);
  return {
    share: Math.min(12, Math.max(1, percent)) / 100,
    colour: hex(text.outline!.colour),
  };
}

/** What the two rows of `group` (of all letters without one) show under `theme`. */
function rows(style: StyleDefinition, theme: ComponentTheme, group?: OutlineGroup) {
  const facts = letterFactsOf(style, {}, theme);
  const suffix = group === undefined ? '' : `.${group}`;
  const shown = (item: string) =>
    letterItemShown(theme, facts, themeItemOf(`${item}${suffix}` as ThemeItemId)!);
  return { groups: facts.groups, width: shown('textOutline'), colour: shown('textOutlineColour') };
}

const of = (texts: readonly DrawnText[], group: OutlineGroup) =>
  texts.filter((text) => text.group === group);

/**
 * The texts whose edge follows what is set, each with `share` of its height as its width, or the
 * least an edge is drawn with.
 */
function followers(texts: readonly DrawnText[], share: number): DrawnText[] {
  const following = texts.filter((text) => !text.kept);
  for (const { outline, size } of following) {
    const least = outline!.width > share * size + 1e-6 && outline!.width < 2;
    if (!least) expect(outline!.width).toBeCloseTo(share * size, 6);
  }
  return following;
}

/**
 * The styles with edges under their lines and no letters, which show a width all the same, with
 * the colour of those edges.
 */
const LINES_ALONE: Readonly<Record<string, string>> = {
  'builtin:health.visor': '#03120f',
  'builtin:health.visor-vertical': '#03120f',
  'builtin:strainGraph.visor-vertical': '#03120f',
  'builtin:health.hairline-vertical': '#000000',
  'builtin:strainGraph.hairline-vertical': '#000000',
};

describe('the outline rows of every built-in style', () => {
  it('show the edge the style draws while nothing is set', () => {
    for (const style of OUTLINED) {
      const theme = themeOf(style);
      const texts = styleTexts(style, {}, theme);
      const all = widest(texts);
      const top = rows(style, theme);
      const lines = LINES_ALONE[style.id];
      expect([style.id, top.width, top.colour]).toEqual([
        style.id,
        all?.share ?? (lines === undefined ? 0 : 0.02),
        all?.colour ?? lines ?? theme.colours.surface,
      ]);
      for (const group of top.groups) {
        const edge = widest(of(texts, group));
        const row = rows(style, theme, group);
        expect([style.id, group, row.width, row.colour]).toEqual([
          style.id,
          group,
          edge?.share ?? 0,
          edge?.colour ?? theme.colours.surface,
        ]);
      }
    }
  });

  it('show the edge that is drawn once the width of every letter is set', () => {
    for (const style of OUTLINED) {
      const theme = withThemeItem(themeOf(style), 'textOutline', 0.08);
      const following = followers(styleTexts(style, {}, theme), 0.08);
      const top = rows(style, theme);
      expect(top.width).toBe(0.08);
      expect([style.id, top.colour]).toEqual([style.id, theme.colours.surface]);
      for (const group of top.groups) {
        const row = rows(style, theme, group);
        expect(row.width).toBe(0.08);
        const edge = widest(of(following, group));
        if (edge !== null) {
          expect([style.id, group, row.colour]).toEqual([style.id, group, edge.colour]);
        }
      }
    }
  });

  it('show the edge of a group that has a width of its own, the others as they were', () => {
    for (const style of OUTLINED) {
      const unset = themeOf(style);
      const before = styleTexts(style, {}, unset);
      for (const group of rows(style, unset).groups) {
        const theme = withThemeItem(unset, `textOutline.${group}`, 0.02);
        const texts = styleTexts(style, {}, theme);
        const following = followers(of(texts, group), 0.02);
        const row = rows(style, theme, group);
        expect(row.width).toBe(0.02);
        const edge = widest(following);
        if (edge !== null) {
          expect([style.id, group, row.colour]).toEqual([style.id, group, edge.colour]);
        }
        const others = (all: readonly DrawnText[]) =>
          all.filter((text) => text.group !== group).map((text) => text.outline);
        expect([style.id, group, others(texts)]).toEqual([style.id, group, others(before)]);
      }
    }
  });

  it('keep a picked surface colour where some letters take another', () => {
    const style = BUILTIN_STYLES.get('builtin:results.riso')!;
    const theme = withThemeItem(themeOf(style), 'textOutline', 0.04);
    const { surface } = theme.colours;
    expect(rows(style, theme).colour).toBe(surface);
    expect(styleTexts(style, {}, theme).some((t) => hex(t.outline!.colour) !== surface)).toBe(true);
    const clip = scene('a', 0, 1000, { scene: 'results', styleId: style.id, theme });
    const item = themeItemOf('textOutlineColour')!;
    expect(isRedundantLetterItem(clip, BUILTIN_STYLES, item, surface, 'horizontal')).toBe(false);
  });

  it('keep each letter’s group and edge while the animations of a break run', () => {
    const events = { ...AFTER_BREAK.events, 'combo.increase': [{ time: TIME, data: {} }] };
    for (const style of OUTLINED) {
      const manifest = manifestOf(style)!;
      if (manifest.scene !== undefined) continue;
      const theme = withThemeItem(themeOf(style), 'textOutline', 0.08);
      for (const after of [0, 60, 150, 300, 550]) {
        const at = (happened: Parameters<typeof ofPlay>[2]) =>
          drawnTexts(manifest, {}, theme, [ofPlay(AFTER_BREAK.values, TIME + after, happened)]).map(
            ({ group, size, outline }) => [group, size, outline && hex(outline.colour)],
          );
        expect([style.id, after, at(events)]).toEqual([style.id, after, at({})]);
      }
    }
  });
});

describe('writing what a row shows', () => {
  it('stores a width of 0 for an edge no moment of the made-up play has', () => {
    const style = packStyleDefinition(
      packWith({
        formatVersion: 5,
        root: [
          { type: 'text', text: 'x', visible: 'kiai', outline: { width: 1, colour: '#000000' } },
        ],
      }),
      [],
      'f'.repeat(64),
    );
    const clip = element('a', 'score', 0, 1000, { styleId: style.id, theme: BUILTIN_THEMES.arc });
    expect(rows(style, BUILTIN_THEMES.arc).width).toBe(0);
    const item = themeItemOf('textOutline')!;
    expect(isRedundantLetterItem(clip, createStyleRegistry([style]), item, 0, 'horizontal')).toBe(
      false,
    );
  });

  const pack = (size: number, colour = '#ffffff') =>
    packStyleDefinition(
      packWith({
        formatVersion: 5,
        root: [{ type: 'text', text: 'x', size, colour, outline: { width: 1, colour: '#000000' } }],
      }),
      [],
      'f'.repeat(64),
    );
  const redundant = (
    style: StyleDefinition,
    item: ThemeItemId,
    value: number | string,
    theme: ComponentTheme = BUILTIN_THEMES.arc,
  ) =>
    isRedundantLetterItem(
      element('a', 'score', 0, 1000, { styleId: style.id, theme }),
      createStyleRegistry([style]),
      themeItemOf(item)!,
      value,
      'horizontal',
    );

  it('stores nothing only where the picture is the same without it', () => {
    const layered = 'linear-gradient(90deg, #ffffff, #c0c0c0)';
    // A set width takes the surface for its colour: the same edge only over a black surface.
    const black = withThemeItem(BUILTIN_THEMES.arc, 'surface', '#000000');
    // 4 % of letters of 25 is the pack's own 1 px; 3 % of letters of 40 is 1.2 px.
    expect(redundant(pack(25, layered), 'textOutline', 0.04, black)).toBe(true);
    expect(redundant(pack(40, layered), 'textOutline', 0.03, black)).toBe(false);
    expect(redundant(pack(25, layered), 'textOutline', 0.04)).toBe(false);
    // Over plain letters a width the theme sets is one picture with them, so their shadow moves.
    expect(redundant(pack(25), 'textOutline', 0.04, black)).toBe(false);
    expect(redundant(pack(25, layered), 'textOutlineColour', '#000000')).toBe(true);
    expect(redundant(pack(25), 'textOutlineColour', '#000000')).toBe(false);
    expect(redundant(pack(25), 'textOutlineColour', BUILTIN_THEMES.arc.colours.surface)).toBe(
      false,
    );
  });
});
