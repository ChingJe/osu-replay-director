/**
 * Boards and readings for the tests of the Rank chase of a look (Arc's when none is named): a
 * leaderboard of hand-written rows that follows the play, the chips a frame draws, and where the
 * ink of the frame's other texts is, measured with the real fonts.
 */
import { expect } from 'vitest';
import { LAYOUT_BOXES } from '../src/style-packs/builtin/sets/geometry.ts';
import { SETS, VARIANT_MANIFESTS } from '../src/style-packs/builtin/sets/index.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';
import type { LookId } from '../src/theme/looks.ts';
import type { ComponentTheme, FontId } from '../src/theme/theme.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { boxesOfIds } from '../../../test-support/frame-node-boxes.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { IDENTITY, compose, corners, own } from '../../../test-support/frame-affine.ts';
import type { Map2 } from '../../../test-support/frame-affine.ts';
import type {
  FrameNode,
  GroupFrame,
  Paint,
  PolygonFrame,
  TextFrame,
} from '../src/style-packs/run/frame-types.ts';
import { modIconRef } from '../src/style-packs/run/mod-icon-items.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import { START, state } from './set-pack-draw.ts';
import { frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';

/** The Rank chase of a look, and what it is drawn with. */
export interface ChaseLook {
  readonly id: LookId;
  readonly manifest: StylePackManifest;
  readonly theme: Readonly<ComponentTheme>;
  readonly measurer: TextMeasurer;
}

export const CHASES: readonly ChaseLook[] = LOOK_IDS.map((id) => {
  const { theme } = SETS.find((tokens) => tokens.id === id)!;
  const styleId = `builtin:leaderboard.${id}-chase`;
  const manifest = VARIANT_MANIFESTS.find((entry) => entry.id === styleId)!;
  return { id, manifest, theme, measurer: fontMeasurer(theme.fonts) };
});
const ARC = CHASES[0]!;
export const CHASE = ARC.manifest;

/** The board as the built-in layout preset draws it, measured with the real fonts. */
export const BOX = {
  width: LAYOUT_BOXES.leaderboard.width,
  height: LAYOUT_BOXES.leaderboard.height,
};
export const real = (at: PackState, look = ARC): PackState => ({
  ...at,
  box: BOX,
  measurer: look.measurer,
});

/** What the rank chase draws in a state, at `time` if given. */
export const draw = (at: PackState, time?: number, look = ARC): FrameNode[] =>
  frameIn(look.manifest, at, look.theme, time);

/** The chips of a frame that show at all, and the one that says how far behind (up) or ahead (down). */
export const shownChips = (nodes: readonly FrameNode[], look = ARC): DrawnChip[] =>
  chipsOf(nodes, look).filter((chip) => chip.opacity > 0);
export const upChip = (nodes: readonly FrameNode[], look = ARC) =>
  shownChips(nodes, look).find((chip) => chip.up);
export const downChip = (nodes: readonly FrameNode[], look = ARC) =>
  shownChips(nodes, look).find((chip) => !chip.up);

/** A row of the website's board, or the play's (`live`). */
function row(
  name: string,
  rank: number | null,
  pp: number | null,
  score: number,
  live = false,
): Item {
  return {
    rank,
    'rank.text': rank === null ? '—' : String(rank),
    name,
    avatar: null,
    pp,
    score,
    'score.total': score,
    accuracy: 0.98,
    'combo.max': 900,
    'count.miss': 0,
    mods: 'HD',
    grade: 'S',
    'grade.colour': colourOfHex('#f1c94a'),
    'accuracy.text': '98.00',
    live,
  };
}

/**
 * A board ranked by `order` that follows the play: the rows `above` it (best first), the play
 * with `you` (its pp, or its score), the rows `below` it. Each other row is given as its value
 * in the order; the other value is made up to keep the same order.
 */
export function chaseBoard(
  order: 'pp' | 'score',
  above: readonly number[],
  you: number | null,
  below: readonly number[],
  more: Partial<PackState> = {},
): PackState {
  const other = (index: number): number =>
    order === 'pp' ? 9_000_000 - index * 10_000 : 700 - index;
  const make = (value: number, index: number, name: string, live = false): Item =>
    order === 'pp'
      ? row(name, index + 1, live ? you : value, other(index), live)
      : row(name, index + 1, live ? 400 : other(index), value, live);
  const rows = [
    ...above.map((value, index) => make(value, index, `Rival ${index + 1}`)),
    make(you ?? 0, above.length, 'Player', true),
    ...below.map((value, index) =>
      make(value, above.length + 1 + index, `Rival ${above.length + 1 + index}`),
    ),
  ];
  const own: Record<string, Value> =
    order === 'pp' ? { pp: you, score: 6_000_000 } : { score: you ?? 0 };
  return state('normal', {
    places: [[START, above.length]],
    ...more,
    values: { 'leaderboard.rows': rows, 'leaderboard.order': order, ...own, ...more.values },
    params: { listMode: 'follow', ...more.params },
  });
}

/** `at` with the mods of every row drawn as two icons of a skin. */
export function withModIcons(at: PackState): PackState {
  const rows = at.values!['leaderboard.rows'] as Item[];
  const icon = (acronym: string): Item => ({
    acronym,
    icon: modIconRef('skin:a', acronym),
    'icon.aspect': 22 / 17,
  });
  return {
    ...at,
    values: {
      ...at.values,
      'leaderboard.rows': rows.map((entry, index) => ({
        ...entry,
        mods: 'HDDT',
        modStart: 2 * index,
        modEnd: 2 * index + 2,
        hasModIcons: true,
      })),
      'leaderboard.rowMods': rows.flatMap(() => [icon('HD'), icon('DT')]),
    },
  };
}

/** A box in the frame's pixels. */
interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/**
 * A chip as drawn: the box of all it draws but its rule (its plates, or on the picture
 * the arrow and the ink of its text), how visible it is, what it says and its colours.
 */
export interface DrawnChip extends Box {
  /** Its opacity, with the opacities of the groups it is in. */
  readonly opacity: number;
  /** Whether the arrow points up: the chip of the row above the play's. */
  readonly up: boolean;
  readonly text: string;
  /** What the text stands on; null on the picture. */
  readonly fill: Paint | null;
  readonly ink: unknown;
  readonly arrowInk: unknown;
  readonly weight: number;
  /** The line beside the chip, in a look that draws one. */
  readonly rule: Box | null;
  /** What of its text reaches under the baseline, on a low plate out of it too. */
  readonly tails: readonly Box[];
  /** Where the chip stands in the window, px of the pack (see `rowsApart`). */
  readonly y: number;
  /** Whether it is the chip under the window, of the entry below the play's row. */
  readonly underWindow: boolean;
  /** How high its text is drawn, px of the frame. */
  readonly textHeight: number;
}

/**
 * How deep the comma and the `p` of a gap reach under the baseline, in sizes of the text, in the
 * fonts the looks write numbers in: from the outlines of the shipped files at the weights used.
 */
const DEPTHS: Readonly<Partial<Record<FontId, Readonly<Record<string, number>>>>> = {
  outfit: { ',': 0.161, p: 0.205 },
  'saira-semi-condensed': { ',': 0.163 },
  nunito: { ',': 0.147, p: 0.189 },
  'jetbrains-mono': { ',': 0.16, p: 0.18 },
};

/** The box of each glyph of `text` that reaches under the baseline, the text's ink being `ink`. */
function tailsOf(text: TextFrame, ink: Box, height: number, look: ChaseLook): Box[] {
  const { size, weight, italic } = text;
  const widthOf = (written: string): number =>
    look.measurer.measure({
      text: written,
      font: 'theme.numbers',
      size,
      weight,
      italic,
      letterSpacing: 0,
      tabular: true,
      shadowDistance: 0,
    }).width;
  const scale = (ink.x1 - ink.x0) / widthOf(text.text);
  return [...text.text].flatMap((glyph, index) => {
    const depth = DEPTHS[look.theme.fonts.numbers]![glyph] ?? 0;
    if (depth === 0) return [];
    const x0 = ink.x0 + widthOf(text.text.slice(0, index)) * scale;
    return [{ x0, x1: x0 + widthOf(glyph) * scale, y0: ink.y1, y1: ink.y1 + depth * height }];
  });
}

const seen = (paint: Paint | null | undefined): paint is Paint =>
  paint != null && (paint.kind !== 'colour' || paint.a > 0);

/** The box of each thing under `node` that shows, by the node's id. */
function partsOf(node: FrameNode, map: Map2): (Box & { id: string })[] {
  const here = compose(map, own(node));
  const box = (points: [number, number][], grow = 0): Box & { id: string } => {
    const [x0, y0, x1, y1] = corners(here, points);
    return { id: node.id!, x0: x0 - grow, y0: y0 - grow, x1: x1 + grow, y1: y1 + grow };
  };
  const rect = (x: number, y: number, width: number, height: number): [number, number][] => [
    [x, y],
    [x + width, y + height],
  ];
  switch (node.type) {
    case 'group':
      return node.children.flatMap((child) => partsOf(child, here));
    case 'rect':
      return seen(node.fill) ? [box(rect(0, 0, node.width, node.height))] : [];
    case 'polygon': {
      const points = Array.from({ length: node.points.length / 2 }, (_, i): [number, number] => [
        node.points[2 * i]!,
        node.points[2 * i + 1]!,
      ]);
      const line = node.stroke !== null && seen(node.stroke.colour) ? node.stroke.width : 0;
      return seen(node.fill) || line > 0
        ? [box(points, (line / 2) * Math.hypot(here.a, here.b))]
        : [];
    }
    case 'text': {
      const { plate } = node;
      return plate != null && seen(plate.fill)
        ? [box(rect(plate.x, plate.y, plate.width, plate.height))]
        : [];
    }
    default:
      throw new Error(`A chip draws a ${node.type}, which this reader does not know`);
  }
}

/** The chips of `nodes`, with where they are in the frame's pixels. */
export function chipsOf(
  nodes: readonly FrameNode[],
  look = ARC,
  map: Map2 = IDENTITY,
  opacity = 1,
): DrawnChip[] {
  return nodes.flatMap((node) => {
    const here = compose(map, own(node));
    const shown = opacity * node.opacity;
    if (node.type !== 'group') return [];
    if (node.id !== 'chip' && node.id !== 'chip-below') {
      return chipsOf(node.children, look, here, shown);
    }
    // The chip under the window has the ids of the others with `-below` after them.
    const end = node.id === 'chip' ? '' : '-below';
    const gap = find([node], `chip-gap${end}`) as TextFrame;
    const arrow = find([node], `chip-arrow-shape${end}`) as PolygonFrame;
    const plate = find([node], `chip-plate${end}`) as TextFrame | undefined;
    const placed = { ...node, opacity: 1, ...placeOf(here) };
    // Down to the baseline: what reaches under it is in the tails.
    const digits = { ...gap, text: gap.text.replace(/[^0-9]/g, '0') };
    const written = readInk([placed], BOX, look.measurer).find((text) => text.id === gap.id)!;
    const flat = readInk([withNode(placed, digits)], BOX, look.measurer);
    const ink = { ...written, y1: flat.find((text) => text.id === gap.id)!.y1 };
    const textHeight = gap.size * scaleUnder(node, gap.id!, here)!;
    const parts = partsOf(node, map);
    const rule = parts.find((part) => part.id === `chip-rule${end}`) ?? null;
    const fill = [gap.plate?.fill, plate?.plate?.fill].find((paint) => seen(paint)) ?? null;
    const drawn = parts.filter((part) => part !== rule);
    const boxes = fill === null ? [ink, ...drawn] : drawn;
    const tip = arrow.points.findIndex((value, at) => at % 2 === 0 && value === 0);
    return [
      {
        x0: Math.min(...boxes.map((box) => box.x0)),
        y0: Math.min(...boxes.map((box) => box.y0)),
        x1: Math.max(...boxes.map((box) => box.x1)),
        y1: Math.max(...boxes.map((box) => box.y1)),
        opacity: shown,
        up: arrow.points[tip + 1]! < 0,
        text: gap.text,
        fill,
        ink: gap.colour,
        arrowInk: arrow.fill ?? arrow.stroke?.colour,
        weight: gap.weight,
        rule,
        tails: tailsOf(gap, ink, textHeight, look),
        y: node.y,
        underWindow: end !== '',
        textHeight,
      },
    ];
  });
}

/** `group` with `node` in the place of the one of its id. */
function withNode(group: GroupFrame, node: FrameNode): GroupFrame {
  const children = group.children.map((child) =>
    child.id === node.id ? node : child.type === 'group' ? withNode(child, node) : child,
  );
  return { ...group, children };
}

/** The place of a node that `map` (moves and scales only) puts its own top left corner with. */
function placeOf(map: Map2) {
  return { x: map.e, y: map.f, originX: 0, originY: 0, scaleX: map.a, scaleY: map.d };
}

/** How much larger than written the node `id` under `node` is drawn, `map` being that of `node`. */
function scaleUnder(node: GroupFrame, id: string, map: Map2): number | undefined {
  for (const child of node.children) {
    const here = compose(map, own(child));
    if (child.id === id) return Math.hypot(here.c, here.d);
    const found = child.type === 'group' ? scaleUnder(child, id, here) : undefined;
    if (found !== undefined) return found;
  }
  return undefined;
}

/** The groups of the rows of the window, and the one of the play. */
export function windowRows(nodes: readonly FrameNode[]): {
  rows: GroupFrame[];
  live: GroupFrame;
} {
  const rows = (find(nodes, 'rows-follow') as GroupFrame).children as GroupFrame[];
  const live = rows.find((group) => texts(group).includes('Player'))!;
  return { rows, live };
}

/** How many rows apart the row of a chip that stands at `chipY` is from the play's row. */
export function rowsApart(chipY: number, live: GroupFrame): number {
  // A chip stands halfway between the play's row's top and its neighbour's bottom: the middle of
  // the two rows' tops, a row lower.
  const liveSlot = live.y / live.height;
  return Math.abs((2 * chipY) / live.height - 2 * liveSlot - 1);
}

function find(nodes: readonly FrameNode[], id: string): FrameNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const found = node.type === 'group' ? find(node.children, id) : undefined;
    if (found !== undefined) return found;
  }
  return undefined;
}

