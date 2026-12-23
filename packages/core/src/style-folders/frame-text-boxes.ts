/**
 * The text box checker: where the texts of a frame are drawn, as boxes in the frame's own pixels,
 * and what is wrong with them. A pure function of the frame (the nodes a style pack resolves to,
 * texts already measured), so the same checker runs on the fixed-width font of the unit tests,
 * on a pessimistic one, and on the real fonts of the renderer.
 *
 * Rules (every length in the frame's pixels; `TOLERANCE` is the slack on each edge):
 *  - `same-row`: two texts whose vertical ranges overlap by more than half the shorter one's
 *    height are in one row, and must not overlap horizontally.
 *  - `stacked`: any other two texts must not overlap once each box is cut by `ROW_INSET` of its
 *    height at the top and the bottom (a font's box is taller than its glyphs, and lines are
 *    set tight on purpose).
 *  - `outside-pack`: a text must be inside the pack's box.
 *  - `clipped`: a text under a group that clips must be inside the group's box (a text wholly
 *    outside it is not drawn and is not looked at).
 *  - `outside-backing`: a text drawn on a rectangle (a plate, a panel, a label board) must be
 *    inside the smallest such rectangle that holds the text's centre and is not just a hairline
 *    under it; a text's own plate counts too.
 *  - `squashed`: a text shrunk to less than `MIN_SHRINK` of its width (`maxWidth`).
 *
 * The vertical range of a text is its font box (taller than its glyphs: it reaches the accents
 * above and the descenders below) unless the checker is given a measurer and every letter of the
 * text is one that has neither, a capital (but not `J` or `Q`), a digit or a plain sign, on one
 * line: then it is the range of the glyphs, from just under the baseline to the capital height
 * (`glyphs` of the box), so that a big grade letter or a count does not "overlap" what is drawn
 * under its empty descender space or beside its empty accent space. The rules on the vertical
 * range are `same-row`, `stacked`, `outside-pack`, `clipped` and `outside-backing`.
 * A text made smaller for its letter spacing (`fitScale`, from `fitSpacing`) is checked by the box
 * it is drawn in, which the frame already holds; it is not squashed, and the report lists it.
 * A text shrunk to less than `WATCH_SHRINK` is not wrong, but is reported (`squeezed`) for a
 * look at the picture. What is not drawn (the node or a parent is transparent, or the text's
 * colour is) is left out, and so are texts with nothing in them.
 */
import { ALIGN_SHARE } from '../style-packs/run/text-lines.ts';
import type {
  FrameNode,
  GroupFrame,
  RectFrame,
  TextFrame,
} from '../style-packs/run/frame-types.ts';
import type { TextMeasurer } from '../style-packs/run/text-measure.ts';
import { IDENTITY, compose, corners, own } from './frame-affine.ts';
import type { Map2 } from './frame-affine.ts';

/** Slack on every edge, px. */
const TOLERANCE = 0.5;
/** The share of a text's height cut off at the top and at the bottom before stacked texts are compared. */
const ROW_INSET = 0.15;
/** The share of a text's height its box may stick out of what holds it: the font's box is taller than its glyphs. */
const EDGE_INSET = 0.1;
/** The least a text may be shrunk to (a share of its width); under it the check fails. The built-in styles' `READABLE_SHRINK` is kept equal to it. */
const MIN_SHRINK = 0.55;
/** A text shrunk to less than this is listed for a look. */
const WATCH_SHRINK = 0.7;

/** How far a text may reach out of its backing, px: a plate is drawn with room round the font's box, and a hair of overshoot is not an overflow. */
const BACKING_SLACK = 2;
/** How many steps along a text's width the backing is sampled at. */
const SAMPLES = 24;
/**
 * A rectangle thinner than this share of the text's height is a rule or a bar under it, not
 * something it is drawn on. (How much of the text it covers does not matter: a text twice as wide
 * as its plate is the case to find, not one that has no plate.)
 */
