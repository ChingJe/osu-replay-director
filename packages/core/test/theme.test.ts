import { describe, expect, it } from 'vitest';
import { firstProblem } from '../src/field-checks.ts';
import { SETS } from '../src/style-packs/builtin/sets/index.ts';
import {
  CLASSIC_THEME,
  DIRECTOR_THEME,
  checkComponentTheme,
  isColourValue,
} from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';

function check(value: unknown): string | null {
  return firstProblem(() => checkComponentTheme(value, 'theme'));
}

function edited(edit: (theme: ComponentTheme & Record<string, unknown>) => void): unknown {
  const theme = structuredClone(CLASSIC_THEME) as ComponentTheme & Record<string, unknown>;
  edit(theme);
  return theme;
}

describe('component themes', () => {
  it('accepts every built-in theme, each named by its id', () => {
    const themes = [
      ['classic', CLASSIC_THEME] as const,
      ['director', DIRECTOR_THEME] as const,
      ...SETS.map((tokens) => [themeIdOfLook(tokens.id), tokens.theme] as const),
    ];
    for (const [id, theme] of themes) {
      expect(check(theme)).toBeNull();
      expect(theme.baseId).toBe(id);
    }
  });

  it('rejects wrong or extra fields at their path', () => {
    expect(check(edited((t) => (t.accent = '#ABCDEF')))).toBe(
      'theme.accent must be a colour #rrggbb in lower case',
    );
    expect(check(edited((t) => (t.extra = 1)))).toMatch(/^theme must be an object with the fields/);
    expect(check(edited((t) => (t.fonts.numbers = 'comic-sans' as never)))).toMatch(
      /^theme\.fonts\.numbers must be one of/,
    );
    expect(check(edited((t) => (t.colours.surfaceAlpha = 2)))).toBe(
      'theme.colours.surfaceAlpha must be a number from 0 to 1',
    );
    expect(check(edited((t) => (t.motion.stagger = Number.NaN)))).toMatch(/motion\.stagger/);
  });

  it('tells colour option values', () => {
    expect(isColourValue('accent')).toBe(true);
    expect(isColourValue('#00ff7f')).toBe(true);
    // A fixed colour may carry an opacity, in lower case.
    expect(isColourValue('#00ff7f9e')).toBe(true);
    expect(isColourValue('#00FF7F')).toBe(false);
    expect(isColourValue('#00ff7F9e')).toBe(false);
    expect(isColourValue('#00ff7f9')).toBe(false);
    expect(isColourValue('#00ff7f9e00')).toBe(false);
    expect(isColourValue('#0f7')).toBe(false);
    expect(isColourValue('red')).toBe(false);
    expect(isColourValue(0xffffff)).toBe(false);
  });
});
