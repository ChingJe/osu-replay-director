/**
 * Which shapes of a style pack are drawn as a picture with smooth edges, and what that picture is:
 * its size, where the shape's box lies in it, and, for a plain box, the borders that let
 * one small picture stand for the box at any size (a nine-slice). The plan is plain data worked
 * out from a shape's own properties and the density it is drawn at, with no canvas and no display
 * objects, so that it can be tested alone; `shape-raster.ts` draws a plan.
 *
 * A texture depends on the shape's properties and the density alone, never on where the shape is
 * or what time it is: a shape that moves or fades in is not drawn again, and a seek draws the same
 * pixels as playing to the same place.
 */

import type {
  Colour,
  EllipseFrame,
  FrameShadow,
  FrameStroke,
  Paint,
  PolygonFrame,
  Radii,
  RectFrame,
  TextPlate,
} from '@ord/core';

/** A rectangle (a node's, or the plate behind a text), drawn with its fill, stroke and shadow. */
export interface BoxShape {
  readonly kind: 'box';
  readonly width: number;
  readonly height: number;
  readonly radius: Radii;
  readonly fill: Paint | null;
  readonly stroke: FrameStroke | null;
  readonly shadow: FrameShadow | null;
}

export interface EllipseShape {
  readonly kind: 'ellipse';
  readonly width: number;
  readonly height: number;
  readonly fill: Paint | null;
  readonly stroke: FrameStroke | null;
}

export interface PolygonShape {
  readonly kind: 'polygon';
  readonly width: number;
  readonly height: number;
  readonly points: readonly number[];
  readonly closed: boolean;
  readonly linePoints?: readonly number[];
  readonly fill: Paint | null;
  readonly stroke: PolygonFrame['stroke'];
  /**
   * Set for the parallelogram of a slanted plate (its points are those of {@link slantedPoints}):
   * its stroke is then a band of the stroke's width inside the outline, as a rectangle plate's is,
   * and not drawn along the points as a polygon's is.
   */
  readonly slant?: number;
}

/**
 * The corners of a parallelogram whose box is `width`×`height` and whose top edge is moved right
 * by `slant`, clockwise from the top left.
 */
function slantedPoints(width: number, height: number, slant: number): number[] {
  return [slant, 0, width, 0, width - slant, height, 0, height];
}

export type RasterShape = BoxShape | EllipseShape | PolygonShape;

/** What a picture of a shape is: see {@link planShape} and {@link planSliced}. */
export interface TexturePlan {
  /** Names what the picture shows: two plans with one key draw the same pixels. */
  readonly key: string;
  /** What is drawn into the picture (a sliced plan draws the box at its smallest size). */
  readonly shape: RasterShape;
  /**
   * The colour the picture is shown in, when it is drawn white: a shape that is a plain fill is one
   * picture for every colour, tinted by its sprite. Null for a picture that has its colours in it.
   */
  readonly tint: Colour | null;
  /** Texels per pixel of the pack, a multiple of 1/1024. */
  readonly density: number;
  readonly width: number;
  readonly height: number;
  /** Where the shape's own top left is in the picture, texels (a whole number). */
  readonly originX: number;
  readonly originY: number;
  /** Texels of the picture right of and below the box's far edges (the stroke, the shadow, 1 more). */
  readonly padRight: number;
  readonly padBottom: number;
  /**
   * The borders of the nine-slice, texels, each counted from the picture's edge; null for a
   * picture that is drawn as it is.
   */
  readonly slice: {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
  } | null;
}

/** The side of the largest picture, texels: a shape that would be larger is drawn less finely. */
export const MAX_TEXTURE_SIDE = 4096;

/** The pack's own pixels are drawn at density a multiple of this fraction (1 and 2 stay exact). */
const DENSITY_STEP = 1024;

/**
 * The density ladder of a shape inside an animated group: the density is the root's times a power
 * of 2^(1/this), so that a group scale that moves through a range (a pop from 0.86 to 1.2 and
 * back) shows a few pictures and not a new one every frame.
 */
const LADDER_STEPS_PER_OCTAVE = 4;

/** The smallest scale, from the root's density, a shape is drawn at: the ladder stops there. */
const LADDER_FLOOR = 1 / 64;

