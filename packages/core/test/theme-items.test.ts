// The items of a component theme and the pure functions that change them: what each item takes,
// how a number is stored, which items are edited, and that a change shares no object with the
// theme it came from or with a built-in theme.
import { describe, expect, it } from 'vitest';
import { firstProblem } from '../src/field-checks.ts';
import {
  BUILTIN_THEMES,
  BUILTIN_THEME_IDS,
  CLASSIC_THEME,
  checkComponentTheme,
} from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import {
  AUTO_ITEM,
  THEME_ITEMS,
  baseThemeOf,
  editedThemeItems,
  isThemeUnedited,
  themeItemOf,
  themeItemProblem,
  themeItemSamples,
  themeItemValue,
  withBuiltinTheme,
  withThemeItem,
  withThemeItemReset,
  withThemeReset,
} from '../src/index.ts';
import type { ThemeItem, ThemeItemId, ThemeItemSection, ThemeItemValue } from '../src/index.ts';
import { ThemeItemError } from '../src/theme/theme-items.ts';

const ITEM_IDS: readonly ThemeItemId[] = [
  'accent',
  'text',
  'muted',
  'surface',
  'surfaceAlpha',
  'border',
  'borderAlpha',
  'judgement.great',
  'judgement.ok',
  'judgement.meh',
  'judgement.miss',
  'fonts.display',
  'fonts.body',
  'fonts.numbers',
  'textOutline',
  'textOutlineColour',
  'textOutline.text',
  'textOutlineColour.text',
  'textOutline.accent',
  'textOutlineColour.accent',
  'textOutline.muted',
  'textOutlineColour.muted',
  'textOutline.others',
  'textOutlineColour.others',
  'textShadow',
  'shadowDistance',
  'shadowBlur',
  'shadowAngle',
  'shadowColour',
  'letterSpacing',
  'uppercaseLabels',
  'plate',
  'card.plate',
  'card.radius',
];

const item = (id: ThemeItemId): ThemeItem => themeItemOf(id)!;

/** Every object inside `value`, itself included. */
function objectsIn(value: unknown): object[] {
  if (typeof value !== 'object' || value === null) return [];
  return [value, ...Object.values(value).flatMap(objectsIn)];
}

describe('the items of a theme', () => {
  it('are the thirty-four that have something drawn from them, without motion and the card shadow', () => {
    expect(THEME_ITEMS.map((entry) => entry.id)).toEqual(ITEM_IDS);
    const paths = THEME_ITEMS.map((entry) => entry.path.join('.'));
    expect(new Set(paths).size).toBe(paths.length);
    const stoodFor = THEME_ITEMS.flatMap((entry) => (entry.also ? [entry.also.join('.')] : []));
    expect(paths).not.toContain('card.shadow');
    expect(paths.some((path) => path.startsWith('motion'))).toBe(false);
    // Every other field of a theme is an item's.
    const fields = (value: object, prefix: string): string[] =>
      Object.entries(value).flatMap(([key, field]) =>
        typeof field === 'object' && field !== null
          ? fields(field, `${prefix}${key}.`)
          : [`${prefix}${key}`],
      );
    const rest = fields(CLASSIC_THEME, '').filter(
      (path) => !paths.includes(path) && !stoodFor.includes(path) && path !== 'baseId',
    );
    expect(rest).toEqual(['card.shadow', 'motion.enterMs', 'motion.stagger', 'motion.easing']);
  });

  it('read the value at their path', () => {
    const arc = BUILTIN_THEMES.arc;
    expect(themeItemValue(arc, item('accent'))).toBe('#4aa3df');
    expect(themeItemValue(arc, item('judgement.miss'))).toBe('#ff6b6b');
    expect(themeItemValue(arc, item('fonts.numbers'))).toBe('nunito');
    expect(themeItemValue(arc, item('textShadow'))).toBe(AUTO_ITEM);
    expect(themeItemValue(arc, item('card.radius'))).toBe(4);
    expect(themeItemValue(BUILTIN_THEMES.hairline, item('plate'))).toBe('none');
  });
});