function texts(group: GroupFrame): string[] {
  return group.children.flatMap((child) =>
    child.type === 'text' ? [child.text] : child.type === 'group' ? texts(child) : [],
  );
}

/** A box of ink: a text's, in the frame's pixels. */
export interface Ink extends Box {
  readonly id: string | null;
  readonly text: string;
}

/** Lower-case letters that reach neither over the x-height nor under the baseline. */
const SHORT = /[acemnorsuvwxz]/g;
/**
 * Letters and signs that stay under the capital height though the checker's flat set (`FLAT_GLYPHS`)
 * does not list them: the descending letters, the comma and the dashes. Each is measured as `x`;
 * one that descends is then still held down to the font's depth by `DESCENDING`.
 */
const LOW_SIGNS = /[gpqy,—–]/g;
/** Letters and signs that reach under the baseline. */
const DESCENDING = /[gjpqy,;()/]/;

/**
 * Where the ink of each text of `frame` (other than the chips') is, measured with `measurer`:
 * across, the text's box; down, from the capital height of the letters to the baseline, or to the
 * font's depth under it for a text with a letter that descends. A text with a letter that reaches
 * higher than a capital (an ascender, an accent) is held by its whole font box.
 */
export function inkOf(
  frame: readonly FrameNode[],
  box: { readonly width: number; readonly height: number },
  measurer: TextMeasurer,
): Ink[] {
  return readInk(frame, box, measurer).filter((text) => text.id?.startsWith('chip') !== true);
}

