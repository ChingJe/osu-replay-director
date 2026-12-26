// The two themes of Riso: the grey one that its styles bring and the cream one that stays for what
// was saved with it, and the colours the look mixes from whichever of them a clip has.
import { describe, expect, it } from 'vitest';
import type { ElementClip, SceneClip } from '../src/edit/edit-timeline.ts';
import { withBuiltinTheme, withThemeItem } from '../src/index.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { RISO_INKS } from '../src/style-packs/builtin/riso-inks.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { isColour, relativeLuminance } from '../src/style-packs/run/values.ts';
import type { Colour } from '../src/style-packs/run/values.ts';
import { themeAfterStyleChange } from '../src/theme/style-themes.ts';
import { isThemeUnedited } from '../src/theme/theme-items.ts';
import { BUILTIN_THEMES, checkComponentTheme } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { themeValues } from './builtin-pack-fixtures.ts';
import { cardFrame } from './card-fixtures.ts';
import { statesOf, timeOf } from './card-pack-states.ts';
import { element, scene, timeline, videoTrack } from './edit-fixtures.ts';
import { clipOf, ok } from './edit-ops-fixtures.ts';
import * as painting from './painted-frame.ts';
import type { Rgb } from './painted-frame.ts';
import { PACK_STATES, frameIn } from './set-pack-states.ts';
import { frameOf, packWith } from './style-pack-run-fixtures.ts';

const GREY = BUILTIN_THEMES['riso-2'];
const CREAM = BUILTIN_THEMES.riso;

/** A theme as a project saved before the grey one holds it: every value written out. */
const SAVED_CREAM = {
  baseId: 'riso',
  accent: '#ff3d8b',
  colours: {
    text: '#1d1b18',
    muted: '#6f685e',
    surface: '#eee5d3',
    surfaceAlpha: 1,
    border: '#2f2f35',
    borderAlpha: 1,
    judgement: { great: '#62b8ff', ok: '#7fdc8a', meh: '#e8c23a', miss: '#ff6b6b' },
  },
  fonts: { display: 'nunito', body: 'outfit', numbers: 'nunito' },
  plate: 'solid',
  card: { radius: 0, plate: 'solid', shadow: 0 },
  text: { shadow: 0, letterSpacing: 0.14, uppercaseLabels: true },
  motion: { enterMs: 450, stagger: 1, easing: 'out-cubic' },
} as const;

/** What the cream inks were when they were written out, `#rrggbb`. */
const WRITTEN_OUT = { flat: '#d3c8b2', picture: '#f1e9da', muted: '#cdbfaa' } as const;

const INKS = {
  flat: RISO_INKS.flat,
  picture: RISO_INKS.picture.ink,
  muted: RISO_INKS.picture.muted,
  divider: RISO_INKS.divider,
} as const;

/** The colours a pack that names the inks draws with `theme`. */
function inksIn(theme: Readonly<ComponentTheme>): Record<keyof typeof INKS, Colour> {
  const manifest = packWith({
    root: Object.values(INKS).map((fill) => ({ type: 'rect', width: 1, height: 1, fill })),
  });
  const nodes = frameOf(manifest, { theme: themeValues(theme) });
  return Object.fromEntries(
    Object.keys(INKS).map((name, at) => {
      const node = nodes[at]!;
      if (node.type !== 'rect' || !isColour(node.fill)) throw new Error(`no colour for ${name}`);
      return [name, node.fill];
    }),
  ) as Record<keyof typeof INKS, Colour>;
}

const channels = (hex: string): [number, number, number] => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
];
const rounded = ({ r, g, b }: Colour): number[] => [r, g, b].map(Math.round);
const colour = (hex: string): Colour => {
  const [r, g, b] = channels(hex);
  return { kind: 'colour', r, g, b, a: 1 };
};
const farthest = (drawn: Colour, hex: string): number =>
  Math.max(...rounded(drawn).map((value, at) => Math.abs(value - channels(hex)[at]!)));
const contrast = (a: Colour, b: Colour): number => {
  const [low, high] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => x - y);
  return (high! + 0.05) / (low! + 0.05);
};