describe('where the items are listed', () => {
  it('is in one of three sections, each with its items together', () => {
    const sections: readonly ThemeItemSection[] = ['colours', 'type', 'plates'];
    expect(THEME_ITEMS.map((entry) => entry.section)).toEqual(
      sections.flatMap((section) =>
        THEME_ITEMS.filter((e) => e.section === section).map(() => section),
      ),
    );
    const value: ThemeItemValue = themeItemValue(CLASSIC_THEME, item('accent'));
    expect(value).toBe('#7cc4ff');
  });
});

describe('what an item takes', () => {
  const REFUSED: Readonly<Record<ThemeItemId, readonly unknown[]>> = {
    accent: ['pink', '#FF5FA2', '#fff', '#12345g', 12, null, ''],
    text: ['text', '#FFFFFF'],
    muted: ['#12345', 'rgb(0,0,0)'],
    surface: ['#1234567'],
    surfaceAlpha: [-0.01, 1.01, 2, Number.NaN, Number.POSITIVE_INFINITY, '0.5', null],
    border: ['black'],
    borderAlpha: [-1, 1.5],
    'judgement.great': ['green'],
    'judgement.ok': ['#ABCDEF'],
    'judgement.meh': [0xffee00],
    'judgement.miss': [undefined],
    'fonts.display': ['comic-sans', 'Inter', 'display', ''],
    'fonts.body': ['arial', null],
    'fonts.numbers': ['nunito ', 1],
    letterSpacing: [-0.11, 0.51, 1, -1, Number.NaN],
    uppercaseLabels: ['true', 1, 0, null],
    textOutline: [-0.01, 0.13, '0.05', null],
    textOutlineColour: ['ink', '#FFFFFF', 1],
    'textOutline.text': [-0.01, 0.13, '0.05', null],
    'textOutlineColour.text': ['ink', '#FFFFFF', 1],
    'textOutline.accent': [0.2],
    'textOutlineColour.accent': ['accent'],
    'textOutline.muted': [Number.NaN],
    'textOutlineColour.muted': [null],
    'textOutline.others': [true],
    'textOutlineColour.others': ['#fff'],
    textShadow: [-0.5, 1.2],
    shadowDistance: [-0.01, 0.26, '0.08'],
    shadowBlur: [-0.01, 0.41, null],
    shadowAngle: [-1, 360, '45', Number.NaN],
    shadowColour: ['black', '#FFFFFF', 1],
    plate: ['dashed', 'Solid', true],
    'card.plate': ['filled', 0],
    'card.radius': [-1, 64.5, 65, 100, Number.NaN],
  };

  it('is refused when it is outside the range or the choices of the item', () => {
    for (const id of ITEM_IDS) {
      expect(REFUSED[id].length, id).toBeGreaterThan(0);
      for (const value of REFUSED[id]) {
        expect(themeItemProblem(item(id), value), `${id} ${String(value)}`).not.toBeNull();
        expect(() => withThemeItem(CLASSIC_THEME, id, value), `${id} ${String(value)}`).toThrow(
          ThemeItemError,
        );
      }
    }
  });

  it('is taken at the ends of its range, and what is taken is a theme the check accepts', () => {
    const TAKEN: readonly [ThemeItemId, unknown][] = [
      ['accent', '#000000'],
      ['surfaceAlpha', 0],
      ['surfaceAlpha', 1],
      ['borderAlpha', 1],
      ['letterSpacing', -0.1],
      ['letterSpacing', 0.5],
      ['textShadow', 1],
      ['shadowDistance', 0.25],
      ['shadowBlur', 0.4],
      ['shadowAngle', 0],
      ['shadowAngle', 359],
      ['shadowColour', '#000000'],
      ['card.radius', 0],
      ['card.radius', 64],
      ['fonts.display', 'newsreader'],
      ['plate', 'none'],
      ['card.plate', 'outline'],
      ['uppercaseLabels', true],
    ];
    for (const [id, value] of TAKEN) {
      const theme = withThemeItem(CLASSIC_THEME, id, value);
      expect(themeItemValue(theme, item(id)), id).toBe(value);
      expect(firstProblem(() => checkComponentTheme(theme, 'theme'))).toBeNull();
    }
  });

  it('has samples that every item takes and that differ from the current value', () => {
    for (const entry of THEME_ITEMS) {
      const current = themeItemValue(CLASSIC_THEME, entry);
      const samples = themeItemSamples(entry, current);
      expect(samples.length, entry.id).toBeGreaterThan(0);
      for (const sample of samples) {
        expect(sample).not.toBe(current);
        expect(themeItemProblem(entry, sample), `${entry.id} ${String(sample)}`).toBeNull();
      }
    }
  });
});