const BACKING_MIN_THICKNESS = 0.3;

export type TextRule =
  'same-row' | 'stacked' | 'outside-pack' | 'clipped' | 'outside-backing' | 'squashed';

/** A text as drawn: its box in the frame's pixels and what names it. */
export interface TextBox {
  /** The node's id, or null. */
  readonly id: string | null;
  readonly text: string;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly shrink: number;
  /** The share a text is made smaller to for its letter spacing (1: not). */
  readonly fitScale: number;
  /** The font size the node says, px: before any shrink or `fitScale` that scales the drawn text. */
  readonly size: number;
  /** How many lines the text is drawn in (1 for a text that is not wrapped). */
  readonly lines: number;
  /**
   * The range the glyphs take vertically, in the frame's pixels, where it is known to be lower
   * than the box (see the head of this file); left out for a text measured by its box.
   */
  readonly glyphs?: { readonly y0: number; readonly y1: number };
  /** Where the tails of a number's commas end, in the frame's pixels (no rule reads it); left out for a text with none. */
  readonly commas?: number;
}

/** The share of the text's height the round letters reach beyond the baseline and the capital height. */
export const OVERSHOOT = 0.025;
/**
 * The letters whose glyphs stay between the baseline and the capital height (a digit stands as
 * high as a capital) in every shipped font but Newsreader, whose serifs and round letters reach up
 * to 4 % of the box past the capital `H`: a text in it is held by its box. The slash is not here: it
 * dips under the baseline and rises over the capital height in most fonts.
 */