/** How far apart two colours look: their distance in OKLab, times 100. */
function apart(a: string, b: string): number {
  const lab = (hex: string): number[] => {
    const [r, g, b] = channels(hex).map((value) => {
      const c = value / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0515 * b);
    const m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b);
    const s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b);
    return [
      0.2105 * l + 0.7936 * m - 0.0041 * s,
      1.978 * l - 2.4286 * m + 0.4506 * s,
      0.0259 * l + 0.7828 * m - 0.8087 * s,
    ];
  };
  const other = lab(b);
  return Math.hypot(...lab(a).map((value, at) => value - other[at]!)) * 100;
}

describe('the theme the Riso styles bring', () => {
  it('is the grey one, for an element, a card and a thumbnail changed to them', () => {
    for (const id of ['builtin:pp.riso', 'builtin:results.riso', 'builtin:thumbnail.riso']) {
      expect(themeAfterStyleChange(withBuiltinTheme('arc'), id), id).toEqual(GREY);
    }
  });

  it.each([
    'builtin:combo.riso',
    'builtin:combo.riso-track',
    'builtin:leaderboard.riso-chase',
    'builtin:results.riso-vertical',
  ])('leaves a clip on cream on its paper when it goes to %s', (id) => {
    const cream = withBuiltinTheme('riso');
    expect(themeAfterStyleChange(cream, id)).toBe(cream);
  });

  it('gives way to another look’s from the cream theme as it was saved', () => {
    checkComponentTheme(SAVED_CREAM, 'theme');
    const saved = SAVED_CREAM as unknown as ComponentTheme;
    expect(saved).toEqual(CREAM);
    expect(isThemeUnedited(saved)).toBe(true);
    expect(themeAfterStyleChange(saved, 'builtin:pp.block')).toEqual(BUILTIN_THEMES.block);
    const edited = withThemeItem(saved, 'surface', '#123456');
    expect(themeAfterStyleChange(edited, 'builtin:pp.block')).toBe(edited);
  });

  it('can be put back to cream on one clip, and the other keeps the grey', () => {
    const base = timeline({
      video: [
        videoTrack('clips', [
          element('pp', 'pp', 0, 3000, { styleId: 'builtin:pp.riso', theme: GREY }),
          element('other', 'pp', 4000, 3000, { styleId: 'builtin:pp.riso', theme: GREY }),
          scene('card', 8000, 3000, {
            scene: 'results',
            styleId: 'builtin:results.riso',
            theme: GREY,
          }),
        ]),
      ],
    });
    const themeOf = (tl: typeof base, id: string) =>
      (clipOf(tl, id) as ElementClip | SceneClip).theme;
    const { timeline: next } = ok(base, { op: 'setThemeBase', clips: ['pp'], base: 'riso' });
    expect(themeOf(next, 'pp')).toEqual(CREAM);
    expect(themeOf(next, 'other')).toEqual(GREY);
    expect(themeOf(next, 'card')).toEqual(GREY);
  });
});

describe('the inks of Riso', () => {
  // The units and the pp of the results card changed ink on purpose, on both papers; they are
  // not inks of this list.
  it('stay within 6 of 255 a channel of what was written out for cream', () => {
    const drawn = inksIn(CREAM);
    for (const [name, hex] of Object.entries(WRITTEN_OUT)) {
      expect(farthest(drawn[name as keyof typeof WRITTEN_OUT], hex), name).toBeLessThanOrEqual(6);
    }
    expect(farthest(drawn.divider, '#1d1b18')).toBe(0);
    expect(Math.round(drawn.divider.a * 255)).toBe(0x26);
  });

  it('are these on the grey paper', () => {
    const drawn = inksIn(GREY);
    expect(rounded(drawn.flat)).toEqual([195, 198, 203]);
    expect(rounded(drawn.picture)).toEqual([233, 236, 238]);
    expect(rounded(drawn.muted)).toEqual([186, 190, 194]);
    expect(rounded(drawn.divider)).toEqual(channels('#15181d'));
  });

  it('follow the plate colour that is picked, all but the divider, which follows the text', () => {
    const before = inksIn(GREY);
    const after = inksIn(withThemeItem(withBuiltinTheme('riso-2'), 'surface', '#f0c0d0'));
    for (const name of ['flat', 'picture', 'muted'] as const) {
      expect(rounded(after[name]), name).not.toEqual(rounded(before[name]));
    }
    expect(after.divider).toEqual(before.divider);
  });

  // A dark plate with light text: the text on the dimmed picture must not take the plate's dark.
  it('stay light on the picture with a dark theme', () => {
    for (const id of ['arc', 'block', 'facet', 'director'] as const) {
      const drawn = inksIn(BUILTIN_THEMES[id]);
      expect(relativeLuminance(drawn.picture), id).toBeGreaterThan(0.7);
      expect(relativeLuminance(drawn.muted), id).toBeGreaterThan(0.2);
      expect(rounded(drawn.flat), id).not.toEqual(channels(BUILTIN_THEMES[id].colours.surface));
    }
  });

  it('stay light on the picture whatever plate colour is picked under dark text', () => {
    for (const surface of ['#202020', '#808080', '#d04040']) {
      const drawn = inksIn(withThemeItem(withBuiltinTheme('riso-2'), 'surface', surface));
      const [ink, muted] = [drawn.picture, drawn.muted].map(relativeLuminance);
      expect(ink, surface).toBeGreaterThanOrEqual(relativeLuminance(colour('#e8ebed')));
      expect(muted, surface).toBeGreaterThanOrEqual(relativeLuminance(colour('#b9bdc1')));
    }
  });
});

