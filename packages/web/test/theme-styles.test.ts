/**
 * The theme stylesheet against the contract in `ui/themes.ts`: every theme block defines every
 * theme token and is its one source (theme B's also for a root without one), reduced motion
 * zeroes every duration whatever the theme, and each theme's text keeps WCAG AA contrast on its
 * surfaces.
 */
import { describe, expect, it } from 'vitest';
import { THEME_TOKENS } from '../src/ui/themes.ts';
import { THEME_IDS } from '../src/prefs/appearance-prefs.ts';
import type { ThemeId } from '../src/prefs/appearance-prefs.ts';
import { composite, contrast, parseColour } from './contrast.ts';
import type { Rgba } from './contrast.ts';
import tokensSource from '../src/ui/tokens.css?raw';
import themesSource from '../src/ui/themes.css?raw';

const withoutComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');
const tokensCss = withoutComments(tokensSource);
const themesCss = withoutComments(themesSource);

/** The custom properties declared in a block's body. */
function declarations(body: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const match of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    result.set(match[1]!, match[2]!.trim().replace(/\s+/g, ' '));
  }
  return result;
}

/** The body of the first rule whose selector is exactly `selector`. */
function block(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|[}\\s])${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  if (!match) throw new Error(`No rule for ${selector}`);
  return match[1]!;
}

const shared = declarations(block(tokensCss, ':root'));
const themeBlock = (theme: ThemeId): Map<string, string> =>
  declarations(block(themesCss, `:root[data-theme='${theme}']`));

/** A token's value under `theme`, with `var()` references resolved like the browser does. */
function resolve(theme: ThemeId, name: string, depth = 0): string {
  if (depth > 10) throw new Error(`Reference loop at ${name}`);
  const value = themeBlock(theme).get(name) ?? shared.get(name);
  if (value === undefined) throw new Error(`${name} is not defined`);
  return value.replace(/var\((--[a-z0-9-]+)\)/g, (_, ref: string) =>
    resolve(theme, ref, depth + 1),
  );
}

const colour = (theme: ThemeId, name: string): Rgba => parseColour(resolve(theme, name));

const SURFACES = [
  '--color-bg',
  '--color-field',
  '--color-surface-1',
  '--color-surface-2',
  '--color-surface-3',
  '--color-surface-4',
];
const TEXTS = [
  '--color-text',
  '--color-text-2',
  '--color-text-3',
  '--color-accent',
  '--color-accent-hover',
];
const FILLS = ['--color-accent-fill', '--color-accent-fill-hover', '--color-accent-fill-active'];
const WHITE: Rgba = [255, 255, 255, 1];
const BLACK: Rgba = [0, 0, 0, 1];

describe('the theme tokens', () => {
  it('are defined only in the theme blocks, not in tokens.css', () => {
    for (const token of THEME_TOKENS) expect(shared.has(token.name), token.name).toBe(false);
  });

  it("come from theme B's block on a root without a theme", () => {
    // :where() keeps it at no specificity, below the reduced-motion rule's `:root`.
    expect(themesCss).toMatch(
      /(?:^|\})\s*:where\(:root:not\(\[data-theme\]\)\),\s*:root\[data-theme='b'\]\s*\{/,
    );
  });

  it.each(THEME_IDS)('are all defined by theme %s, and nothing else is', (theme) => {
    const defined = themeBlock(theme);
    for (const token of THEME_TOKENS) expect(defined.has(token.name), token.name).toBe(true);
    const names = new Set<string>(THEME_TOKENS.map((token) => token.name));
    for (const name of defined.keys()) expect(names.has(name), name).toBe(true);
  });

  it('are all zero-length durations under reduced motion, out-ranking the themes', () => {
    const media = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?\})\s*\}/.exec(tokensCss);
    expect(media).not.toBeNull();
    const rule = /([^{]+)\{([^}]*)\}/.exec(media![1]!)!;
    const selectors = rule[1]!.split(',').map((selector) => selector.trim());
    expect(selectors).toContain(':root');
    // (0,3,0) beats a theme block's (0,2,0), wherever the theme sheet is loaded.
    expect(selectors).toContain(':root[data-theme][data-theme]');
    const zeroed = declarations(rule[2]!);
    const durations = new Set([
      ...[...shared.keys()].filter((name) => name.startsWith('--duration-')),
      ...THEME_TOKENS.map((token) => token.name).filter((name) => name.startsWith('--duration-')),
    ]);
    for (const name of durations) expect(zeroed.get(name), name).toBe('0ms');
  });
});

describe.each(THEME_IDS)('theme %s', (theme) => {
  it('keeps text at AA contrast on every surface', () => {
    for (const surface of SURFACES) {
      for (const text of TEXTS) {
        const ratio = contrast(colour(theme, text), colour(theme, surface));
        expect(ratio, `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('keeps text on the accent fills at AA contrast', () => {
    for (const fill of FILLS) {
      const ratio = contrast(colour(theme, '--color-text-on-fill'), colour(theme, fill));
      expect(ratio, fill).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps text at AA contrast on the selection and on hovered rows', () => {
    for (const surface of ['--color-surface-1', '--color-surface-2']) {
      const base = colour(theme, surface);
      const selected = composite(colour(theme, '--color-selection'), base);
      const hovered = composite(colour(theme, '--color-hover-layer'), base);
      for (const text of ['--color-text', '--color-text-2']) {
        expect(contrast(colour(theme, text), selected), `${text} selected`).toBeGreaterThanOrEqual(
          4.5,
        );
        expect(contrast(colour(theme, text), hovered), `${text} hovered`).toBeGreaterThanOrEqual(
          4.5,
        );
      }
    }
  });

  it('keeps text at AA contrast on glass, even over a pure white or black background', () => {
    for (const behind of [WHITE, BLACK]) {
      const glass = composite(colour(theme, '--color-glass'), behind);
      for (const text of TEXTS) {
        expect(contrast(colour(theme, text), glass), text).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('shows the keyboard focus at 3:1 against the page', () => {
    for (const surface of SURFACES) {
      const ratio = contrast(colour(theme, '--color-focus'), colour(theme, surface));
      expect(ratio, surface).toBeGreaterThanOrEqual(3);
    }
  });
});