/**
 * The device pixels per pixel of the pack a shape is drawn at, when it needs `needed` (the root's
 * `root` times the scale of the groups it is in, and its own): `root` times the next step of a
 * ladder at or above that. A picture drawn a little larger than needed is shown a little smaller
 * and stays sharp; a picture drawn at the needed density only would be a new picture in every frame
 * of an animated scale. A shape that is not scaled is drawn at `root` exactly.
 */
export function steppedPerUnit(needed: number, root: number): number {
  const ratio = needed / root;
  if (!(ratio > 0) || !Number.isFinite(ratio)) return root;
  const steps = Math.ceil(
    LADDER_STEPS_PER_OCTAVE * Math.log2(Math.max(ratio, LADDER_FLOOR)) - 1e-6,
  );
  return root * 2 ** (steps / LADDER_STEPS_PER_OCTAVE);
}

/** The density a shape in a node whose pixels are `perUnit` device pixels is drawn at. */
export function densityOf(perUnit: number): number {
  const stepped = Math.round(perUnit * DENSITY_STEP) / DENSITY_STEP;
  return stepped > 0 ? stepped : 1 / DENSITY_STEP;
}

/** Whether a fill shows nothing: none, or a plain colour that is clear. */
function clear(fill: Paint | null): boolean {
  return fill === null || (fill.kind === 'colour' && !(fill.a > 0));
}

/**
 * Device pixels to a pixel of the pack along each axis of a node, with every scale above it and
 * its own (see `axisPixels`): what tells whether a box with square corners lands on whole pixels.
 */
export interface AxisPixels {
  readonly x: number;
  readonly y: number;
}

/**
 * How far a number of device pixels may be from a whole one and still count as whole: a size
 * worked out by an expression, or scaled by 2/3, misses a whole number by the last bits of a float.
 */
const WHOLE_TOLERANCE = 1e-6;

/** Whether `size` pixels of the pack are a whole number of device pixels at `perUnit` to a pixel. */
export function wholePixels(size: number, perUnit: number): boolean {
  const pixels = size * perUnit;
  return Math.abs(pixels - Math.round(pixels)) <= WHOLE_TOLERANCE;
}

/**
 * How far from a box's edge, inwards, each edge of the band its stroke covers lies (negative out
 * of the box), as `strokeRect` lays the line in `pack-shapes.ts`: an inside line is held to half
 * the short side.
 */
function strokeEdges(stroke: FrameStroke, width: number, height: number): number[] {
  const align = stroke.align ?? 'inside';
  if (align === 'inside') return [0, Math.min(stroke.width, width / 2, height / 2)];
  if (align === 'center') return [-stroke.width / 2, stroke.width / 2];
  if (align === 'outside') return [-stroke.width, 0];
  return [0, stroke.width];
}

/**
 * Whether a box with square corners, not turned, has every edge it draws a whole number of device
 * pixels from every other: its sides, and the edges of its stroke's band. Such a box, put on the
 * pixel grid, covers whole pixels, and a Graphics draws it exactly. One that is a part of a pixel
 * off (a line of 1 pixel of the pack at 720p is two thirds of a device pixel wide) is cut by the
 * pixel centres without antialiasing: it shows thicker or thinner than it is, or not at all. The
 * view does not know where a node falls on the device's pixels (the host puts a pack at a part of
 * a pixel, and a picture must not depend on its place), so this goes by size alone; a box that
 * lands on whole pixels has a whole size, so it is drawn as before.
 */
function onWholePixels(
  width: number,
  height: number,
  stroke: FrameStroke | null,
  pixels: AxisPixels,
): boolean {
  if (!wholePixels(width, pixels.x) || !wholePixels(height, pixels.y)) return false;
  if (stroke === null) return true;
  return strokeEdges(stroke, width, height).every(
    (edge) => wholePixels(edge, pixels.x) && wholePixels(edge, pixels.y),
  );
}

/**
 * The shape a box is drawn as, or null when it stays a plain Graphics: a box with a rounded
 * corner has a curve to smooth, and a square-cornered one that is not on whole device pixels has
 * edges between them (see `onWholePixels`); one that shows nothing has no picture.
 */