describe('small print on the grey paper', () => {
  const surface = colour(GREY.colours.surface);

  it('reads at 4.5:1 or more in the text and muted colours, the muted on the flat paper too', () => {
    const muted = colour(GREY.colours.muted);
    expect(contrast(colour(GREY.colours.text), surface)).toBeGreaterThan(4.5);
    expect(contrast(muted, surface)).toBeGreaterThan(4.5);
    expect(contrast(muted, inksIn(GREY).flat)).toBeGreaterThan(4.5);
    expect(contrast(colour(RISO_INKS.secondInk), surface)).toBeGreaterThan(4.5);
    expect(contrast(surface, inksIn(GREY).flat)).toBeGreaterThan(1.25);
  });

  it('keeps the judgement colours as far from the paper as the nearest of them was on cream', () => {
    const nearest = (theme: Readonly<ComponentTheme>): number =>
      Math.min(
        ...Object.values(theme.colours.judgement).map((ink) => apart(ink, theme.colours.surface)),
      );
    expect(nearest(GREY)).toBeGreaterThanOrEqual(nearest(CREAM));
    expect(GREY.colours.judgement).toEqual(CREAM.colours.judgement);
  });
});

/** The frame of the built-in style `id` in an ordinary state. */
function drawnIn(id: string, theme: Readonly<ComponentTheme>): FrameNode[] {
  const { manifest } = BUILTIN_PACKS.find((pack) => pack.manifest.id === id)!;
  if (manifest.scene === undefined) {
    return frameIn(
      manifest,
      PACK_STATES.find(({ name }) => name === 'normal')!,
      theme,
    );
  }
  const card: StylePackManifest = manifest;
  const state = statesOf(card)[0]!;
  return cardFrame(
    card,
    state.data,
    state.options,
    timeOf({ ...state, time: 'settle' }, card),
    theme,
  );
}

/** The lowest contrast of the text `id` with what is under it, at any point of it. */
function contrastUnder(nodes: readonly FrameNode[], id: string): number {
  const painted = painting.paintedOf(nodes);
  const found = painted.find(({ node }) => node.id === id);
  if (found?.node.type !== 'text' || found.node.text === '') throw new Error(`no text ${id}`);
  const { node, map, opacity } = found;
  const shapes = painted.filter((other) => other.node.type !== 'text');
  return Math.min(
    ...painting.textPoints(node).map((point) => {
      const under: Rgb = painting.colourAt(shapes, [0, 0, 0], painting.toFrame(map, point));
      return painting.contrast(under, painting.over(under, node.colour, opacity));
    }),
  );
}