function readInk(
  frame: readonly FrameNode[],
  box: { readonly width: number; readonly height: number },
  measurer: TextMeasurer,
): Ink[] {
  const shown = checkTextBoxes(frame, box, measurer).texts;
  // The same frame with the short letters as `x`: a text of capitals, digits and short letters is
  // then one the checker holds by its glyphs, from the capital height to the baseline.
  const flat = checkTextBoxes(flatten(frame), box, measurer).texts;
  return shown.map((text, index) => {
    const glyphs = flat[index]!.glyphs;
    return {
      id: text.id,
      text: text.text,
      x0: text.x0,
      x1: text.x1,
      y0: glyphs?.y0 ?? text.y0,
      y1: DESCENDING.test(text.text) || glyphs === undefined ? text.y1 : glyphs.y1,
    };
  });
}

function flatten(nodes: readonly FrameNode[]): FrameNode[] {
  return nodes.map((node) => {
    if (node.type === 'text') {
      return { ...node, text: node.text.replace(SHORT, 'x').replace(LOW_SIGNS, 'x') };
    }
    return node.type === 'group' ? { ...node, children: flatten(node.children) } : node;
  });
}

/** How far apart two boxes are: 0 when they touch or overlap, else the shortest way between them. */
function distance(a: Box, b: Box): number {
  const across = Math.max(0, a.x0 - b.x1, b.x0 - a.x1);
  const down = Math.max(0, a.y0 - b.y1, b.y0 - a.y1);
  return Math.hypot(across, down);
}

