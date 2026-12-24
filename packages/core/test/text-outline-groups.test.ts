// The outline by the colour of the letters: which group a text of a pack falls into, and what of
// the group, the whole outline and the style's own it is drawn with.
import { describe, expect, it } from 'vitest';
import type { TextFrame } from '../src/style-packs/run/frame-types.ts';
import { paramValues } from '../src/style-packs/run/param-values.ts';
import { themeValues } from '../src/style-packs/run/theme-values.ts';
import { withThemeItem } from '../src/theme/theme-items.ts';
import type { ThemeItemId } from '../src/theme/theme-items.ts';
import { ARC_THEME } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { frameOf, only, packWith, playData } from './style-pack-run-fixtures.ts';

type Json = Record<string, unknown>;

function themed(...items: readonly (readonly [ThemeItemId, unknown])[]): ComponentTheme {
  return items.reduce<ComponentTheme>(
    (theme, [item, value]) => withThemeItem(theme, item, value),
    ARC_THEME,
  );
}

/** A text of 50 px of a third party's pack under `theme`. */
function text(node: Json, theme: ComponentTheme, params: readonly Json[] = []): TextFrame {
  const manifest = packWith({
    formatVersion: 5,
    params,
    root: [{ type: 'text', text: 'abcd', size: 50, ...node }],
  });
  const input = {
    theme: Object.fromEntries(themeValues(theme)),
    params: Object.fromEntries(paramValues(manifest, {}, theme)),
  };
  return only(frameOf(manifest, input), 'text');
}

const hex = ({ r, g, b }: { r: number; g: number; b: number }): string =>
  `#${[r, g, b].map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')}`;

/** The width and colour of the outline of `node`; null for none. */
function edge(node: Json, theme: ComponentTheme, params: readonly Json[] = []) {
  const { outline } = text(node, theme, params);
  return outline === undefined ? null : [outline.width, hex(outline.colour)];
}

/** Every group with a width of its own, so that a width tells the group. */
const TOLD = themed(
  ['textOutline', 0.1],
  ['textOutline.text', 0.02],
  ['textOutline.accent', 0.04],
  ['textOutline.muted', 0.06],
  ['textOutline.others', 0.08],
);
const GROUP_OF: Readonly<Record<number, string>> = {
  1: 'text',
  2: 'accent',
  3: 'muted',
  4: 'others',
  5: 'all',
};

const group = (node: Json, theme = TOLD, params: readonly Json[] = []): string =>
  GROUP_OF[text(node, theme, params).outline!.width]!;

describe('the group of a text', () => {
  it('is the colour of the theme the style draws it in', () => {
    expect(group({ colour: 'theme.text' })).toBe('text');
    expect(group({ colour: 'theme.accent' })).toBe('accent');
    for (const colour of ['theme.muted', 'theme.soft', 'theme.faint']) {
      expect(group({ colour }), colour).toBe('muted');
    }
    for (const colour of ['#ffffff', ARC_THEME.colours.text, 'theme.judgement.miss']) {
      expect(group({ colour }), colour).toBe('others');
    }
  });

  it('stays with an opacity, and a grey between text and muted is muted', () => {
    expect(group({ colour: 'alpha(theme.accent, 0.5)' })).toBe('accent');
    expect(group({ colour: 'mix(theme.text, theme.muted, 0.5)' })).toBe('muted');
    expect(group({ colour: 'mix(theme.text, theme.accent, 0.5)' })).toBe('others');
    expect(group({ colour: 'mix(theme.accent, #ffffff, 0.5)' })).toBe('others');
    expect(group({ colour: 'linear-gradient(90, theme.accent, theme.text)' })).toBe('others');
  });

  it('is not told by the hex code: an accent of the text’s colour is still the accent', () => {
    const same = withThemeItem(TOLD, 'accent', TOLD.colours.text);
    expect(group({ colour: 'theme.accent' }, same)).toBe('accent');
    expect(group({ colour: 'theme.text' }, same)).toBe('text');
  });

  it('is found through an option that holds the role, and through a group and a variable', () => {
    const option = (value: string) => [
      { key: 'ink', kind: 'colour', label: 'Ink', default: value },
    ];
    expect(group({ colour: 'var(--ink)' }, TOLD, option('accent'))).toBe('accent');
    expect(group({ colour: 'var(--ink)' }, TOLD, option('muted'))).toBe('muted');
    expect(group({ colour: 'var(--ink)' }, TOLD, option(ARC_THEME.accent))).toBe('others');
  });

  it('is the tint’s for white letters under a tint, and others under any other tint', () => {
    expect(group({ colour: '#ffffff', tint: 'theme.accent' })).toBe('accent');
    expect(group({ colour: 'theme.muted', tint: '#ffffff' })).toBe('muted');
    expect(group({ colour: 'theme.text', tint: 'theme.accent' })).toBe('others');
    expect(group({ colour: '#ffffff', tint: '#ff0000' })).toBe('others');
  });
});

