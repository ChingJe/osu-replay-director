import { describe, expect, expectTypeOf, it } from 'vitest';
import { createBackdrop } from '../src/ui/backdrop.ts';
import type { Backdrop } from '../src/ui/backdrop.ts';
import { starColor, starTextColor } from '../src/render/star-colors.ts';
import { THEME_TOKENS } from '../src/ui/themes.ts';
import {
  APPEARANCE_ATTRIBUTES,
  BACKDROP_LIMITS,
  DEFAULT_BACKDROP,
  THEME_IDS,
} from '../src/prefs/appearance-prefs.ts';
import type { BackdropSettings } from '../src/prefs/appearance-prefs.ts';
import tokensCss from '../src/ui/tokens.css?raw';

describe('theme contract', () => {
  it('names each token once', () => {
    const names = THEME_TOKENS.map((token) => token.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^--[a-z0-9-]+$/);
  });

  it('lists as existing only tokens that tokens.css defines', () => {
    for (const token of THEME_TOKENS) {
      if (token.kind === 'existing') expect(tokensCss, token.name).toContain(`${token.name}:`);
    }
  });

  it('gives every theme a backdrop within the limits', () => {
    expect(Object.keys(DEFAULT_BACKDROP)).toEqual([...THEME_IDS]);
    for (const theme of THEME_IDS) {
      const { blur, dim } = DEFAULT_BACKDROP[theme];
      expect(blur).toBeGreaterThanOrEqual(BACKDROP_LIMITS.blur.min);
      expect(blur).toBeLessThanOrEqual(BACKDROP_LIMITS.blur.max);
      expect(dim).toBeGreaterThanOrEqual(BACKDROP_LIMITS.dim.min);
      expect(dim).toBeLessThanOrEqual(BACKDROP_LIMITS.dim.max);
    }
  });

  it('selects on data attributes of the root', () => {
    for (const attribute of Object.values(APPEARANCE_ATTRIBUTES)) {
      expect(attribute).toMatch(/^data-[a-z-]+$/);
    }
  });
});

describe('theme helpers for the screens', () => {
  it('have fixed signatures', () => {
    expectTypeOf(starColor).toEqualTypeOf<(stars: number) => string>();
    expectTypeOf(starTextColor).toEqualTypeOf<(stars: number) => string>();
    expectTypeOf(createBackdrop).toEqualTypeOf<
      (host: HTMLElement, settings: BackdropSettings) => Backdrop
    >();
  });
});
