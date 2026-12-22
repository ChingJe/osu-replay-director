/**
 * The two modes in `ui/tokens.css`: which tokens differ between them and where each value
 * comes from, and the dark regions, which keep the dark colours of their theme in the light mode.
 */
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lightDarkPairs, pickScheme } from './light-dark.ts';
import tokensSource from '../src/ui/tokens.css?raw';

const css = tokensSource.replace(/\/\*[\s\S]*?\*\//g, '');

/** The rules of the sheet, outside media queries: selector list and body. */
function rules(): { selector: string; body: string }[] {
  return [...css.matchAll(/(?<=^|\})\s*([^{}@]+?)\s*\{([^{}]*)\}/g)].map((match) => ({
    selector: match[1]!.replace(/\s+/g, ' '),
    body: match[2]!,
  }));
}

function declarations(body: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const match of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    result.set(match[1]!, match[2]!.trim().replace(/\s+/g, ' '));
  }
  return result;
}

const byExactSelector = (selector: string): Map<string, string> => {
  const rule = rules().find((candidate) => candidate.selector === selector);
  if (!rule) throw new Error(`No rule for ${selector}`);
  return declarations(rule.body);
};

const dark = byExactSelector(':root');
const light = byExactSelector(":root[data-mode='light']");

/** Tokens of colours, shadows and the like: the ones that may differ between the modes. */
const LOOKS = /^--(?:color|gradient|border|shadow|outline|text-shadow)-/;

/**
 * Colour-bearing tokens that are the same in both modes, with the reason. Each is used only
 * where the colours do not follow the mode: on a picture or the video, on a fill that is the same
 * in both modes (the badges of mods and grades, the accent and danger fills), or in a dark region.
 */
const SAME_IN_BOTH = new Map<string, string>([
  ['--color-stage', 'the video stage is black in both modes'],
  [
    '--color-slider-thumb',
    'a white thumb with its own ring (--shadow-slider-thumb) on either track',
  ],
  ['--color-kbd-on-fill', 'drawn on the accent fill'],
  ['--color-kbd-on-fill-border', 'drawn on the accent fill'],
  ['--color-text-on-fill', 'white text on the accent and danger fills'],
  ['--color-text-on-light', 'dark text on the fills of mods and grades'],
  ['--color-danger-fill', 'already deep enough for white text on light surfaces'],
  ['--color-mod-reduce', 'badge fills of mods and grades keep their colours'],
  ['--color-mod-hidden', 'badge fills of mods and grades keep their colours'],
  ['--color-mod-hardrock', 'badge fills of mods and grades keep their colours'],
  ['--color-mod-speed', 'badge fills of mods and grades keep their colours'],
  ['--color-mod-auto', 'badge fills of mods and grades keep their colours'],
  ['--color-grade-ss', 'badge fills of mods and grades keep their colours'],
  ['--color-grade-s', 'badge fills of mods and grades keep their colours'],
  ['--color-grade-silver', 'badge fills of mods and grades keep their colours'],
  ['--color-grade-a', 'badge fills of mods and grades keep their colours'],
  ['--color-grade-b', 'badge fills of mods and grades keep their colours'],
  ['--color-grade-c', 'badge fills of mods and grades keep their colours'],
  ['--color-grade-d', 'badge fills of mods and grades keep their colours'],
  ['--color-grade-s-text', 'text on a grade fill'],
  ['--color-grade-silver-text', 'text on a grade fill'],
  ['--gradient-grade-silver', 'the fill of a grade'],
  ['--color-group-ours', 'the accent, which follows the mode itself'],
  ['--color-guide', 'a guide drawn over the video'],
  ['--border-difficulty-ring-a', 'a ring on a difficulty colour'],
  ['--border-safe-area', 'drawn over the video'],
  ['--border-thumb-undrawn', 'drawn on the thumbnail canvas'],
  ['--border-thumb-zone', 'drawn on the thumbnail canvas'],
  ['--border-viewfinder', 'drawn over the video'],
  ['--color-banner-artist', 'text on a cover'],
  ['--color-grid-artist', 'text on a cover'],
  ['--color-on-picture', 'text on a picture'],
  ['--color-on-fill-flash', 'text on the accent fill'],
  ['--color-picture-badge', 'a button on a picture'],
  ['--color-picture-button', 'a button on a picture'],
  ['--text-shadow-on-picture', 'text on a picture'],
  ['--color-flag-text', 'text on the coloured flag of a marker'],
  ['--color-monitor-peek-tag', 'over the video'],
  ['--color-monitor-tag', 'over the video'],
  ['--color-peek', 'over the video'],
  ['--color-platform-covered', 'over the video'],
  ['--outline-selection-shared', 'over the video'],
  ['--color-range-thumb-a', 'a white thumb with its own shadow on either track'],
  ['--color-studio-thumb', 'the picture-like background of a thumbnail with text on it'],
  ['--color-tcode-c', 'on the cover of the detail panel'],
  ['--color-tcode-label-c', 'on the cover of the detail panel'],
  ['--color-tcode-text-c', 'on the cover of the detail panel'],
  ['--color-thumb-undrawn-text', 'on the thumbnail canvas'],
  ['--color-thumb-zone', 'on the thumbnail canvas'],
  ['--gradient-grid-scrim', 'the shade behind the text of a grid card, which is a dark region'],
  ['--gradient-meter', 'the meter of a mixer strip: green, amber and red in both modes'],
  ['--gradient-scene-thumb', 'the picture-like background of a scene thumbnail'],
  ['--gradient-set-hover-a', 'an additive sweep that only shows on a dark card'],
  ['--gradient-star-chip', 'the spectrum of star colours'],
  ['--gradient-star-rating', 'the spectrum of star colours'],
  ['--color-star-bar-ink', 'what a star bar is deepened with; how much is the mode'],
]);