function rasterBox(
  width: number,
  height: number,
  radius: Radii,
  fill: Paint | null,
  stroke: FrameStroke | null,
  shadow: FrameShadow | null,
  pixels: AxisPixels,
): BoxShape | null {
  if (clear(fill) && stroke === null && shadow === null) return null;
  if (!radius.some((corner) => corner > 0)) {
    if (!(width > 0 && height > 0) || onWholePixels(width, height, stroke, pixels)) return null;
  }
  return { kind: 'box', width, height, radius, fill, stroke, shadow };
}

/**
 * The shape a rectangle is drawn as, at `pixels` device pixels to a pixel of the pack along each
 * axis, or null when it stays a plain Graphics (see `rasterBox`).
 */
export function rasterRect(node: RectFrame, pixels: AxisPixels): BoxShape | null {
  return rasterBox(
    node.width,
    node.height,
    node.radius,
    node.fill,
    node.stroke,
    node.shadow,
    pixels,
  );
}

/**
 * The shape the border of a picture is drawn as (its stroke over a box of `width`×`height` with
 * `radius`, with no fill), or null when it stays a plain Graphics or there is none to draw.
 */
export function rasterBorder(
  stroke: FrameStroke | null,
  width: number,
  height: number,
  radius: Radii,
  pixels: AxisPixels,
): BoxShape | null {
  if (stroke === null || !(width > 0 && height > 0)) return null;
  return rasterBox(width, height, radius, null, stroke, null, pixels);
}

/**
 * The shape a text's plate is drawn as; null for a plate with square corners. A slanted plate is
 * one polygon (its parallelogram drawn in one go, so that no seam shows inside it).
 */
export function rasterPlate(plate: TextPlate): BoxShape | PolygonShape | null {
  const { width, height, slant } = plate;
  if (slant !== undefined && slant > 0) {
    return {
      kind: 'polygon',
      width,
      height,
      points: slantedPoints(width, height, slant),
      closed: true,
      fill: plate.fill,
      stroke: plate.stroke,
      slant,
    };
  }
  if (!(plate.radius > 0)) return null;
  const r = plate.radius;
  return {
    kind: 'box',
    width: plate.width,
    height: plate.height,
    radius: [r, r, r, r],
    fill: plate.fill,
    stroke: plate.stroke,
    shadow: null,
  };
}

export function rasterEllipse(node: EllipseFrame): EllipseShape | null {
  if (clear(node.fill) && node.stroke === null) return null;
  return {
    kind: 'ellipse',
    width: node.width,
    height: node.height,
    fill: node.fill,
    stroke: node.stroke,
  };
}

export function rasterPolygon(node: PolygonFrame): PolygonShape | null {
  if (node.points.length < 4) return null;
  // A polygon's fill shows only when it is closed.
  if ((!node.closed || clear(node.fill)) && node.stroke === null) return null;
  return {
    kind: 'polygon',
    width: node.width,
    height: node.height,
    points: node.points,
    closed: node.closed,
    ...(node.linePoints === undefined ? {} : { linePoints: node.linePoints }),
    fill: node.fill,
    stroke: node.stroke,
  };
}

/** How far a box's stroke reaches outside its edge: the path is `out` out and the line is `width` wide. */
function strokeReach(stroke: FrameStroke | null): number {
  if (stroke === null) return 0;
  const align = stroke.align ?? 'inside';
  if (align === 'center') return stroke.width / 2;
  if (align === 'outside') return stroke.width;
  return 0;
}

/** Half the blur: the farthest a shadow's layers grow past the shadow's own outline. */
const shadowGrow = (shadow: FrameShadow): number => (shadow.blur === 0 ? 0 : shadow.blur / 2);

/**
 * How far past the polygon's points its stroke reaches: half the line, more at a sharp mitred
 * corner (up to the miter limit the renderer uses, 10) and at a square cap.
 */
