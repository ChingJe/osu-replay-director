// Whether every text of the built-in styles that stands on a colour of the style's own is left
// alone by the theme's outline, which is of the surface colour and would ring it.
import { expect, it } from 'vitest';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { VISOR_INKS } from '../src/style-packs/builtin/visor-inks.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { isEdge } from '../src/style-packs/run/theme-outline.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { withThemeItem } from '../src/theme/theme-items.ts';
import { CLASSIC_THEME, DIRECTOR_THEME } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { cardFrame, lookOfCard } from './card-fixtures.ts';
import { statesOf, timeOf } from './card-pack-states.ts';
import { contrast, covers, over, paintedOf, textPoints, toFrame } from './painted-frame.ts';
import type { Painted, Rgb } from './painted-frame.ts';
import { PACK_STATES, appliesTo, checkedPacks, frameIn, withinRange } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';

/** The colour of the outline asked for, which no style writes. */
const EDGE = '#010203';

const outlined = (theme: Readonly<ComponentTheme>): ComponentTheme =>
  withThemeItem(withThemeItem(theme, 'textOutline', 0.08), 'textOutlineColour', EDGE);

const isOutlined = (text: TextFrame): boolean => {
  const colour = text.outline?.colour;
  return colour !== undefined && colour.r === 1 && colour.g === 2 && colour.b === 3;
};

const WHITE = { kind: 'colour', r: 255, g: 255, b: 255, a: 1 } as const;

