/** The theme's names as a style pack reads them, and the two tones the cards mix from its text colours. */
import { describe, expect, it } from 'vitest';
import { THEME_INFO } from '../src/style-packs/catalogue.ts';
import { themeTones, themeValues } from '../src/style-packs/run/theme-values.ts';
import { colourOfNumber, mixRgb } from '../src/style-packs/run/values.ts';
import { CLASSIC_THEME, DIRECTOR_THEME } from '../src/theme/theme.ts';

describe('colours as 0xrrggbb numbers', () => {
  it('mix channel by channel, each channel rounded', () => {
    expect(mixRgb(0x000000, 0xffffff, 0.5)).toBe(0x808080);
    expect(mixRgb(0xff0000, 0x0000ff, 0)).toBe(0xff0000);
    expect(mixRgb(0xff0000, 0x0000ff, 1)).toBe(0x0000ff);
    expect(mixRgb(0x102030, 0x405060, 0.25)).toBe(0x1c2c3c);
  });

  it('become opaque colours', () => {
    expect(colourOfNumber(0x1a2b3c)).toEqual({ kind: 'colour', r: 0x1a, g: 0x2b, b: 0x3c, a: 1 });
  });
});

describe('the tones of a theme', () => {
  it('keep the two the classic cards were designed with', () => {
    expect(themeTones(CLASSIC_THEME)).toEqual({ soft: 0xd5dae4, faint: 0x8e96a7 });
  });

  it('are mixed from the text and muted colours of any other theme, each channel rounded', () => {
    // text #ededf0 and muted #93939d: 40 % of the way from text to muted; muted 18 % of the way to black.
    const { soft, faint } = themeTones(DIRECTOR_THEME);
    const mix = (from: number, to: number, t: number): number => Math.round(from + (to - from) * t);
    expect(soft).toBe(
      (mix(0xed, 0x93, 0.4) << 16) | (mix(0xed, 0x93, 0.4) << 8) | mix(0xf0, 0x9d, 0.4),
    );
    expect(faint).toBe((mix(0x93, 0, 0.18) << 16) | (mix(0x93, 0, 0.18) << 8) | mix(0x9d, 0, 0.18));
  });
});

describe('the values of a theme', () => {
  it('are exactly the names the catalogue lists, and no others', () => {
    for (const theme of [CLASSIC_THEME, DIRECTOR_THEME]) {
      expect([...themeValues(theme).keys()].sort()).toEqual(Object.keys(THEME_INFO).sort());
    }
  });

  it('give the tones as colours and how the theme draws a card', () => {
    const values = themeValues(CLASSIC_THEME);
    expect(values.get('theme.soft')).toEqual({ kind: 'colour', r: 0xd5, g: 0xda, b: 0xe4, a: 1 });
    expect(values.get('theme.faint')).toEqual({ kind: 'colour', r: 0x8e, g: 0x96, b: 0xa7, a: 1 });
    expect(values.get('theme.card.plate')).toBe(CLASSIC_THEME.card.plate);
    expect(values.get('theme.card.radius')).toBe(CLASSIC_THEME.card.radius);
  });
});
