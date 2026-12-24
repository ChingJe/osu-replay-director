// A colour that a pack takes from the theme's text, accent or muted colour keeps that role through
// the evaluation, told apart by where it came from and not by its hex code, and only where the
// theme sets an outline by role: without it the colours are as they were.
import { describe, expect, it } from 'vitest';
import { paramValues } from '../src/style-packs/run/param-values.ts';
import { themeValues } from '../src/style-packs/run/theme-values.ts';
import { colourOfHex, mixColours, sameValue, withAlpha } from '../src/style-packs/run/values.ts';
import type { Colour, Value } from '../src/style-packs/run/values.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { withThemeItem } from '../src/theme/theme-items.ts';
import { packWith } from './style-pack-run-fixtures.ts';

const PLAIN = BUILTIN_THEMES.arc;
const BY_ROLE = withThemeItem(PLAIN, 'textOutline.accent', 0.02);

const colour = (theme: Readonly<ComponentTheme>, name: string): Colour =>
  themeValues(theme).get(name) as Colour;

const role = (value: Value | undefined): string | undefined => (value as Colour).role;

describe('the role of a theme’s colour', () => {
  it('is on the three colours and on the tones between text and muted', () => {
    const names = ['accent', 'text', 'muted', 'soft', 'faint'];
    expect(names.map((name) => colour(BY_ROLE, `theme.${name}`).role)).toEqual([
      'accent',
      'text',
      'muted',
      'muted',
      'muted',
    ]);
    for (const name of ['surface', 'surfaceSolid', 'border', 'judgement.miss']) {
      expect(colour(BY_ROLE, `theme.${name}`), name).not.toHaveProperty('role');
    }
  });

  it('is on nothing, not even as an empty field, while no outline is set by role', () => {
    const whole = withThemeItem(PLAIN, 'textOutline', 0.05);
    for (const theme of [PLAIN, whole]) {
      for (const [name, value] of themeValues(theme)) {
        if (typeof value === 'object' && value !== null) {
          expect(value, name).not.toHaveProperty('role');
        }
      }
    }
  });

  it('does not follow the hex code: an accent of the text’s colour is still the accent', () => {
    const same = withThemeItem(BY_ROLE, 'accent', BY_ROLE.colours.text);
    expect(sameValue(colour(same, 'theme.accent'), colour(same, 'theme.text'))).toBe(true);
    expect(colour(same, 'theme.accent').role).toBe('accent');
    expect(colour(same, 'theme.text').role).toBe('text');
  });

  it('stays with an opacity, and in a mix of text and muted it is muted', () => {
    const [text, muted, accent] = ['text', 'muted', 'accent'].map((name) =>
      colour(BY_ROLE, `theme.${name}`),
    ) as [Colour, Colour, Colour];
    const white = colourOfHex('#ffffff')!;
    expect(withAlpha(muted, 0.3).role).toBe('muted');
    expect(mixColours(text, muted, 0.4).role).toBe('muted');
    expect(mixColours(muted, text, 0.9).role).toBe('muted');
    expect(mixColours(accent, withAlpha(accent, 0), 0.5).role).toBe('accent');
    // The ends of a fade are the colour itself.
    expect(mixColours(accent, text, 0).role).toBe('accent');
    expect(mixColours(accent, text, 1).role).toBe('text');
    expect(mixColours(accent, text, 0.5)).not.toHaveProperty('role');
    expect(mixColours(text, white, 0.5)).not.toHaveProperty('role');
    expect(mixColours(white, white, 0.5)).not.toHaveProperty('role');
  });

  it('is what an option of a style holds when it names a role', () => {
    const manifest = packWith({
      params: ['accent', 'text', 'muted', 'surface', '#4aa3df'].map((value, at) => ({
        key: `c${at}`,
        kind: 'colour',
        label: `C${at}`,
        default: value,
      })),
      root: [{ type: 'rect', width: 1, height: 1, fill: 'var(--c0)' }],
    });
    const values = paramValues(manifest, {}, BY_ROLE);
    expect([0, 1, 2, 3, 4].map((at) => role(values.get(`c${at}`)))).toEqual([
      'accent',
      'text',
      'muted',
      undefined,
      undefined,
    ]);
    expect(role(paramValues(manifest, {}, PLAIN).get('c0'))).toBeUndefined();
  });
});