function lineReach(shape: PolygonShape): number {
  const stroke = shape.stroke;
  if (stroke === null) return 0;
  const half = stroke.width / 2;
  const line = shape.linePoints ?? shape.points;
  let reach = half;
  if ((stroke.join ?? 'miter') === 'miter') {
    const count = Math.floor(line.length / 2);
    const first = shape.linePoints === undefined && shape.closed ? 0 : 1;
    const last = shape.linePoints === undefined && shape.closed ? count : count - 1;
    for (let at = first; at < last; at++) {
      const before = (at - 1 + count) % count;
      const after = (at + 1) % count;
      const ax = line[2 * at]! - line[2 * before]!;
      const ay = line[2 * at + 1]! - line[2 * before + 1]!;
      const bx = line[2 * after]! - line[2 * at]!;
      const by = line[2 * after + 1]! - line[2 * at + 1]!;
      const lengths = Math.hypot(ax, ay) * Math.hypot(bx, by);
      if (lengths === 0) continue;
      // The miter is 1 / cos(turn / 2) times the half line; past the limit it is cut to a bevel.
      const cosTurn = Math.max(-1, Math.min(1, (ax * bx + ay * by) / lengths));
      const ratio = 1 / Math.sqrt(Math.max(1e-9, (1 + cosTurn) / 2));
      if (ratio <= 10) reach = Math.max(reach, half * ratio);
    }
  }
  if (!shape.closed || shape.linePoints !== undefined) {
    if ((stroke.cap ?? 'butt') === 'square') reach = Math.max(reach, half * Math.SQRT2);
  }
  return reach;
}

/** Grows `into` to hold a polygon's points, each grown by `by` (the reach of a stroke that follows them). */
function growToPoints(
  points: readonly number[],
  by: number,
  into: { x0: number; y0: number; x1: number; y1: number },
): void {
  for (let at = 0; at + 1 < points.length; at += 2) {
    into.x0 = Math.min(into.x0, points[at]! - by);
    into.y0 = Math.min(into.y0, points[at + 1]! - by);
    into.x1 = Math.max(into.x1, points[at]! + by);
    into.y1 = Math.max(into.y1, points[at + 1]! + by);
  }
}

/** What a polygon covers: the fill's points, and the line's with the reach of the stroke. */
function polygonInk(shape: PolygonShape): { x0: number; y0: number; x1: number; y1: number } {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  // The stroke follows the points themselves unless the polygon has a line of its own.
  // The stroke of a slanted plate lies inside its outline: it reaches nowhere.
  const reach = shape.stroke === null || shape.slant !== undefined ? 0 : lineReach(shape);
  growToPoints(shape.points, shape.linePoints === undefined ? reach : 0, box);
  if (shape.linePoints !== undefined) growToPoints(shape.linePoints, reach, box);
  return Number.isFinite(box.x0 + box.y0 + box.x1 + box.y1) ? box : { x0: 0, y0: 0, x1: 0, y1: 0 };
}

/**
 * The box the shape's ink may cover, in the shape's own pixels. A box and an ellipse cover their
 * own box and what leaves it (a stroke, a shadow). A polygon covers its own points and the reach
 * of its stroke, and not the node's box: a chart line whose points lie at the right of its node
 * is not drawn in a picture that starts at the node's left edge.
 */
function inkBounds(shape: RasterShape): { x0: number; y0: number; x1: number; y1: number } {
  if (shape.kind === 'polygon') return polygonInk(shape);
  const box = { x0: 0, y0: 0, x1: shape.width, y1: shape.height };
  const grow = (x0: number, y0: number, x1: number, y1: number): void => {
    box.x0 = Math.min(box.x0, x0);
    box.y0 = Math.min(box.y0, y0);
    box.x1 = Math.max(box.x1, x1);
    box.y1 = Math.max(box.y1, y1);
  };
  const reach = strokeReach(shape.stroke);
  grow(-reach, -reach, shape.width + reach, shape.height + reach);
  if (shape.kind === 'box' && shape.shadow !== null) {
    const { x, y } = shape.shadow;
    const spread = shadowGrow(shape.shadow);
    grow(x - spread, y - spread, shape.width + x + spread, shape.height + y + spread);
  }
  return box;
}

/** Lists up to this long are named by their numbers, longer ones by {@link hashNumbers}. */
const SPELLED_NUMBERS = 64;

/** The numbers of a list for a key (two long lists with one hash are taken as equal). */
function numbersKey(numbers: readonly number[]): string {
  return numbers.length <= SPELLED_NUMBERS ? numbers.join(',') : hashNumbers(numbers);
}

