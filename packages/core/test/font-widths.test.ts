// The font widths read from the shipped font files (`test-support/font-widths.ts`): the letters of
// each font are as wide as the font says (known advances of the files), the weight changes the
// widths of a variable font, and the measurer built on them sees the fonts differ.
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { fontWidths } from '../../../test-support/font-widths.ts';
import { FONT_IDS } from '../src/theme/theme.ts';
import type { FontId } from '../src/theme/theme.ts';

describe('the widths of the shipped fonts', () => {
  it('are read for every letter of the basic Latin range, positive and under two sizes', () => {
    for (const font of FONT_IDS) {
      const widths = fontWidths(font, 400);
      for (let code = 0x20; code < 0x7f; code++) {
        const advance = widths.advance(String.fromCharCode(code));
        expect(advance, `${font} ${String.fromCharCode(code)}`).toBeGreaterThan(0);
        expect(advance).toBeLessThan(2);
      }
    }
  });

  it('are those of the files: the width of a space and of the letters W and i, per 1000 units', () => {
    // Values of the files' `hmtx`, per 1000 units of the em, rounded.
    const known: [string, string, number][] = [
      ['inter', 'i', 0.2],
      ['inter', 'W', 0.97],
      ['outfit', 'W', 0.98],
      ['nunito', 'W', 1.1],
    ];
    for (const [font, letter, approx] of known) {
      expect(fontWidths(font as 'inter', 400).advance(letter), `${font} ${letter}`).toBeCloseTo(
        approx,
        1,
      );
    }
  });

  it('differ from one font to the next: no two fonts are as wide as each other for a sentence', () => {
    const sentence = 'Beatmap leaderboard 12,345,678 ACCURACY 99.87%';
    const widths = FONT_IDS.map((font) => {
      const measure = fontWidths(font, 400);
      return [...sentence].reduce((sum, c) => sum + measure.advance(c), 0);
    });
    expect(new Set(widths.map((width) => width.toFixed(3))).size).toBe(FONT_IDS.length);
  });

  it('change with the weight: wider in the variable fonts, another in the fonts with a file for each weight', () => {
    const sentence = 'Beatmap leaderboard 12,345,678 ACCURACY';
    const width = (font: FontId, weight: number) => {
      const measure = fontWidths(font, weight);
      return [...sentence].reduce((sum, c) => sum + measure.advance(c), 0);
    };
    for (const font of ['inter', 'outfit', 'nunito'] as const) {
      expect(width(font, 800), font).toBeGreaterThan(width(font, 400));
    }
    expect(width('saira-semi-condensed', 800)).not.toBe(width('saira-semi-condensed', 400));
  });

  it('give a letter outside the font the width of an n, and an upright and an italic face of Newsreader', () => {
    const widths = fontWidths('inter', 400);
    expect(widths.advance('\u{1F600}')).toBe(widths.advance('n'));
    expect(fontWidths('newsreader', 400, true).advance('a')).not.toBe(
      fontWidths('newsreader', 400).advance('a'),
    );
  });

  it('have an ascent, a descent and a capital height that are a share of the size', () => {
    for (const font of FONT_IDS) {
      const widths = fontWidths(font, 400);
      expect(widths.ascent, font).toBeGreaterThan(0.5);
      expect(widths.descent, font).toBeGreaterThan(0.1);
      expect(widths.capHeight, font).toBeGreaterThan(0.5);
      expect(widths.capHeight, font).toBeLessThan(0.9);
    }
  });
});

describe('the measurer of the shipped fonts', () => {
  const run = (text: string, font: string, extra: object = {}) => ({
    text,
    font,
    size: 20,
    weight: 400,
    letterSpacing: 0,
    tabular: false,
    shadowDistance: 0,
    ...extra,
  });
  const fonts = { display: 'newsreader', body: 'inter', numbers: 'saira-semi-condensed' } as const;

  it('measures a role as the font the theme names for it', () => {
    const measurer = fontMeasurer(fonts);
    const width = (font: string) => measurer.measure(run('Sample Name', font)).width;
    expect(width('display')).toBe(width('newsreader'));
    expect(width('body')).toBe(width('inter'));
    expect(width('numbers')).toBe(width('saira-semi-condensed'));
    expect(width('display')).not.toBe(width('body'));
  });

  it('adds the letter spacing to every letter, the shadow distance once, and wraps at spaces', () => {
    const measurer = fontMeasurer(fonts);
    const plain = measurer.measure(run('abc def', 'body')).width;
    expect(measurer.measure(run('abc def', 'body', { letterSpacing: 2 })).width).toBeCloseTo(
      plain + 14,
      6,
    );
    expect(measurer.measure(run('abc def', 'body', { shadowDistance: 3 })).width).toBeCloseTo(
      plain + 3,
      6,
    );
    const wrapped = measurer.measure(run('abc def', 'body', { wrapWidth: plain - 1 }));
    expect(wrapped.lines).toHaveLength(2);
  });
});

describe('the optical size of the shipped fonts', () => {
  const width = (font: FontId, size?: number) => {
    const measure = fontWidths(font, 400, false, size);
    return [...'Beatmap leaderboard 12,345'].reduce((sum, c) => sum + measure.advance(c), 0);
  };

  it('narrows Inter at a large size, as the browser sets its optical size to the text size', () => {
    expect(width('inter', 100)).toBeLessThan(width('inter') * 0.97);
    expect(width('inter', 14)).toBeCloseTo(width('inter'), 6);
    // Beyond the axis the optical size stays at its end.
    expect(width('inter', 400)).toBeCloseTo(width('inter', 32), 6);
  });

  it('widens Newsreader at a large size, set by the size of the text too', () => {
    expect(width('newsreader', 100)).toBeGreaterThan(width('newsreader') * 1.03);
  });

  it('leaves a font without the axis as wide at any size', () => {
    expect(width('nunito', 100)).toBe(width('nunito'));
    expect(width('outfit', 20)).toBe(width('outfit'));
  });
});
