/**
 * The theme stylesheet against the contract in `ui/themes.ts`: every theme block defines every
 * theme token in both modes and is its one source (theme B's also for a root without one),
 * reduced motion zeroes every duration whatever the theme, and each theme's text keeps WCAG AA
 * contrast on its surfaces, in the light and in the dark colours (a dark region of the light mode
 * shows the dark ones).
 */
import { describe, expect, it } from 'vitest';
import { THEME_TOKENS } from '../src/ui/themes.ts';
import { THEME_IDS } from '../src/prefs/appearance-prefs.ts';
import type { ThemeId } from '../src/prefs/appearance-prefs.ts';
import { composite, contrast, parseColour } from './contrast.ts';
import type { Rgba } from './contrast.ts';
import { lightDarkPairs, pickScheme } from './light-dark.ts';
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
const sharedLight = declarations(block(tokensCss, ":root[data-mode='light']"));
const themeBlock = (theme: ThemeId): Map<string, string> =>
  declarations(block(themesCss, `:root[data-theme='${theme}']`));
/** The tokens a theme declares again for the light mode (none for a theme that has no such rule). */
function themeLightBlock(theme: ThemeId): Map<string, string> {
  try {
    return declarations(block(themesCss, `:root[data-theme='${theme}'][data-mode='light']`));
  } catch {
    return new Map();
  }
}

/** The colours an element has: those of the mode the page shows, or a dark region's inside a light page. */
type Scheme = 'dark' | 'light';

/**
 * A token's value under `theme` for an element of colour scheme `scheme`, with `var()` and
 * `light-dark()` resolved like the browser does. Tokens that are declared again for the light
 * mode follow `mode`, the page's mode (they do so inside a dark region too).
 */
function resolve(
  theme: ThemeId,
  name: string,
  scheme: Scheme,
  mode: Scheme = scheme,
  depth = 0,
): string {
  if (depth > 10) throw new Error(`Reference loop at ${name}`);
  const keyed =
    mode === 'light' ? (themeLightBlock(theme).get(name) ?? sharedLight.get(name)) : undefined;
  const value = keyed ?? themeBlock(theme).get(name) ?? shared.get(name);
  if (value === undefined) throw new Error(`${name} is not defined`);
  const referenced = value.replace(/var\((--[a-z0-9-]+)\)/g, (_, ref: string) =>
    resolve(theme, ref, scheme, mode, depth + 1),
  );
  return pickScheme(referenced, scheme);
}

const colour = (theme: ThemeId, name: string, scheme: Scheme): Rgba =>
  parseColour(resolve(theme, name, scheme));

const SURFACES = [
  '--color-bg',
  '--color-field',
  '--color-surface-1',
  '--color-surface-2',
  '--color-surface-3',
  '--color-surface-4',
  // What floats (menus, tooltips, toasts, popovers) is read on this one.
  '--color-floating',
];
const TEXTS = [
  '--color-text',
  '--color-text-2',
  '--color-text-3',
  '--color-accent',
  '--color-accent-hover',
];
/** Colours that carry a meaning in text: statuses, judgements and the tag of a source. */
const MEANING_TEXTS = [
  '--color-danger',
  '--color-warning',
  '--color-success',
  '--color-info',
  '--color-judge-300',
  '--color-judge-100',
  '--color-judge-50',
  '--color-judge-miss',
  '--color-src-stable',
  '--color-src-lazer',
  '--color-src-imported',
  '--color-src-api',
];
const SOURCES = [
  '--color-src-stable',
  '--color-src-lazer',
  '--color-src-imported',
  '--color-src-api',
];
const FILLS = ['--color-accent-fill', '--color-accent-fill-hover', '--color-accent-fill-active'];
const DANGER_FILLS = [
  '--color-danger-fill',
  '--color-danger-fill-hover',
  '--color-danger-fill-active',
];
/** The fills of the badges of mods and grades, which carry dark text in both modes. */
const BADGE_FILLS = [
  '--color-mod-reduce',
  '--color-mod-hidden',
  '--color-mod-hardrock',
  '--color-mod-speed',
  '--color-mod-auto',
  '--color-grade-a',
  '--color-grade-b',
  '--color-grade-c',
  '--color-grade-d',
];
/** The fills of the timeline's clips. */
const CLIP_FILLS = [
  '--color-clip-bg',
  '--color-clip-element',
  '--color-clip-fail',
  '--color-clip-game',
  '--color-clip-media',
  '--color-clip-scene',
  '--color-clip-storyboard',
];
/** A status colour and the soft background it is read on. */
const SOFTS: readonly (readonly [string, string])[] = [
  ['--color-danger', '--color-danger-soft'],
  ['--color-warning', '--color-warning-soft'],
  ['--color-success', '--color-success-soft'],
  ['--color-info', '--color-info-soft'],
];
/** The colour tokens a theme gives one value for in both modes, on purpose. */
const SAME_IN_BOTH_MODES: Partial<Record<ThemeId, ReadonlySet<string>>> = {
  // The primary fill is deep enough for white text on light surfaces too.
  a: new Set(['--color-accent-fill']),
  // Rows and glass panels of these themes are plain surfaces, or nothing, in both modes.
  b: new Set(['--color-row']),
  c: new Set(['--color-row', '--shadow-panel']),
};
const WHITE: Rgba = [255, 255, 255, 1];
const BLACK: Rgba = [0, 0, 0, 1];

