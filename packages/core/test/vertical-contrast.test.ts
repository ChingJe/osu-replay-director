/**
 * Whether every element of the vertical layout presets can be read on any background: each text
 * against what is right behind it (its edge, or its plate), each mark against what is beside it.
 */
import { expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import type { LayoutPresetElementClip } from '../src/edit/preset-tracks.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { PACK_STATES, frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';
import {
  colourAt,
  contrast,
  covers,
  over,
  paintedOf,
  pointsOf,
  textPoints,
  toFrame,
} from './painted-frame.ts';
import type { Painted, Rgb } from './painted-frame.ts';

const GROUNDS: readonly Rgb[] = [
  [255, 255, 255],
  [128, 128, 128],
  [0, 0, 0],
];

const TEXT = 4.5;
const LARGE_TEXT = 3;
const MARK = 3;
/** A text this high, px of the frame, is a large one. */
const LARGE = 44;
/** How far off a shape what is beside it is looked at, px of the frame: the thinnest edge is 1. */
const BESIDE = 0.8;
/** What is drawn fainter than this is so on purpose: a track, a grid, what is not played yet. */
const FAINT = 0.7;

const PRESETS = BUILTIN_LAYOUT_PRESETS.filter(({ shape }) => shape === 'vertical');

/**
 * What falls short, by element: texts and marks that stand on the picture itself (the health and the strain of Arc, the marks of
 * Hairline, the bars of Arcade), colours of a look that are close to its own plate, and the part of
 * a strain graph that is played, dimmed for the white title a phone writes over it.
 */
const KNOWN: Readonly<Record<string, readonly string[]>> = {
  'health.arc': ['fill-left', 'fill-right'],
  'strainGraph.arc': ['reading-area', 'speed-area'],
  'strainGraph.block': ['rect'],
  'strainGraph.hairline-vertical': ['rect'],
  'mapInfo.hairline-vertical': ['star'],
  'playerInfo.hairline-vertical': ['mod-line'],
  'leaderboard.hairline-vertical': ['arrow'],
  'health.arcade': ['polygon'],
  'strainGraph.arcade': ['rect'],
  'mapInfo.riso-vertical': ['difficulty'],
  'health.riso': ['fill-left', 'fill-right'],
  'hitError.riso-vertical': ['mean', 'mean-tick', 'ur-label'],
  'combo.riso-vertical': ['unit'],
  'pp.riso-vertical': ['unit'],
  'accuracy.riso-vertical': ['over', 'under'],
  'strainGraph.riso': ['speed-area'],
  'strainGraph.visor-vertical': ['aim-played', 'speed-played'],
  'strainGraph.facet': ['polygon'],
  // The room the presses rise in, dark on a black picture.
  'keys.facet-vertical': ['track'],
};

interface Drawn {
  readonly shapes: readonly Painted[];
  readonly texts: readonly Painted[];
  /** px of the frame to one of the style's. */
  readonly scale: number;
}

const manifestOf = (id: string): StylePackManifest | undefined =>
  BUILTIN_PACKS.find(({ manifest }) => manifest.id === id)?.manifest;

function drawn(clip: LayoutPresetElementClip, state: PackState): Drawn | null {
  const manifest = manifestOf(clip.styleId);
  if (manifest === undefined) return null;
  // The presets leave every colour at its default, which `frameIn` resolves from the theme.
  const colours = new Set(
    (manifest.params ?? []).filter(({ kind }) => kind === 'colour').map(({ key }) => key),
  );
  const options = Object.fromEntries(
    Object.entries(clip.options).filter(([key]) => !colours.has(key)),
  );
  const { rect } = clip.transform;
  const fills = manifest.box.resize === 'fill' && rect !== null;
  const painted = paintedOf(
    frameIn(
      manifest,
      {
        ...state,
        params: { ...options, ...state.params },
        measurer: fontMeasurer(clip.theme.fonts),
        ...(fills ? { box: { width: rect.width, height: rect.height } } : {}),
      },
      clip.theme,
    ),
  );
  return {
    shapes: painted.filter(({ node }) => node.type !== 'text'),
    texts: painted.filter(({ node }) => node.type === 'text' && node.text !== ''),
    scale: rect === null || fills ? 1 : rect.height / manifest.box.height,
  };
}

/** Points just off the sides of a shape, and of an open line on both of its sides, in the frame. */
function beside({ node, map }: Painted, off: number): [number, number][] {
  const near = off / Math.hypot(map.a, map.b);
  const at = (x: number, y: number) => toFrame(map, [x, y]) as [number, number];
  if (node.type !== 'polygon') {
    const { width, height } = node;
    return [
      at(-near, height / 2),
      at(width + near, height / 2),
      at(width / 2, -near),
      at(width / 2, height + near),
    ];
  }
  const corners = pointsOf(node.points);
  const reach = (node.stroke?.width ?? 0) / 2 + near;
  return corners.slice(node.closed ? 0 : 1).flatMap(([x1, y1], index) => {
    const [x0, y0] = corners.at(node.closed ? index - 1 : index)!;
    const long = Math.hypot(x1 - x0, y1 - y0) || 1;
    const [dx, dy] = [((y1 - y0) / long) * reach, ((x0 - x1) / long) * reach];
    const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
    return [at(x + dx, y + dy), at(x - dx, y - dy)];
  });
}

/** A point the shape is drawn at: of its fill, or in the middle of its line. */
function pointOn(painted: Painted): [number, number] {
  const { node, map } = painted;
  const at = (x: number, y: number) => toFrame(map, [x, y]) as [number, number];
  const { width, height } = node;
  const line = node.type === 'text' ? 0 : (node.stroke?.width ?? 0);
  const filled = node.type === 'text' || node.type === 'image' || node.fill !== null;
  if (node.type !== 'polygon') return at(filled ? width / 2 : line / 2, height / 2);
  const corners = pointsOf(node.points);
  if (node.closed && filled) {
    const mean = (axis: 0 | 1) => corners.reduce((sum, own) => sum + own[axis], 0) / corners.length;
    return at(mean(0), mean(1));
  }
  const halves = corners.slice(1).map(([x, y], index) => {
    const [x0, y0] = corners[index]!;
    return at((x + x0) / 2, (y + y0) / 2);
  });
  // The part of a line that is not played yet can be cut off.
  return halves.find((point) => covers(painted, point)) ?? halves[0]!;
}

const alphaOf = ({ node, opacity }: Painted): number => {
  if (node.type === 'text') return node.colour.a * opacity;
  if (node.type === 'image') return 0;
  const paint = node.fill ?? node.stroke?.colour;
  if (paint === undefined || paint === null) return 0;
  return opacity * (paint.kind === 'colour' ? paint.a : 1);
};

/** The texts and the marks of `found` that do not stand out on `background`. */
function unread({ shapes, texts, scale }: Drawn, background: Rgb): Set<string> {
  const lost = new Set<string>();
  for (const painted of texts) {
    const node = painted.node as TextFrame;
    if (painted.opacity < FAINT) continue;
    const size = node.size * node.shrink * Math.hypot(painted.map.c, painted.map.d) * scale;
    const least = size >= LARGE ? LARGE_TEXT : TEXT;
    const { outline } = node;
    const behind =
      outline === undefined
        ? textPoints(node).map((point) => colourAt(shapes, background, toFrame(painted.map, point)))
        : [over(background, outline.colour, painted.opacity)];
    const worst = Math.min(
      ...behind.map((under) => contrast(under, over(under, node.colour, painted.opacity))),
    );
    if (worst < least) lost.add(`${node.id}`);
  }
  for (const [index, painted] of shapes.entries()) {
    // The rim of a plate or an edge says nothing itself.
    if (alphaOf(painted) < FAINT || painted.node.id?.endsWith('-edge') === true) continue;
    const later = [...shapes.slice(index + 1), ...texts];
    // What something else stands on is a plate, a track or an edge, not a mark.
    if (later.some((other) => covers(painted, pointOn(other)))) continue;
    const colour = colourAt(shapes.slice(0, index + 1), background, pointOn(painted));
    const best = Math.max(
      ...beside(painted, BESIDE / scale).map((point) =>
        contrast(colour, colourAt(shapes, background, point)),
      ),
    );
    if (best < MARK) lost.add(painted.node.id ?? painted.node.type);
  }
  return lost;
}

const STATES = PACK_STATES.filter(({ name }) => ['normal', 'low-health'].includes(name));
const clipsOf = (preset: (typeof PRESETS)[number]) =>
  savedElementClips(preset.parts.tracks).filter(({ styleId }) => manifestOf(styleId) !== undefined);

it.each(PRESETS)('every element of $name can be read on white, grey and black', (preset) => {
  const clips = clipsOf(preset);
  expect(clips.length).toBeGreaterThanOrEqual(11);
  for (const clip of clips) {
    const lost = STATES.flatMap((state) =>
      GROUNDS.flatMap((ground) => [...unread(drawn(clip, state)!, ground)]),
    );
    const element = clip.styleId.replace('builtin:', '');
    expect([...new Set(lost)].sort(), element).toEqual(KNOWN[element] ?? []);
  }
});