/** How near what of a chip's text reaches under the baseline comes to any of `ink`. */
export function tailRoom(chip: DrawnChip, ink: readonly Ink[]): number {
  return Math.min(
    Infinity,
    ...chip.tails.flatMap((tail) => ink.map((text) => distance(tail, text))),
  );
}

/**
 * That every chip shown in `nodes` (drawn in `BOX`) more than `faded` is `least` px or more from
 * every text's ink (with `least` 0: does not touch one) and clear of the mods, and that its commas
 * touch no text. Returns how many chips it looked at.
 */
export function expectClear(
  nodes: readonly FrameNode[],
  where: string,
  least = 2,
  faded = 0,
  look = ARC,
): number {
  const ink = inkOf(nodes, BOX, look.measurer);
  const mods = boxesOfIds(nodes, new Set(['mods-follow', 'mod-follow'])).map(
    ([x0, y0, x1, y1]) => ({
      x0,
      y0,
      x1,
      y1,
    }),
  );
  let checked = 0;
  for (const chip of shownChips(nodes, look).filter((shown) => shown.opacity > faded)) {
    for (const part of chip.rule === null ? [chip] : [chip, chip.rule]) {
      for (const text of ink) {
        const apart = distance(part, text);
        const what = `${where}: chip "${chip.text}" and "${text.text}"`;
        if (least > 0) expect(apart, what).toBeGreaterThanOrEqual(least);
        else expect(apart, what).toBeGreaterThan(0);
      }
      for (const box of mods)
        expect(distance(part, box), `${where}: chip and mods`).toBeGreaterThan(0);
    }
    for (const text of ink) {
      const what = `${where}: the commas of chip "${chip.text}" and "${text.text}"`;
      expect(tailRoom(chip, [text]), what).toBeGreaterThan(0);
    }
    if (look === ARC) expect(chip.x1, where).toBeCloseTo(BOX.width, 5);
    expect(chip.x1, where).toBeLessThanOrEqual(BOX.width + 1e-6);
    expect(chip.x1 - chip.x0, where).toBeLessThanOrEqual(100);
    checked += 1;
  }
  return checked;
}