/** Tokens that follow the mode even inside a dark region, so they are declared again for light. */
const KEYED = new Set(light.keys());

describe('the tokens of the two modes', () => {
  it('give each token one source in each mode', () => {
    for (const [name, value] of light) {
      // Declared again for the light mode: the dark value is the root's, and it is not both ways.
      expect(dark.has(name), `${name} has no dark value`).toBe(true);
      expect(value.includes('light-dark('), `${name} is written both ways and twice`).toBe(false);
      expect(dark.get(name)!.includes('light-dark('), name).toBe(false);
    }
  });

  it('write a colour that differs between the modes as light-dark(), once', () => {
    for (const [name, value] of dark) {
      if (!LOOKS.test(name) || KEYED.has(name)) continue;
      const reason = SAME_IN_BOTH.get(name);
      const pairs = lightDarkPairs(value);
      if (reason !== undefined) {
        expect(pairs, `${name} is listed as the same in both modes`).toEqual([]);
        continue;
      }
      const references = /^var\(--[a-z0-9-]+\)$/.test(value);
      expect(pairs.length > 0 || references, `${name} has no light value: ${value}`).toBe(true);
      for (const [lightValue, darkValue] of pairs) {
        expect(lightValue, name).not.toBe('');
        expect(lightValue, `${name} has the same value in both modes`).not.toBe(darkValue);
      }
    }
  });

  it('list no token that is not there', () => {
    for (const name of SAME_IN_BOTH.keys()) expect(dark.has(name), name).toBe(true);
  });

  it('pick the light or the dark value of a pair', () => {
    expect(pickScheme('0 1px 2px light-dark(red, blue)', 'light')).toBe('0 1px 2px red');
    expect(pickScheme('0 1px 2px light-dark(red, blue)', 'dark')).toBe('0 1px 2px blue');
    expect(pickScheme('light-dark(rgba(1, 2, 3, 0.4), light-dark(a, b))', 'dark')).toBe('b');
    expect(lightDarkPairs('x light-dark(rgba(1, 2, 3, 0.4), #fff) y')).toEqual([
      ['rgba(1, 2, 3, 0.4)', '#fff'],
    ]);
    expect(lightDarkPairs('#fff')).toEqual([]);
  });
});

describe('the pressed tool of the time line', () => {
  it('still changes when hovered, as every pressed button does', () => {
    // The hover of a pressed button gives the soft accent a step more;
    // a tool that kept its resting colour on hover would show nothing under the pointer.
    const tokens = readFileSync(new URL('../src/ui/tokens.css', import.meta.url), 'utf8');
    expect(tokens).toMatch(/--color-tool-on-hover:\s*var\(--color-accent-soft-hover\);/);
  });
});

describe('the build of the stylesheets', () => {
  it('targets a Chromium that has light-dark(), which a lower target would rewrite', () => {
    // Rewritten, a token resolves where it is declared, so the dark regions would show light colours.
    const config = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8');
    const target = /LIGHT_DARK_CSS_TARGET = 'chrome(\d+)'/.exec(config);
    expect(Number(target?.[1])).toBeGreaterThanOrEqual(123);
    expect(config).toContain('cssTarget: LIGHT_DARK_CSS_TARGET');
  });
});

describe('the dark regions', () => {
  const regions = rules().filter(
    (rule) => rule.selector !== ':root' && /color-scheme:\s*dark/.test(rule.body),
  );

  it('are one selector list that sets the dark colour scheme and nothing else', () => {
    expect(regions).toHaveLength(1);
    expect(regions[0]!.body.replace(/\s+/g, ' ').trim()).toBe('color-scheme: dark;');
  });

  it('are the video area, the thumbnail canvas and the covers with text on them', () => {
    const selectors = regions[0]!.selector.split(/,\s*(?![^(]*\))/).map((text) => text.trim());
    expect(selectors).toEqual([
      '.playback > .playback-view',
      '.thumb-area',
      ":root:is([data-list-style='banners'], [data-list-style='grid']) .library-set__in",
      ":root:not([data-theme='a']) .detail__head",
    ]);
  });

  it('leave the bars of the playback screen to the mode', () => {
    for (const bar of ['.playback-top', '.playback-bottom', '.player-ctl']) {
      expect(regions[0]!.selector.includes(bar), bar).toBe(false);
    }
  });

  it('set the colour scheme of the page by its mode', () => {
    expect(css).toMatch(/:root\s*\{\s*color-scheme:\s*dark;/);
    expect(css).toMatch(/:root\[data-mode='light'\]\s*\{\s*color-scheme:\s*light;/);
  });
});