/** A text of `node` under a break that flashes it from the Miss colour back to its own. */
function flashed(node: Json, time: number, theme: ComponentTheme, wrapped = false): TextFrame {
  const flash = { keyframes: 'flash', on: 'combo.break', duration: '600ms', easing: 'linear' };
  const letters = { type: 'text', text: 'abcd', size: 50, ...node };
  const manifest = packWith({
    formatVersion: 5,
    keyframes: {
      flash: {
        '0%': { colour: 'theme.judgement.miss', tint: '#ff0000' },
        '100%': { colour: 'theme.accent', tint: '#ffffff' },
      },
    },
    root: wrapped
      ? [
          {
            type: 'group',
            animations: [flash],
            colour: node.colour,
            children: [{ type: 'text', text: 'abcd', size: 50 }],
          },
        ]
      : [{ ...letters, animations: [flash] }],
  });
  const play = playData({ 'combo.break': [{ time: 0, data: {} }] });
  const [top] = frameOf(manifest, { theme: Object.fromEntries(themeValues(theme)), play, time });
  return (top!.type === 'group' ? top!.children[0] : top) as TextFrame;
}

describe('a text whose colour is animated', () => {
  const only2 = themed(['textOutline.accent', 0.04]);
  const everyLetter = themed(['textOutline', 0.04]);

  it('keeps the group and the edge of its own colour all the way', () => {
    for (const node of [{ colour: 'theme.accent' }, { colour: '#ffffff', tint: 'theme.accent' }]) {
      for (const wrapped of [false, true]) {
        const edges = [0, 100, 300, 599, 700].map((time) => {
          const { outline } = flashed(node, time, only2, wrapped && !('tint' in node));
          return outline === undefined ? null : [outline.width, hex(outline.colour)];
        });
        expect(edges, JSON.stringify([node, wrapped])).toEqual(
          Array.from({ length: 5 }, () => [2, ARC_THEME.colours.surface]),
        );
      }
    }
  });

  it('fades its edge with the opacity the animation gives its letters', () => {
    const fade = { keyframes: 'fade', on: 'combo.break', duration: '600ms', easing: 'linear' };
    const manifest = packWith({
      formatVersion: 5,
      keyframes: { fade: { '0%': { colour: '#ffffff00' }, '100%': { colour: '#ffffff' } } },
      root: [{ type: 'text', text: 'abcd', size: 50, animations: [fade] }],
    });
    const theme = Object.fromEntries(themeValues(everyLetter));
    const play = playData({ 'combo.break': [{ time: 0, data: {} }] });
    const [frame] = frameOf(manifest, { theme, play, time: 300 });
    const { colour, outline } = frame as TextFrame;
    expect(colour.a).toBeCloseTo(0.5, 2);
    expect(outline!.colour.a).toBe(colour.a);
  });

  it('takes the colour of its edge from its own colour, not from the flash', () => {
    const dark = themed(['textOutline', 0.1], ['accent', '#101418']);
    expect(hex(flashed({ colour: 'theme.accent' }, 0, dark).outline!.colour)).toBe('#ffffff');
  });
});

describe('what a group is drawn with', () => {
  const accent = { colour: 'theme.accent' };

  it('is its own, else the row above, each of the two on its own', () => {
    const whole = [
      ['textOutline', 0.1],
      ['textOutlineColour', '#102030'],
    ] as const;
    expect(edge(accent, themed(...whole, ['textOutline.accent', 0.04]))).toEqual([2, '#102030']);
    expect(edge(accent, themed(...whole, ['textOutlineColour.accent', '#405060']))).toEqual([
      5,
      '#405060',
    ]);
    expect(edge({}, themed(...whole, ['textOutline.accent', 0.04]))).toEqual([5, '#102030']);
  });

  it('stays when the row above is 0, and 0 of its own takes the edge off it alone', () => {
    const only = themed(['textOutline', 0], ['textOutline.accent', 0.04]);
    expect(edge(accent, only)).toEqual([2, expect.any(String)]);
    expect(edge({ outline: { width: 3, colour: '#ff0000' } }, only)).toBeNull();
    const without = themed(['textOutline', 0.1], ['textOutline.accent', 0]);
    expect(edge(accent, without)).toBeNull();
    expect(edge({}, without)![0]).toBe(5);
  });

  it('keeps the style’s own where neither sets a width', () => {
    const own = { width: 3, colour: 'alpha(#ff0000, 0.5)' };
    const theme = themed(['textOutline.text', 0.04]);
    expect(edge({ ...accent, outline: own }, theme)).toEqual([3, '#ff0000']);
    expect(edge(accent, theme)).toBeNull();
  });

  it('recolours the style’s own edge for a colour without a width', () => {
    const own = { width: 3, colour: 'alpha(#ff0000, 0.5)' };
    for (const item of ['textOutlineColour', 'textOutlineColour.accent'] as const) {
      const theme = themed([item, '#102030']);
      const outline = text({ ...accent, outline: own }, theme).outline!;
      expect([outline.width, hex(outline.colour), outline.colour.a], item).toEqual([
        3,
        '#102030',
        0.5,
      ]);
      expect(outline.joined).toBe(true);
      expect(edge(accent, theme), item).toBeNull();
      expect(edge({ ...accent, outline: own, onChip: true }, theme)).toEqual([3, '#ff0000']);
    }
  });

  it('takes black or white for its automatic colour by its own letters', () => {
    const dark = themed(['textOutline', 0.1], ['accent', '#101418']);
    expect(edge(accent, dark)).toEqual([5, '#ffffff']);
    expect(edge({}, dark)![1]).toBe(ARC_THEME.colours.surface);
  });
});