describe('the theme tokens', () => {
  it('are defined only in the theme blocks, not in tokens.css', () => {
    for (const token of THEME_TOKENS) {
      expect(shared.has(token.name), token.name).toBe(false);
      expect(sharedLight.has(token.name), token.name).toBe(false);
    }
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

  it.each(THEME_IDS)('have a dark and a light value in theme %s, each from one place', (theme) => {
    const light = themeLightBlock(theme);
    for (const token of THEME_TOKENS) {
      const value = themeBlock(theme).get(token.name)!;
      const pairs = lightDarkPairs(value);
      if (token.modes === 'both') {
        if (pairs.length === 0) {
          // Without a pair the value is the same in both modes: a reference to a token that has
          // a pair, or a value the theme lists as the same on purpose.
          const reference = /^var\(--[a-z0-9-]+\)$/.test(value);
          const listed = SAME_IN_BOTH_MODES[theme]?.has(token.name) ?? false;
          expect(reference || listed, `${token.name} has no light value: ${value}`).toBe(true);
        }
        // Both values in the one declaration, and no second source for the light mode.
        for (const [lightValue, darkValue] of pairs) {
          expect(lightValue, token.name).not.toBe('');
          expect(lightValue, `${token.name} has no light value of its own`).not.toBe(darkValue);
        }
        expect(light.has(token.name), `${token.name} has two light sources`).toBe(false);
      } else {
        expect(pairs, `${token.name} is not a colour`).toEqual([]);
        // A token with one value must not be declared again; a keyed one may be, in the light block.
        if (token.modes === 'same') expect(light.has(token.name), token.name).toBe(false);
      }
    }
    // What a theme lists as the same in both modes really is, and the light block holds keyed tokens only.
    for (const name of SAME_IN_BOTH_MODES[theme] ?? []) {
      expect(lightDarkPairs(themeBlock(theme).get(name) ?? ''), name).toEqual([]);
    }
    const keyed = new Set<string>(
      THEME_TOKENS.filter((token) => token.modes === 'keyed').map((token) => token.name),
    );
    for (const name of light.keys()) expect(keyed.has(name), name).toBe(true);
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

const THEMES_AND_SCHEMES = THEME_IDS.flatMap((theme) =>
  (['dark', 'light'] as const).map((scheme) => [theme, scheme] as const),
);

describe.each(THEMES_AND_SCHEMES)('theme %s, %s colours', (theme, scheme) => {
  const get = (name: string): Rgba => colour(theme, name, scheme);
  const ratio = (text: string, background: Rgba): number => contrast(get(text), background);
  /**
   * The surfaces these colours are read on: all six in the light colours. The dark colours
   * predate the check and are not to change, so `dark` stops at the first `darkCount` (the page
   * and the panels; the hovered and pressed surfaces above them carry no such text).
   */
  const reach = (darkCount: number): string[] =>
    scheme === 'light' ? SURFACES : SURFACES.slice(0, darkCount);

  it('keeps text at AA contrast on every surface', () => {
    for (const surface of SURFACES) {
      for (const text of TEXTS) {
        expect(ratio(text, get(surface)), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('keeps the colours of a meaning at AA contrast on the surfaces they are read on', () => {
    const low: string[] = [];
    for (const surface of reach(4)) {
      for (const text of MEANING_TEXTS) {
        const value = ratio(text, get(surface));
        if (value < 4.5) low.push(`${text} on ${surface}: ${value.toFixed(2)}`);
      }
    }
    expect(low).toEqual([]);
  });

  it('keeps the tag of a source at AA contrast on its own tint, over the surfaces', () => {
    const low: string[] = [];
    for (const surface of reach(4)) {
      for (const source of SOURCES) {
        const [r, g, b] = get(source);
        const tint = composite([r, g, b, 0.09], get(surface));
        const value = ratio(source, tint);
        if (value < 4.5) low.push(`${source} on ${surface}: ${value.toFixed(2)}`);
      }
    }
    expect(low).toEqual([]);
  });

  it('keeps the statuses at AA contrast on their soft backgrounds, over the surfaces', () => {
    const low: string[] = [];
    for (const surface of reach(3)) {
      for (const [text, soft] of SOFTS) {
        const value = ratio(text, composite(get(soft), get(surface)));
        if (value < 4.5) low.push(`${text} on ${soft} over ${surface}: ${value.toFixed(2)}`);
      }
    }
    expect(low).toEqual([]);
  });

  it('keeps text on the accent and danger fills at AA contrast', () => {
    for (const fill of [...FILLS, ...DANGER_FILLS]) {
      expect(ratio('--color-text-on-fill', get(fill)), fill).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps the text of the badges at AA contrast on their fills', () => {
    for (const fill of BADGE_FILLS) {
      expect(ratio('--color-text-on-light', get(fill)), fill).toBeGreaterThanOrEqual(4.5);
    }
    const pairs = [
      ['--color-mod-none-text', '--color-mod-none-bg'],
      ['--color-grade-s-text', '--color-grade-s'],
      ['--color-grade-s-text', '--color-grade-ss'],
      ['--color-grade-silver-text', '--color-grade-silver'],
      ['--color-mute-on-text', '--color-mute-on'],
      ['--color-solo-on-text', '--color-solo-on'],
    ] as const;
    for (const [text, fill] of pairs) {
      expect(ratio(text, get(fill)), `${text} on ${fill}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps the text of a clip at AA contrast on the kind's fill, selected or not", () => {
    const low: string[] = [];
    for (const fill of CLIP_FILLS) {
      const plain = ratio('--color-text', get(fill));
      if (plain < 4.5) low.push(`--color-text on ${fill}: ${plain.toFixed(2)}`);
      // Selected: the fill 84 % and the tint 16 % (timeline-clips.css), under the selected text.
      const [tr, tg, tb] = get('--color-clip-selected-tint');
      const selected = ratio(
        '--color-clip-selected-text',
        composite([tr, tg, tb, 0.16], get(fill)),
      );
      if (selected < 4.5) low.push(`selected ${fill}: ${selected.toFixed(2)}`);
    }
    expect(low).toEqual([]);
  });

  it('keeps text at AA contrast on the selection and on hovered rows', () => {
    for (const surface of ['--color-surface-1', '--color-surface-2', '--color-floating']) {
      const base = get(surface);
      const selected = composite(get('--color-selection'), base);
      const hovered = composite(get('--color-hover-layer'), base);
      for (const text of ['--color-text', '--color-text-2']) {
        expect(ratio(text, selected), `${text} selected`).toBeGreaterThanOrEqual(4.5);
        expect(ratio(text, hovered), `${text} hovered`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('keeps text at AA contrast on glass, even over a pure white or black background', () => {
    for (const behind of [WHITE, BLACK]) {
      const glass = composite(get('--color-glass'), behind);
      for (const text of TEXTS) {
        expect(ratio(text, glass), text).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('shows the keyboard focus at 3:1 against the page', () => {
    for (const surface of SURFACES) {
      expect(ratio('--color-focus', get(surface)), surface).toBeGreaterThanOrEqual(3);
    }
  });
});

describe.each(THEME_IDS)('theme %s, what floats', (theme) => {
  it('stands on the colour the highest surface has in the dark mode, and on the lightest one in the light mode', () => {
    // Dark is as it was before the token: menus, tooltips, toasts and popovers used the highest surface.
    expect(colour(theme, '--color-floating', 'dark')).toEqual(
      colour(theme, '--color-surface-4', 'dark'),
    );
    // Light: lifted off the page, never darker than a panel.
    const sum = (name: string): number => {
      const [r, g, b] = colour(theme, name, 'light');
      return r + g + b;
    };
    expect(sum('--color-floating')).toBeGreaterThanOrEqual(sum('--color-surface-2'));
    expect(sum('--color-floating')).toBeGreaterThan(sum('--color-bg'));
  });
});

describe.each(THEME_IDS)('theme %s, in the light mode', (theme) => {
  it('has its brightest surface on top, the page a step darker', () => {
    // The opposite of the dark mode, where a higher surface is lighter.
    const sum = (name: string): number => {
      const [r, g, b] = colour(theme, name, 'light');
      return r + g + b;
    };
    expect(sum('--color-surface-2')).toBeGreaterThanOrEqual(sum('--color-surface-1'));
    expect(sum('--color-surface-1')).toBeGreaterThan(sum('--color-bg'));
    expect(sum('--color-bg')).toBeGreaterThan(sum('--color-surface-4'));
  });
});

describe.each(THEMES_AND_SCHEMES)('the shade over a cover, theme %s, %s mode', (theme, mode) => {
  it.each(['--gradient-banner-scrim', '--gradient-detail-scrim'])(
    '%s keeps white text at AA contrast over a white cover',
    (name) => {
      // The text sits at the darkest stop; the cover is a dark region whatever the mode.
      const gradient = resolve(theme, name, 'dark', mode);
      const stop = /rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/.exec(gradient);
      expect(stop, gradient).not.toBeNull();
      const [, r, g, b, a] = stop!;
      const shade = composite([Number(r), Number(g), Number(b), Number(a)], WHITE);
      expect(contrast(colour(theme, '--color-on-picture', 'dark'), shade)).toBeGreaterThanOrEqual(
        4.5,
      );
    },
  );
});