describe('how a value is stored', () => {
  it('writes a percentage as the whole number divided by 100, not with the error of a product', () => {
    for (let whole = 0; whole <= 100; whole++) {
      for (const id of ['surfaceAlpha', 'borderAlpha', 'textShadow'] as const) {
        // The whole number over 100, and the same as a product, which often is a hair off.
        for (const typed of [whole / 100, whole * 0.01]) {
          const stored = themeItemValue(withThemeItem(CLASSIC_THEME, id, typed), item(id));
          expect(stored, `${id} ${whole}`).toBe(whole / 100);
        }
      }
    }
    expect(withThemeItem(CLASSIC_THEME, 'surfaceAlpha', 7 / 100).colours.surfaceAlpha).toBe(0.07);
    // A value a hair off 0.07, as arithmetic leaves them, is not what is kept.
    expect(0.1 * 0.7).not.toBe(0.07);
    expect(withThemeItem(CLASSIC_THEME, 'surfaceAlpha', 0.1 * 0.7).colours.surfaceAlpha).toBe(0.07);
  });

  it('writes the letter spacing to a hundredth and the corners to a whole pixel', () => {
    for (let hundredths = -10; hundredths <= 50; hundredths++) {
      const stored = withThemeItem(CLASSIC_THEME, 'letterSpacing', hundredths * 0.01).text
        .letterSpacing;
      expect(stored, `${hundredths}`).toBe(hundredths / 100);
    }
    expect(withThemeItem(CLASSIC_THEME, 'letterSpacing', 0.1349).text.letterSpacing).toBe(0.13);
    expect(withThemeItem(CLASSIC_THEME, 'card.radius', 12.4).card.radius).toBe(12);
    expect(withThemeItem(CLASSIC_THEME, 'card.radius', 12.6).card.radius).toBe(13);
  });

  it('leaves the other items alone', () => {
    for (const entry of THEME_ITEMS) {
      const sample = themeItemSamples(entry, themeItemValue(CLASSIC_THEME, entry))[0]!;
      const next = withThemeItem(CLASSIC_THEME, entry, sample);
      expect(themeItemValue(next, entry), entry.id).toBe(sample);
      for (const other of THEME_ITEMS.filter((candidate) => candidate !== entry)) {
        expect(themeItemValue(next, other), `${entry.id} → ${other.id}`).toBe(
          themeItemValue(CLASSIC_THEME, other),
        );
      }
      expect(next.motion).toEqual(CLASSIC_THEME.motion);
      expect(next.card.shadow).toBe(CLASSIC_THEME.card.shadow);
      expect(next.baseId).toBe('classic');
    }
  });
});

describe('a theme that is changed', () => {
  it('shares no object, at any layer, with the theme it came from or with a built-in theme', () => {
    const own = withBuiltinTheme('arc');
    for (const entry of THEME_ITEMS) {
      const next = withThemeItem(
        own,
        entry,
        themeItemSamples(entry, themeItemValue(own, entry))[0],
      );
      const before = new Set(objectsIn(own));
      const builtin = new Set(BUILTIN_THEME_IDS.flatMap((id) => objectsIn(BUILTIN_THEMES[id])));
      for (const layer of objectsIn(next)) {
        expect(before.has(layer), entry.id).toBe(false);
        expect(builtin.has(layer), entry.id).toBe(false);
      }
      // The theme it came from is as it was.
      expect(own).toEqual(BUILTIN_THEMES.arc);
    }
  });

  it('is not frozen, whichever theme it came from, so that it can be kept as the clip’s own', () => {
    expect(Object.isFrozen(withBuiltinTheme('classic'))).toBe(false);
    expect(Object.isFrozen(withBuiltinTheme('classic').colours.judgement)).toBe(false);
  });
});