describe('the units and the pp of the results card', () => {
  it.each([
    ['builtin:combo.riso', 'mark'],
    ['builtin:combo.riso-track', 'mark'],
    ['builtin:pp.riso', 'mark'],
    ['builtin:combo.riso-vertical', 'unit'],
    ['builtin:pp.riso-vertical', 'unit'],
    ['builtin:results.riso', 'pp-label-text'],
    ['builtin:results.riso-vertical', 'pp'],
    ['builtin:results.riso-vertical', 'pp-unit'],
  ])('read at 4.5:1 or more on both papers: %s %s', (styleId, id) => {
    for (const theme of [GREY, CREAM]) {
      expect(contrastUnder(drawnIn(styleId, theme), id), theme.baseId).toBeGreaterThan(4.5);
    }
  });

  it('keep the pp on the pink plate dark with a theme of light text on dark', () => {
    const dark = withThemeItem(withBuiltinTheme('riso-2'), 'text', '#eef1f5');
    const theme = withThemeItem(dark, 'surface', '#1c212b');
    expect(contrastUnder(drawnIn('builtin:results.riso', theme), 'pp-label-text')).toBeGreaterThan(
      4.5,
    );
    for (const id of ['pp', 'pp-unit']) {
      const drawn = drawnIn('builtin:results.riso-vertical', theme);
      expect(contrastUnder(drawn, id), id).toBeGreaterThan(4.5);
    }
  });
});

describe('the pp of the results card on a picked accent', () => {
  it.each(['#1a2a80', '#7030a0', '#ff3d8b'])('reads on %s, never worse than it did', (accent) => {
    for (const paper of [GREY, CREAM]) {
      const theme = { ...paper, accent };
      const [fill, plate] = [colour(accent), colour(paper.colours.surface)];
      // It was white on a dark accent and the paper on a light one; upright, always the text.
      const before = {
        'builtin:results.riso': relativeLuminance(fill) > 0.18 ? plate : colour('#ffffff'),
        'builtin:results.riso-vertical': colour(paper.colours.text),
      };
      for (const [styleId, ids] of [
        ['builtin:results.riso', ['pp-label-text']],
        ['builtin:results.riso-vertical', ['pp', 'pp-unit']],
      ] as const) {
        for (const id of ids) {
          const now = contrastUnder(drawnIn(styleId, theme), id);
          expect(now, `${styleId} ${id}`).toBeGreaterThan(4.5);
          expect(now, `${styleId} ${id}`).toBeGreaterThanOrEqual(
            contrast(fill, before[styleId]) - 0.01,
          );
        }
      }
    }
  });
});

/** The colour of the text `id`. */
function inkOf(nodes: readonly FrameNode[], id: string): Colour {
  const found = painting.paintedOf(nodes).find(({ node }) => node.id === id)?.node;
  if (found?.type !== 'text' || !isColour(found.colour)) throw new Error(`no text ${id}`);
  return found.colour;
}

const picked = (theme: Readonly<ComponentTheme>, colours: Partial<ComponentTheme['colours']>) =>
  ({ ...theme, colours: { ...theme.colours, ...colours } }) as ComponentTheme;

describe('the units after a counter on a picked plate', () => {
  const UNITS = [
    ['builtin:combo.riso', 'mark'],
    ['builtin:combo.riso-track', 'mark'],
    ['builtin:pp.riso', 'mark'],
    ['builtin:combo.riso-vertical', 'unit'],
    ['builtin:pp.riso-vertical', 'unit'],
  ] as const;

  it.each([
    ['light text on a dark plate', { text: '#eef1f5', surface: '#1c212b' }],
    ['dark text on a dark plate', { surface: '#202020' }],
    ['dark text on a red plate', { surface: '#d04040' }],
    ['white text on a red plate', { text: '#ffffff', surface: '#c02040' }],
    ['white text on a light grey plate', { text: '#ffffff', surface: '#b0b0b0' }],
  ])('are in the accent with %s', (_, colours) => {
    const theme = picked(GREY, colours);
    for (const [styleId, id] of UNITS) {
      expect(rounded(inkOf(drawnIn(styleId, theme), id)), styleId).toEqual(channels(GREY.accent));
    }
  });

  it('keep the second ink with dark text on a light plate of any colour', () => {
    const theme = picked(GREY, { surface: '#f0c000' });
    for (const [styleId, id] of UNITS) {
      expect(rounded(inkOf(drawnIn(styleId, theme), id)), styleId).toEqual(
        channels(RISO_INKS.secondInk),
      );
    }
  });
});