export const FLAT_GLYPHS = /^[A-IK-PR-Z0-9 .:#%+\-x×]+$/u;

/** How far a comma reaches under the baseline at a weight up to 400, 700 and 900, in sizes of the text. */
const COMMA_DEPTH: Readonly<Record<string, readonly [number, number, number]>> = {
  inter: [0.141, 0.157, 0.172],
  outfit: [0.141, 0.172, 0.188],
  nunito: [0.125, 0.141, 0.157],
  newsreader: [0.172, 0.172, 0.188],
  'saira-semi-condensed': [0.141, 0.157, 0.172],
  'jetbrains-mono': [0.172, 0.172, 0.172],
};

export interface Violation {
  readonly rule: TextRule;
  /** The id of the text (or `text` when the node has none), and of the other for a pair. */
  readonly a: string;
  readonly b: string | null;
  /** The numbers, for the message. */
  readonly detail: string;
}

export interface TextReport {
  readonly texts: readonly TextBox[];
  readonly violations: readonly Violation[];
  /** Texts shrunk to between `MIN_SHRINK` and `WATCH_SHRINK`, one line each. */
  readonly squeezed: readonly string[];
  /** Texts made smaller for their letter spacing (`fitScale` below 1), one line each. */
  readonly fitted: readonly string[];
}

/** A rectangle of the frame that a text may be drawn on, in the frame's pixels. */
interface Backing {
  readonly id: string | null;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  /** Where in the frame's drawing order it is drawn; a text is on it when it comes later. */
  readonly order: number;
  /** What it is filled with, as text: rectangles of one paint that touch are one plate. */
  readonly paint: string;
}

interface Edges {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

interface Walk {
  readonly measurer: TextMeasurer | null;
  /** The shipped font each role of the theme stands for. */
  readonly fonts: Readonly<Record<string, string>>;
  readonly texts: (TextBox & { readonly order: number; readonly clips: readonly Edges[] })[];
  readonly backings: Backing[];
  readonly plates: Map<TextBox, Backing>;
  order: number;
}

const ANCHOR_Y = { top: 0, middle: 0.5, baseline: 0, bottom: 1 } as const;

/**
 * The box a text's glyphs take, in the text node's own coordinates. Not the layout box of
 * `nodeBox` (`frame-fit.ts`): that one is the box a group hugs or centres, which for a text with a
 * box of its own is the node's whole box. Here the question is where the glyphs are drawn inside
 * it (`placeText` in the renderer holds them by the node's alignment), which is what can run into
 * another text.
 */
function localBox(node: TextFrame): Edges {
  if (node.lines.length > 0) {
    return {
      x0: Math.min(...node.lines.map((line) => line.x)),
      y0: Math.min(...node.lines.map((line) => line.y)),
      x1: Math.max(...node.lines.map((line) => line.x + line.width)),
      y1: Math.max(...node.lines.map((line) => line.y + line.height)),
    };
  }
  const across = ALIGN_SHARE[node.align];
  const height = node.ascent + node.descent;
  // A cap edge moves the glyphs from where the font's box holds them.
  const x0 = (node.width - node.textWidth) * across + (node.capEdge?.shiftX ?? 0);
  const y0 =
    (node.valign === 'baseline'
      ? node.height - node.ascent
      : node.height * ANCHOR_Y[node.valign] - height * ANCHOR_Y[node.valign]) +
    (node.capEdge?.shiftY ?? 0);
  return { x0, y0, x1: x0 + node.textWidth, y1: y0 + height };
}

/**
 * The range of `node`'s glyphs in the node's own coordinates (top, bottom) when they are only the
 * flat ones the capital height tells, else null.
 */
function glyphRange(
  node: TextFrame,
  measurer: TextMeasurer | null,
  fonts: Readonly<Record<string, string>>,
): [number, number] | null {
  if (measurer === null || node.lines.length > 0 || node.wrap) return null;
  if ((fonts[node.font] ?? node.font) === 'newsreader') return null;
  if (node.lineHeight !== undefined || node.ascent <= 0) return null;
  const shown = node.uppercase ? node.text.toUpperCase() : node.text;
  if (!FLAT_GLYPHS.test(shown)) return null;
  const metrics = measurer.measure({
    text: shown,
    font: node.font,
    size: node.size,
    weight: node.weight,
    ...(node.italic === true ? { italic: true } : {}),
    letterSpacing: node.letterSpacing,
    tabular: node.tabular,
    shadowDistance: 0,
  });
  if (metrics.capHeight <= 0 || metrics.ascent <= 0) return null;
  // The text as drawn is the measured one at some scale (shrunk in both directions, or fitted).
  const scale = node.ascent / metrics.ascent;
  const height = node.ascent + node.descent;
  const baseline = localBox(node).y0 + node.ascent;
  return [baseline - metrics.capHeight * scale - height * OVERSHOOT, baseline + height * OVERSHOOT];
}

/** The y the commas of a number on one line reach, in the node's own pixels; null for other texts. */
function commaTail(node: TextFrame, fonts: Readonly<Record<string, string>>): number | null {
  const depths = COMMA_DEPTH[fonts[node.font] ?? node.font];
  if (depths === undefined || !/\d,\d/.test(node.text) || node.lines.length > 0) return null;
  const depth = depths[node.weight <= 400 ? 0 : node.weight <= 700 ? 1 : 2];
  // A text squeezed in width only keeps the height of its letters.
  const scale = (node.shrinkBoth === true ? node.shrink : 1) * (node.fitScale ?? 1);
  return localBox(node).y0 + node.ascent + depth * node.size * scale;
}

/** Whether `map` keeps horizontal and vertical lines so: a quarter turn or none. */
function isAxisAligned(map: Map2): boolean {
  const flat = Math.abs(map.b) < 1e-6 && Math.abs(map.c) < 1e-6;
  const quarter = Math.abs(map.a) < 1e-6 && Math.abs(map.d) < 1e-6;
  return flat || quarter;
}

function opaque(colour: { readonly a: number } | null | undefined): boolean {
  return colour !== null && colour !== undefined && colour.a > 0;
}

/** Whether a fill shows (a colour with alpha, or a gradient with a stop that has). */
function fills(fill: RectFrame['fill']): boolean {
  if (fill === null) return false;
  return fill.kind === 'colour' ? fill.a > 0 : fill.stops.some((stop) => stop.colour.a > 0);
}

function walk(
  nodes: readonly FrameNode[],
  parent: Map2,
  opacity: number,
  clips: readonly Edges[],
  into: Walk,
): void {
  for (const node of nodes) {
    into.order += 1;
    const order = into.order;
    const map = compose(parent, own(node));
    const shown = opacity * node.opacity;
    if (shown <= 0.001) continue;
    if (node.type === 'group') {
      const inside = node.clip ? [...clips, boxOf(map, node)] : clips;
      walk(node.children, map, shown, inside, into);
      continue;
    }
    if (node.type === 'rect') {
      if (isAxisAligned(map) && fills(node.fill)) {
        const edges = boxOf(map, node);
        into.backings.push({ id: node.id, ...edges, order, paint: JSON.stringify(node.fill) });
      }
      continue;
    }
    if (node.type !== 'text' || node.text === '' || !opaque(node.colour)) continue;
    const local = localBox(node);
    const [x0, y0, x1, y1] = corners(map, [
      [local.x0, local.y0],
      [local.x1, local.y0],
      [local.x1, local.y1],
      [local.x0, local.y1],
    ]);
    const range = glyphRange(node, into.measurer, into.fonts);
    let glyphs: TextBox['glyphs'];
    if (range !== null) {
      const [, top, , bottom] = corners(map, [
        [local.x0, range[0]],
        [local.x1, range[1]],
      ]);
      glyphs = { y0: top, y1: bottom };
    }
    const tail = commaTail(node, into.fonts);
    const text = {
      id: node.id,
      text: node.text,
      x0,
      y0,
      x1,
      y1,
      shrink: node.shrink,
      fitScale: node.fitScale ?? 1,
      size: node.size,
      lines: Math.max(1, node.lines.length),
      ...(glyphs === undefined ? {} : { glyphs }),
      ...(tail === null ? {} : { commas: corners(map, [[local.x0, tail]])[3] }),
      order,
      clips,
    };
    into.texts.push(text);
    const plate = node.plate;
    if (plate !== undefined && isAxisAligned(map) && fills(plate.fill)) {
      const [p0, q0, p1, q1] = corners(map, [
        [plate.x, plate.y],
        [plate.x + plate.width, plate.y + plate.height],
      ]);
      into.plates.set(text, {
        id: node.id,
        x0: p0,
        y0: q0,
        x1: p1,
        y1: q1,
        order,
        paint: JSON.stringify(plate.fill),
      });
    }
  }
}

/** The box `node` takes (`width` by `height` from its origin) after `map`. */
function boxOf(map: Map2, node: GroupFrame | RectFrame): Edges {
  const [x0, y0, x1, y1] = corners(map, [
    [0, 0],
    [node.width, 0],
    [node.width, node.height],
    [0, node.height],
  ]);
  return { x0, y0, x1, y1 };
}

const label = (box: TextBox): string => box.id ?? 'text';

const px = (value: number): string => value.toFixed(1);

/** How far the text's box sticks out of `edges` (a share of its height off the top and bottom is let go); 0 when inside. */
function stickingOut(box: TextBox, edges: Edges): number {
  const [top, bottom] = vertical(box, EDGE_INSET);
  return Math.max(edges.x0 - box.x0, box.x1 - edges.x1, edges.y0 - top, bottom - edges.y1);
}

/**
 * The vertical range of `box` that counts: its glyphs where they are known, else its box less
 * `inset` of its height at the top and at the bottom.
 */
function vertical(box: TextBox, inset: number): [number, number] {
  if (box.glyphs !== undefined) return [box.glyphs.y0, box.glyphs.y1];
  const height = box.y1 - box.y0;
  return [box.y0 + height * inset, box.y1 - height * inset];
}

/** The width and the height by which two boxes overlap (negative: apart), the vertical one after `inset`. */
function overlap(first: TextBox, second: TextBox, inset: number): [number, number] {
  const [top1, bottom1] = vertical(first, inset);
  const [top2, bottom2] = vertical(second, inset);
  return [
    Math.min(first.x1, second.x1) - Math.max(first.x0, second.x0),
    Math.min(bottom1, bottom2) - Math.max(top1, top2),
  ];
}

/** Whether two boxes are one text drawn twice (a shadow or a glow drawn as a second text). */
function sameDrawing(first: TextBox, second: TextBox): boolean {
  return (
    first.text === second.text &&
    Math.abs(first.x0 - second.x0) < 4 &&
    Math.abs(first.y0 - second.y0) < 4 &&
    Math.abs(first.x1 - second.x1) < 4 &&
    Math.abs(first.y1 - second.y1) < 4
  );
}

function holds(outer: Backing, inner: Backing): boolean {
  return (
    outer.x0 <= inner.x0 && outer.x1 >= inner.x1 && outer.y0 <= inner.y0 && outer.y1 >= inner.y1
  );
}

/** The rectangles that make up the plate `first` is a part of: those of one paint that touch it, one way or another, and are drawn before the text. */
function plateOf(first: Backing, backings: readonly Backing[], before: number): Backing[] {
  const parts = [first];
  for (let at = 0; at < parts.length; at += 1) {
    const part = parts[at]!;
    for (const other of backings) {
      if (parts.includes(other) || other.paint !== first.paint || other.order >= before) continue;
      // A rectangle behind the plate that holds it whole is a panel, not part of the plate.
      if (holds(other, first)) continue;
      const touches =
        other.x0 <= part.x1 + TOLERANCE &&
        other.x1 >= part.x0 - TOLERANCE &&
        other.y0 <= part.y1 + TOLERANCE &&
        other.y1 >= part.y0 - TOLERANCE;
      if (touches) parts.push(other);
    }
  }
  return parts;
}

/** How far the glyphs' box (less the font's slack above and below) reaches out of the union of `parts`; 0 when inside. */
function reachOutside(box: TextBox, parts: readonly Backing[]): number {
  const [top, bottom] = vertical(box, EDGE_INSET);
  const outside = (x: number, y: number): number =>
    Math.min(
      ...parts.map((part) => Math.max(part.x0 - x, x - part.x1, part.y0 - y, y - part.y1, 0)),
    );
  let worst = 0;
  for (let column = 0; column <= SAMPLES; column += 1) {
    const x = box.x0 + ((box.x1 - box.x0) * column) / SAMPLES;
    for (const y of [top, (top + bottom) / 2, bottom]) {
      worst = Math.max(worst, outside(x, y));
    }
  }
  return worst;
}

/**
 * The rectangle `box` is drawn on, if any: the smallest one drawn before it that holds its centre
 * and is not a hairline, however much of the text it covers.
 */
function backingOf(
  box: TextBox & { readonly order: number },
  backings: readonly Backing[],
): Backing | null {
  const height = box.y1 - box.y0;
  const centreX = (box.x0 + box.x1) / 2;
  const centreY = (box.y0 + box.y1) / 2;
  let best: Backing | null = null;
  for (const backing of backings) {
    if (backing.order >= box.order) continue;
    if (centreX < backing.x0 || centreX > backing.x1) continue;
    if (centreY < backing.y0 || centreY > backing.y1) continue;
    if (Math.min(backing.x1 - backing.x0, backing.y1 - backing.y0) < height * BACKING_MIN_THICKNESS)
      continue;
    const area = (backing.x1 - backing.x0) * (backing.y1 - backing.y0);
    if (
      best === null ||
      area < (best.x1 - best.x0) * (best.y1 - best.y0) ||
      // The same size: the one drawn last is the one the text is on.
      (area === (best.x1 - best.x0) * (best.y1 - best.y0) && backing.order > best.order)
    )
      best = backing;
  }
  return best;
}

/**
 * Checks the texts of `frame`, a frame of a pack whose box is `pack`. With `measurer` (the one
 * the frame was laid out with) a text of flat letters is held by its glyphs, not its font box.
 */
export function checkTextBoxes(
  frame: readonly FrameNode[],
  pack: { readonly width: number; readonly height: number },
  measurer: TextMeasurer | null = null,
  fonts: Readonly<Record<string, string>> = {},
): TextReport {
  const found: Walk = { measurer, fonts, texts: [], backings: [], plates: new Map(), order: 0 };
  walk(frame, IDENTITY, 1, [], found);
  const violations: Violation[] = [];
  const squeezed: string[] = [];
  const fitted: string[] = [];
  const add = (rule: TextRule, a: TextBox, b: TextBox | null, detail: string): void => {
    violations.push({ rule, a: label(a), b: b === null ? null : label(b), detail });
  };

  const drawn = found.texts.filter((box) => {
    // A text wholly outside a group that clips is not drawn.
    return box.clips.every(
      (clip) => box.x1 > clip.x0 && box.x0 < clip.x1 && box.y1 > clip.y0 && box.y0 < clip.y1,
    );
  });

  for (const box of drawn) {
    const where = `"${box.text.slice(0, 24)}" [${px(box.x0)}, ${px(box.y0)}] to [${px(box.x1)}, ${px(box.y1)}]`;
    const outPack = stickingOut(box, { x0: 0, y0: 0, x1: pack.width, y1: pack.height });
    if (outPack > TOLERANCE) {
      add(
        'outside-pack',
        box,
        null,
        `${where} sticks out of ${pack.width}x${pack.height} by ${px(outPack)}`,
      );
    }
    for (const clip of box.clips) {
      const out = stickingOut(box, clip);
      if (out > TOLERANCE) add('clipped', box, null, `${where} is cut by its group by ${px(out)}`);
    }
    const plate = found.plates.get(box);
    const backing = plate ?? backingOf(box, found.backings);
    if (backing !== null) {
      const parts = plate === undefined ? plateOf(backing, found.backings, box.order) : [plate];
      const out = reachOutside(box, parts);
      if (out > BACKING_SLACK) {
        add(
          'outside-backing',
          box,
          null,
          `${where} sticks out of its backing ${backing.id ?? 'rect'} by ${px(out)}`,
        );
      }
    }
    if (box.fitScale < 1) {
      fitted.push(`${label(box)} ${where} is made smaller to ${box.fitScale.toFixed(2)}`);
    }
    if (box.shrink < MIN_SHRINK) {
      add('squashed', box, null, `${where} is shrunk to ${box.shrink.toFixed(2)}`);
    } else if (box.shrink < WATCH_SHRINK) {
      squeezed.push(`${label(box)} ${where} is shrunk to ${box.shrink.toFixed(2)}`);
    }
  }

  for (const [at, first] of drawn.entries()) {
    for (const second of drawn.slice(at + 1)) {
      if (sameDrawing(first, second)) continue;
      const [across, down] = overlap(first, second, 0);
      if (across <= TOLERANCE || down <= 0) continue;
      const range = (box: TextBox): number => {
        const [top, bottom] = vertical(box, 0);
        return bottom - top;
      };
      const shorter = Math.min(range(first), range(second));
      const named = `"${first.text.slice(0, 20)}" and "${second.text.slice(0, 20)}"`;
      if (down > shorter / 2) {
        add('same-row', first, second, `${named} overlap by ${px(across)} across`);
        continue;
      }
      const [, insetDown] = overlap(first, second, ROW_INSET);
      if (insetDown > TOLERANCE) {
        add(
          'stacked',
          first,
          second,
          `${named} overlap by ${px(across)} across, ${px(insetDown)} down`,
        );
      }
    }
  }
  return { texts: drawn, violations, squeezed, fitted };
}