describe('which items are edited', () => {
  it('is none for a built-in theme as it is, and the theme is unedited', () => {
    for (const id of BUILTIN_THEME_IDS) {
      const theme = withBuiltinTheme(id);
      expect(editedThemeItems(theme), id).toEqual([]);
      expect(isThemeUnedited(theme), id).toBe(true);
      expect(baseThemeOf(theme), id).toBe(BUILTIN_THEMES[id]);
    }
  });

  it('is the item that was changed, and only it', () => {
    for (const entry of THEME_ITEMS) {
      const sample = themeItemSamples(entry, themeItemValue(BUILTIN_THEMES.block, entry))[0];
      const theme = withThemeItem(BUILTIN_THEMES.block, entry, sample);
      expect(editedThemeItems(theme).map((edited) => edited.id)).toEqual([entry.id]);
      expect(isThemeUnedited(theme), entry.id).toBe(false);
    }
  });

  it('counts an item that was put back as not edited', () => {
    const edited = withThemeItem(BUILTIN_THEMES.arc, 'text', '#123456');
    const back = withThemeItem(edited, 'text', BUILTIN_THEMES.arc.colours.text);
    expect(editedThemeItems(back)).toEqual([]);
    expect(isThemeUnedited(back)).toBe(true);
  });

  it('counts the accent of the settings, which is not the built-in classic one, as edited', () => {
    const theme = withThemeItem(CLASSIC_THEME, 'accent', '#ff66aa');
    expect(editedThemeItems(theme).map((edited) => edited.id)).toEqual(['accent']);
    expect(isThemeUnedited(theme)).toBe(false);
  });

  it('is unedited only when the parts no row shows are the built-in values too', () => {
    const motion = withBuiltinTheme('arc');
    motion.motion = { ...motion.motion, enterMs: 900 };
    const shadow = withBuiltinTheme('arc');
    shadow.card = { ...shadow.card, shadow: 0.5 };
    for (const theme of [motion, shadow]) {
      expect(editedThemeItems(theme)).toEqual([]);
      expect(isThemeUnedited(theme)).toBe(false);
    }
  });

  it('is nothing to compare for a theme that names no built-in theme: none edited, never unedited', () => {
    const other: ComponentTheme = { ...withBuiltinTheme('arc'), baseId: 'my-own' };
    expect(baseThemeOf(other)).toBeUndefined();
    expect(editedThemeItems({ ...other, accent: '#000000' })).toEqual([]);
    expect(isThemeUnedited(other)).toBe(false);
    expect(isThemeUnedited({ ...withBuiltinTheme('arc'), baseId: 'toString' })).toBe(false);
  });

  it('does not depend on the order the fields of a theme were written in', () => {
    const reversed = Object.fromEntries(
      Object.entries(withBuiltinTheme('hairline')).reverse(),
    ) as unknown as ComponentTheme;
    expect(isThemeUnedited(reversed)).toBe(true);
  });
});

describe('putting back the built-in values', () => {
  it('writes one item back to the value of the theme the clip started from', () => {
    let theme = withBuiltinTheme('hairline');
    theme = withThemeItem(theme, 'card.radius', 20);
    theme = withThemeItem(theme, 'text', '#000000');
    const back = withThemeItemReset(theme, item('card.radius'));
    expect(back.card.radius).toBe(BUILTIN_THEMES.hairline.card.radius);
    expect(back.colours.text).toBe('#000000');
    expect(back.baseId).toBe('hairline');
    expect(back).not.toBe(theme);
  });

  it('writes the whole theme back, the parts without a row too', () => {
    const theme = withThemeItem(withBuiltinTheme('block'), 'accent', '#000000');
    theme.motion = { ...theme.motion, stagger: 2 };
    const back = withThemeReset(theme);
    expect(back).toEqual(BUILTIN_THEMES.block);
    expect(back).not.toBe(BUILTIN_THEMES.block);
    expect(back.motion).not.toBe(BUILTIN_THEMES.block.motion);
  });

  it('is refused for a theme that names no built-in theme', () => {
    const other: ComponentTheme = { ...withBuiltinTheme('arc'), baseId: 'my-own' };
    expect(() => withThemeItemReset(other, item('text'))).toThrow(ThemeItemError);
    expect(() => withThemeReset(other)).toThrow(ThemeItemError);
  });
});