/** The lowest contrast of any text `id` with what is under it, off the plates of the accent. */
function lowestOffAccent(nodes: readonly FrameNode[], id: string, accent: string): number {
  const painted = painting.paintedOf(nodes);
  const shapes = painted.filter((other) => other.node.type !== 'text');
  const ratios = painted.flatMap(({ node, map, opacity }) => {
    if (node.id !== id || node.type !== 'text' || node.text === '') return [];
    return painting.textPoints(node).flatMap((point) => {
      const under: Rgb = painting.colourAt(shapes, [0, 0, 0], painting.toFrame(map, point));
      if (under.every((value, at) => Math.round(value) === channels(accent)[at])) return [];
      return [painting.contrast(under, painting.over(under, node.colour, opacity))];
    });
  });
  if (ratios.length === 0) throw new Error(`no text ${id} off the accent`);
  return Math.min(...ratios);
}

describe('text on the flat paper of a picked plate', () => {
  // What these read at in 0.4.1, whose flat paper was one cream whatever plate was picked.
  const BEFORE = {
    'builtin:leaderboard.riso': {
      name: 10.37,
      pp: 10.37,
      score: 3.32,
      combo: 3.32,
      accuracy: 3.32,
      rank: 3.33,
    },
    'builtin:results.riso-vertical': { accuracy: 10.37, 'counts-count': 10.37 },
    'builtin:playerInfo.riso-vertical': { 'mod-acronym': 10.37 },
  };

  it.each([
    ['dark text on mid grey', { surface: '#808080' }],
    ['dark text on red', { surface: '#d04040' }],
    ['dark text on a dark plate', { surface: '#202020' }],
    ['light text on a dark plate', { text: '#eef1f5', muted: '#a8b0ba', surface: '#1c212b' }],
  ])('reads at 4.5:1 or as it did: %s', (_, colours) => {
    for (const paper of [GREY, CREAM]) {
      const theme = picked(paper, colours);
      for (const [styleId, texts] of Object.entries(BEFORE)) {
        const nodes = drawnIn(styleId, theme);
        for (const [id, was] of Object.entries(texts)) {
          // The worked-out cream itself reads 0.06 under the written-out one.
          expect(
            lowestOffAccent(nodes, id, theme.accent),
            `${paper.baseId} ${styleId} ${id}`,
          ).toBeGreaterThanOrEqual(Math.min(4.5, was - 0.1));
        }
      }
    }
  });

  it('keeps the letters of a mod dark where light text is picked for a plate that is not dark', () => {
    for (const colours of [{ text: '#ffffff' }, { text: '#f2f4f6', surface: '#808080' }]) {
      for (const paper of [GREY, CREAM]) {
        const nodes = drawnIn('builtin:playerInfo.riso-vertical', picked(paper, colours));
        expect(lowestOffAccent(nodes, 'mod-acronym', paper.accent)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe('the ranks of the other rows of the leaderboard', () => {
  const ranks = (styleId: string, theme: ComponentTheme) => {
    const colours = painting
      .paintedOf(drawnIn(styleId, theme))
      .flatMap(({ node }) => (node.id === 'rank' && node.type === 'text' ? [node.colour] : []))
      .map((colour) => rounded(colour).join())
      .filter((colour) => colour !== channels(theme.colours.text).join());
    return [...new Set(colours)];
  };

  it.each([
    ['nothing picked', {}],
    ['a picked dark blue text', { text: '#203060' }],
    ['a dark plate under dark text', { surface: '#202020' }],
    ['white text on the light plate', { text: '#ffffff' }],
  ])('are blue, as they were printed: %s', (_, colours) => {
    for (const styleId of ['builtin:leaderboard.riso', 'builtin:leaderboard.riso-chase']) {
      for (const paper of [GREY, CREAM]) {
        expect(ranks(styleId, picked(paper, colours)), `${paper.baseId} ${styleId}`).toEqual([
          channels(RISO_INKS.secondInk).join(),
        ]);
      }
    }
  });

  it.each([
    ['black on mid grey', '#808080', [0, 0, 0]],
    ['white on a dark plate', '#1c212b', [255, 255, 255]],
  ])('are %s under light text', (_, surface, ink) => {
    for (const styleId of ['builtin:leaderboard.riso', 'builtin:leaderboard.riso-chase']) {
      const theme = picked(GREY, { text: '#eef1f5', surface });
      expect(ranks(styleId, theme), styleId).toEqual([ink.join()]);
    }
  });
});