const rgbOf = (hex: string): Rgb =>
  [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as unknown as Rgb;

/**
 * The contrast with the surface from which a colour is told apart from it (WCAG 2): from `APART` a
 * text on it may not be ringed, from `OTHER` it may be left alone.
 */
const APART = 1.25;
const OTHER = 1.1;

/** A state in which texts pass over one another, so that what is under one says nothing. */
const MOVING = /entering|follow-swap|follow-scrolled/;

/**
 * A shape as solid as `SOLID` is something a text stands on, not a shade over the picture. A mark is
 * allowed on a plate the picture shows through more, down to `SEEN`.
 */
const SOLID = 0.8;
const SEEN = 0.5;

/** How much of `shape` shows under `text`: what fades along with the text counts whole. */
const shown = (shape: Painted, text: Painted): number => Math.min(1, shape.opacity / text.opacity);

/** The points of a text that the groups round it do not cut away, in the frame. */
function seenPoints(painted: Painted): [number, number][] {
  return textPoints(painted.node as TextFrame)
    .map((point) => toFrame(painted.map, point) as [number, number])
    .filter((point) =>
      covers(
        {
          ...painted,
          node: {
            ...painted.node,
            type: 'rect',
            fill: WHITE,
            stroke: null,
            width: 1e6,
            height: 1e6,
          } as never,
          map: { a: 1, b: 0, c: 0, d: 1, e: -5e5, f: -5e5 },
        },
        point,
      ),
    );
}

/** The colour, written, of what is right behind `painted`, when it is not the theme's surface. */
function chipUnder(
  shapes: readonly Painted[],
  painted: Painted,
  theme: Readonly<ComponentTheme>,
  { solid, contrasting }: { readonly solid: number; readonly contrasting: number },
): string | null {
  const points = seenPoints(painted);
  for (let at = shapes.length - 1; at >= 0; at--) {
    const shape = shapes[at]!;
    const node = shape.node as Extract<Painted['node'], { type: 'rect' }>;
    const fill = node.fill;
    if (fill === null || fill === undefined) continue;
    const colours = fill.kind === 'colour' ? [fill] : fill.stops.map((stop) => stop.colour);
    if (Math.max(...colours.map((colour) => colour.a)) * shown(shape, painted) < solid) continue;
    if (points.filter((point) => covers(shape, point)).length * 2 <= points.length) continue;
    const written = colours.map(
      ({ r, g, b }) =>
        `#${[r, g, b].map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')}`,
    );
    const surface = rgbOf(theme.colours.surface);
    // Visor writes its own surface as a constant in places; a text there counts as on the surface.
    if (written.every((colour) => colour === VISOR_INKS.edge)) return null;
    const apart = colours.some(
      (colour) => contrast(over(surface, colour, shown(shape, painted)), surface) >= contrasting,
    );
    return apart ? written.join(' ') : null;
  }
  return null;
}

/** The texts of a frame that are outlined although they stand on a chip. */
function ringed(nodes: readonly FrameNode[], theme: Readonly<ComponentTheme>): string[] {
  const shapes: Painted[] = [];
  const found: string[] = [];
  for (const painted of paintedOf(nodes)) {
    const { node } = painted;
    if (node.type !== 'text') {
      // What is under a thin line is its edge, no chip a text stands on.
      if (node.type !== 'image' && !isEdge(node)) shapes.push(painted);
      continue;
    }
    if (node.text === '' || painted.opacity === 0 || !isOutlined(node)) continue;
    const under = chipUnder(shapes, painted, theme, { solid: SOLID, contrasting: APART });
    if (under !== null) found.push(`${node.id ?? node.text} on ${under}`);
  }
  return found;
}

/** The theme with a light surface, on which a dark colour of a style's own shows. */
const lightened = (theme: Readonly<ComponentTheme>): ComponentTheme =>
  withThemeItem(withThemeItem(theme, 'surface', '#f2f2f2'), 'text', '#121212');

/** The texts of a frame that are left alone, each with whether it stands on a chip. */
function unringed(
  nodes: readonly FrameNode[],
  theme: Readonly<ComponentTheme>,
): [string, boolean][] {
  const shapes: Painted[] = [];
  const found: [string, boolean][] = [];
  const painting = [...paintedOf(nodes)];
  const ids = new Set(painting.map(({ node }) => node.id));
  const platedTexts = new Set(
    painting.flatMap(({ node }) =>
      node.type === 'text' && node.plate !== undefined ? [node.id] : [],
    ),
  );
  for (const painted of painting) {
    const { node } = painted;
    if (node.type !== 'text') {
      if (node.type !== 'image') shapes.push(painted);
      continue;
    }
    if (node.text === '' || painted.opacity === 0 || isOutlined(node)) continue;
    // A card's label may stand on the plate of the unseen text that sizes it.
    const stem = node.id?.endsWith('-text') === true ? node.id.slice(0, -'-text'.length) : null;
    if (stem !== null && (ids.has(`${stem}-sizer`) || platedTexts.has(`${stem}-plate`))) continue;
    // The big grade letters are marked whatever they stand on, and the upper of two prints is.
    if (node.plate !== undefined || node.colour.a === 0 || node.blend === 'multiply') continue;
    if (node.id?.startsWith('grade-letter')) continue;
    found.push([
      node.id ?? node.text,
      chipUnder(shapes, painted, theme, { solid: SEEN, contrasting: OTHER }) !== null,
    ]);
  }
  return found;
}

/** The states of a HUD style: the shared ones, and each choice of its switches and lists. */
function hudStates(manifest: StylePackManifest): PackState[] {
  const chosen = (key: string, value: boolean | string): PackState => ({
    name: `${key}=${value}`,
    params: { [key]: value },
  });
  const choices = (manifest.params ?? []).flatMap((param) => {
    if (param.kind === 'boolean') return [chosen(param.key, !param.default)];
    if (param.kind !== 'enum') return [];
    return param.choices.map(({ value }) => chosen(param.key, value));
  });
  return [...PACK_STATES, ...choices].filter((state) => appliesTo(manifest, state));
}

/** The built-in style as `base` draws it, with the outline asked for: each state a frame. */
function* framesOf(
  manifest: StylePackManifest,
  themeFor: (base: Readonly<ComponentTheme>) => ComponentTheme,
  own: Readonly<ComponentTheme> | undefined,
): Generator<{ frame: readonly FrameNode[]; theme: ComponentTheme; state: string }> {
  const cards = statesOf(manifest);
  if (cards.length > 0) {
    const theme = outlined(themeFor(lookOfCard(manifest.id).theme));
    for (const state of cards) {
      // What is on its way in passes over other texts.
      if (/, \d+$/.test(state.name)) continue;
      const time = timeOf(state, manifest);
      const frame = cardFrame(manifest, state.data, state.options, time, theme);
      yield { frame, theme, state: state.name };
    }
    return;
  }
  for (const [at, base] of (own === undefined
    ? [CLASSIC_THEME, DIRECTOR_THEME]
    : [own]
  ).entries()) {
    const theme = outlined(themeFor(base));
    for (const state of hudStates(manifest)) {
      const frame = frameIn(manifest, withinRange(manifest, state), theme);
      yield { frame, theme, state: `${at} ${state.name}` };
    }
  }
}

it('leaves alone just the texts of a built-in style that stand on a colour of their own', () => {
  const themes = new Map(checkedPacks().map(({ manifest, theme }) => [manifest.id, theme]));
  const found = new Set<string>();
  const bare = new Map<string, string>();
  for (const { manifest } of BUILTIN_PACKS) {
    if (manifest.type === 'thumbnail') continue;
    const onSome = new Map<string, boolean>();
    for (const themeFor of [(base: Readonly<ComponentTheme>) => base, lightened]) {
      for (const { frame, theme, state } of framesOf(manifest, themeFor, themes.get(manifest.id))) {
        for (const text of ringed(frame, theme)) {
          // Riso's speed stands on the paper; the trail's blocks only pass under it.
          if (manifest.id === 'builtin:keys.riso' && text.startsWith('speed-')) continue;
          found.add(`${manifest.id}: ${text}`);
        }
        if (MOVING.test(state)) continue;
        for (const [at, [id, chip]] of unringed(frame, theme).entries()) {
          // The card marks a badge on every card: its list cannot tell the play's one.
          if (manifest.id === 'builtin:leaderboard.card' && id.startsWith('mod-badge')) continue;
          const key = `${state}|${at}|${id}`;
          onSome.set(key, (onSome.get(key) ?? false) || chip);
        }
      }
    }
    for (const [key, chip] of onSome) {
      const [state, , id] = key.split('|') as [string, string, string];
      if (!chip && !bare.has(`${manifest.id}: ${id}`)) bare.set(`${manifest.id}: ${id}`, state);
    }
  }
  expect([...bare].map(([text, state]) => `${text} (${state})`)).toEqual([]);
  expect([...found]).toEqual([]);
}, 240_000);