/** A hash of the numbers of a long list, mixed after every word so that sign flips do not cancel out. */
function hashNumbers(numbers: readonly number[]): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  const view = new Float64Array(1);
  const words = new Uint32Array(view.buffer);
  for (const number of numbers) {
    view[0] = number;
    for (const word of words) {
      a = Math.imul(a ^ word, 2654435761);
      a ^= a >>> 15;
      b = Math.imul(b ^ word, 1597334677);
      b ^= b >>> 13;
    }
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${numbers.length}:${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

/** The text that names a shape's pixels at a density. */
function keyOf(shape: RasterShape, density: number, sliced: boolean): string {
  const common = {
    k: shape.kind,
    w: shape.width,
    h: shape.height,
    f: shape.fill,
    s: shape.stroke,
    d: density,
    n: sliced,
  };
  if (shape.kind === 'box') {
    return JSON.stringify({ ...common, r: shape.radius, sh: shape.shadow });
  }
  if (shape.kind === 'polygon') {
    return JSON.stringify({
      ...common,
      p: numbersKey(shape.points),
      l: shape.linePoints === undefined ? null : numbersKey(shape.linePoints),
      c: shape.closed,
      sl: shape.slant ?? null,
    });
  }
  return JSON.stringify(common);
}

/**
 * The picture of `shape` at its own size: the box of its ink (its box, the stroke and shadow that
 * leave it) and one texel more on each side, so that no edge is cut. The shape's own top left is
 * on a texel corner, so that a shape placed on the pixel grid is drawn texel for pixel. A shape
 * that would not fit in {@link MAX_TEXTURE_SIDE} texels is drawn at a lower density.
 */
export function planShape(shape: RasterShape, density: number): TexturePlan {
  return planAt(shape, density, null);
}

const WHITE: Colour = { kind: 'colour', r: 255, g: 255, b: 255, a: 1 };

/**
 * `shape` drawn white, with the colour it is to be tinted, when it is nothing but a solid fill (a
 * stroke or a shadow has colours of its own, a gradient too).
 */
function whitened(shape: RasterShape): { shape: RasterShape; tint: Colour | null } {
  const { fill } = shape;
  if (fill === null || fill.kind !== 'colour') return { shape, tint: null };
  if (shape.stroke !== null || (shape.kind === 'box' && shape.shadow !== null)) {
    return { shape, tint: null };
  }
  return { shape: { ...shape, fill: WHITE }, tint: fill };
}

function planAt(
  given: RasterShape,
  wantedDensity: number,
  slice: { left: number; top: number; right: number; bottom: number } | null,
): TexturePlan {
  const { shape, tint } = whitened(given);
  const ink = inkBounds(shape);
  let density = wantedDensity;
  const sides = (): { width: number; height: number } => ({
    width: Math.ceil(ink.x1 * density - 1e-9) + Math.ceil(-ink.x0 * density - 1e-9) + 2,
    height: Math.ceil(ink.y1 * density - 1e-9) + Math.ceil(-ink.y0 * density - 1e-9) + 2,
  });
  for (let tries = 0; tries < 3; tries++) {
    const { width, height } = sides();
    const over = Math.max(width, height) / MAX_TEXTURE_SIDE;
    if (over <= 1) break;
    density = Math.floor((density / over) * DENSITY_STEP) / DENSITY_STEP;
  }
  const originX = Math.ceil(-ink.x0 * density - 1e-9) + 1;
  const originY = Math.ceil(-ink.y0 * density - 1e-9) + 1;
  const { width, height } = sides();
  const right = width - originX - Math.ceil(shape.width * density - 1e-9);
  const bottom = height - originY - Math.ceil(shape.height * density - 1e-9);
  return {
    key: keyOf(shape, density, slice !== null),
    shape,
    tint,
    density,
    width,
    height,
    originX,
    originY,
    padRight: right,
    padBottom: bottom,
    slice:
      slice === null
        ? null
        : {
            left: originX + slice.left,
            top: originY + slice.top,
            right: right + slice.right,
            bottom: bottom + slice.bottom,
          },
  };
}

/** The corner radii as a box of `width`×`height` draws them: all scaled down together when two on a side do not fit. */
export function fittedRadii(radius: Radii, width: number, height: number): Radii {
  const [tl, tr, br, bl] = radius;
  let scale = 1;
  for (const [sum, room] of [
    [tl + tr, width],
    [bl + br, width],
    [tl + bl, height],
    [tr + br, height],
  ] as const) {
    if (sum > room) scale = Math.min(scale, room / sum);
  }
  return [tl * scale, tr * scale, br * scale, bl * scale];
}

/** How far in from each edge of a plain box its picture is the same all along that edge, pixels. */
function sliceReach(shape: BoxShape): { left: number; top: number; right: number; bottom: number } {
  const [tl, tr, br, bl] = fittedRadii(shape.radius, shape.width, shape.height);
  // A corner's curve ends there, and so does the stroke's band.
  const line = shape.stroke === null ? 0 : shape.stroke.width;
  let left = Math.max(tl, bl, line);
  let top = Math.max(tl, tr, line);
  let right = Math.max(tr, br, line);
  let bottom = Math.max(br, bl, line);
  const { shadow } = shape;
  if (shadow !== null) {
    // The rounded outline of the shadow's layers (as far out as half the blur, a layer's corners
    // are held to its own size), moved by the shadow's offset.
    const grow = shadowGrow(shadow);
    const held = Math.min(shape.width, shape.height) + 2 * grow;
    const curve = (a: number, b: number): number => Math.min(Math.max(a, b) + grow, held);
    left = Math.max(left, shadow.x + curve(shape.radius[0], shape.radius[3]));
    right = Math.max(right, -shadow.x + curve(shape.radius[1], shape.radius[2]));
    top = Math.max(top, shadow.y + curve(shape.radius[0], shape.radius[1]));
    bottom = Math.max(bottom, -shadow.y + curve(shape.radius[2], shape.radius[3]));
  }
  return { left, top, right, bottom };
}

/**
 * The picture of a plain box (rounded, or with square corners between device pixels) that stands
 * for the box at many sizes: along an axis where
 * the box is larger than the smallest size at which its middle is the same (the corners, the
 * stroke and the shadow lie in the borders), the box is drawn at that smallest size and cut into
 * three there; a box that is not larger is drawn as it is along that axis. Null when the shape is
 * not one that stretches (a gradient changes with the size; only a box has corners to keep) or is
 * not larger than the smallest size either way.
 */
export function planSliced(shape: RasterShape, density: number): TexturePlan | null {
  if (shape.kind !== 'box') return null;
  if (shape.fill !== null && shape.fill.kind !== 'colour') return null;
  const reach = sliceReach(shape);
  // One texel more for the antialiased edge of the curve.
  const cut = (pixels: number): number => Math.ceil(Math.max(0, pixels) * density - 1e-9) + 1;
  const blur = shape.shadow === null ? 0 : Math.ceil(shape.shadow.blur * density - 1e-9);
  const [l, t, r, b] = [cut(reach.left), cut(reach.top), cut(reach.right), cut(reach.bottom)];
  // The middle is at least two texels wide, so that it is a stretched strip and not a seam. A
  // shadow's layers are left out of a box too small for them: the blur is kept in.
  const across = l + r + blur + 2;
  const down = t + b + blur + 2;
  const slicedX = shape.width * density >= across - 1e-6;
  const slicedY = shape.height * density >= down - 1e-6;
  if (!slicedX && !slicedY) return null;
  const small: BoxShape = {
    ...shape,
    width: slicedX ? across / density : shape.width,
    height: slicedY ? down / density : shape.height,
  };
  return planAt(small, density, {
    left: slicedX ? l : 0,
    right: slicedX ? r : 0,
    top: slicedY ? t : 0,
    bottom: slicedY ? b : 0,
  });
}

/**
 * The size, texels, a sliced picture is stretched to for `shape`: an axis that is cut is as large
 * as the box with the picture's margins round it, one that is not is the picture's own size.
 */
export function slicedSize(
  plan: TexturePlan,
  shape: RasterShape,
): { width: number; height: number } {
  const slice = plan.slice;
  if (slice === null) return { width: plan.width, height: plan.height };
  const stretchedX = slice.left > plan.originX;
  const stretchedY = slice.top > plan.originY;
  return {
    width: stretchedX ? plan.originX + shape.width * plan.density + plan.padRight : plan.width,
    height: stretchedY ? plan.originY + shape.height * plan.density + plan.padBottom : plan.height,
  };
}
