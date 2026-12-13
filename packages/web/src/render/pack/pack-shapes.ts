/**
 * Draws the shapes of a style pack's frame (rectangles, ellipses and polygons) into a Pixi
 * `Graphics`: solid and gradient fills, borders drawn inside the box (like `box-sizing:
 * border-box`), corner radii that are different per corner, and a single soft shadow. The renderer
 * draws no antialiasing, so this is only used for the shapes whose edges lie on the pixel grid
 * (a rectangle with square corners, or a picture's border, whose size is whole device pixels);
 * the rest are drawn smooth as pictures (`shape-raster.ts`), with the same geometry.
 */

import { DOMAdapter, FillGradient, ImageSource, Matrix, Texture } from 'pixi.js';
import type { Graphics } from 'pixi.js';
import { colourNumber, radialLayout, stopPositions } from '@ord/core';
import type {
  Colour,
  EllipseFrame,
  FrameShadow,
  FrameStroke,
  Gradient,
  Paint,
  PolygonFrame,
  Radii,
  RadialGradient,
  RectFrame,
  TextPlate,
} from '@ord/core';

export function cssColour(colour: Colour): string {
  return `rgba(${Math.round(colour.r)}, ${Math.round(colour.g)}, ${Math.round(colour.b)}, ${colour.a})`;
}

/** The stops of a gradient with every position filled in (those without are spread evenly). */
export function spreadStops(gradient: Gradient): { offset: number; color: string }[] {
  const positions = stopPositions(gradient.stops);
  return gradient.stops.map((stop, index) => ({
    offset: positions[index]!,
    color: cssColour(stop.colour),
  }));
}

/**
 * The line of a linear gradient over a box of `width`×`height` (CSS's: 0° up, 90° right): the
 * unit direction `dx`, `dy` and half its length, from the middle of the box.
 */
export function gradientAxis(
  gradient: { readonly angle: number },
  width: number,
  height: number,
): { dx: number; dy: number; half: number } {
  const radians = (gradient.angle * Math.PI) / 180;
  const dx = Math.sin(radians);
  const dy = -Math.cos(radians);
  return { dx, dy, half: (Math.abs(width * dx) + Math.abs(height * dy)) / 2 };
}

/** A fill of `gradient` over a box of `width`×`height` (CSS's line: 0° up, 90° right). */
function gradientFill(gradient: Gradient, width: number, height: number): FillGradient {
  if (gradient.radial === true) return radialFill(gradient, width, height);
  const { dx, dy, half } = gradientAxis(gradient, width, height);
  return new FillGradient({
    type: 'linear',
    start: { x: 0.5 - (dx * half) / width, y: 0.5 - (dy * half) / height },
    end: { x: 0.5 + (dx * half) / width, y: 0.5 + (dy * half) / height },
    colorStops: spreadStops(gradient),
    textureSpace: 'local',
  });
}

/**
 * The side of the texture a round fill is painted into, pixels. It is smooth for a vignette; a
 * ring with hard stops a hair apart is blurred when the fill is much larger than this.
 */
const ROUND_TEXTURE = 256;

/**
 * A radial gradient whose texture is the gradient and nothing else. PixiJS's own paints the
 * colour of the last stop under the gradient (to colour what lies beyond its outer circle), so a
 * stop with an alpha is laid over that colour: a vignette that is clear in the middle comes out
 * dark. Here the texture is the square that holds the outer circle, which the shape never leaves,
 * so there is nothing beyond the circle to colour and a stop is drawn as it is.
 */
class RoundFill extends FillGradient {
  override buildRadialGradient(): void {
    if (this.texture) return;
    const canvas = DOMAdapter.get().createCanvas(ROUND_TEXTURE, ROUND_TEXTURE);
    const context = canvas.getContext('2d')!;
    const middle = ROUND_TEXTURE / 2;
    const gradient = context.createRadialGradient(middle, middle, 0, middle, middle, middle);
    for (const stop of this.colorStops) gradient.addColorStop(stop.offset, stop.color);
    context.fillStyle = gradient;
    context.fillRect(0, 0, ROUND_TEXTURE, ROUND_TEXTURE);
    this.texture = new Texture({
      source: new ImageSource({ resource: canvas, addressMode: 'clamp-to-edge' }),
    });
    // The texture covers the circle's own square, in the shape's pixels.
    const radius = this.outerRadius;
    const placing = new Matrix();
    placing.scale((2 * radius) / ROUND_TEXTURE, (2 * radius) / ROUND_TEXTURE);
    placing.translate(this.center.x - radius, this.center.y - radius);
    this.transform = placing;
  }
}

/**
 * A round fill: centred on the box and as far as its farthest corner (further when a stop lies
 * past 100 %). It is laid in the shape's own pixels (`global`), so that it stays a circle in a
 * box that is not square.
 */
function radialFill(gradient: RadialGradient, width: number, height: number): FillGradient {
  const { radius, offsets } = radialLayout(gradient.stops, width, height);
  return new RoundFill({
    type: 'radial',
    center: { x: width / 2, y: height / 2 },
    innerRadius: 0,
    outerRadius: radius,
    colorStops: gradient.stops.map((stop, index) => ({
      offset: offsets[index]!,
      color: cssColour(stop.colour),
    })),
    textureSpace: 'global',
  });
}

/** Applies `paint` as the fill of the shape just drawn; returns a gradient made, for the caller to keep and destroy. */
function fill(
  graphics: Graphics,
  paint: Paint,
  width: number,
  height: number,
): FillGradient | null {
  if (paint.kind === 'colour') {
    if (paint.a > 0) graphics.fill({ color: colourNumber(paint), alpha: paint.a });
    return null;
  }
  if (width <= 0 || height <= 0) return null;
  const gradient = gradientFill(paint, width, height);
  graphics.fill(gradient);
  return gradient;
}

const uniform = (radii: Radii): boolean =>
  radii[0] === radii[1] && radii[1] === radii[2] && radii[2] === radii[3];

/** A rectangle with these corner radii as the current path. */
function roundedRect(
  graphics: Graphics,
  x: number,
  y: number,
  width: number,
  height: number,
  radii: Radii,
): void {
  if (uniform(radii)) {
    if (radii[0] > 0) graphics.roundRect(x, y, width, height, radii[0]);
    else graphics.rect(x, y, width, height);
    return;
  }
  const [tl, tr, br, bl] = radii;
  const half = Math.PI / 2;
  graphics.moveTo(x + tl, y).lineTo(x + width - tr, y);
  if (tr > 0) graphics.arc(x + width - tr, y + tr, tr, -half, 0);
  graphics.lineTo(x + width, y + height - br);
  if (br > 0) graphics.arc(x + width - br, y + height - br, br, 0, half);
  graphics.lineTo(x + bl, y + height);
  if (bl > 0) graphics.arc(x + bl, y + height - bl, bl, half, Math.PI);
  graphics.lineTo(x, y + tl);
  if (tl > 0) graphics.arc(x + tl, y + tl, tl, Math.PI, Math.PI + half);
  graphics.closePath();
}

/**
 * A soft shadow: the outline offset by the shadow's `x` and `y` and grown by up to half the
 * blur in a few translucent layers, so that it is strongest at the middle and fades out to half
 * the blur beyond the edge.
 */
function drawShadow(
  graphics: Graphics,
  shadow: FrameShadow,
  width: number,
  height: number,
  radii: Radii,
): void {
  const layers = Math.max(1, Math.min(8, Math.round(shadow.blur / 2)));
  for (let layer = 0; layer < layers; layer++) {
    const spread = shadow.blur === 0 ? 0 : -shadow.blur / 2 + (shadow.blur * (layer + 1)) / layers;
    if (width + 2 * spread <= 0 || height + 2 * spread <= 0) continue;
    const grown = radii.map((radius) => Math.max(0, radius + spread)) as unknown as Radii;
    roundedRect(
      graphics,
      shadow.x - spread,
      shadow.y - spread,
      width + 2 * spread,
      height + 2 * spread,
      grown,
    );
    graphics.fill({ color: colourNumber(shadow.colour), alpha: shadow.colour.a / layers });
  }
}

/** PixiJS's stroke alignment that puts a stroke on the inner side of a clockwise path (a box's edge). */
const INWARD = 1;

/** What a draw made that has to be destroyed when the shape is drawn again. */
export type Made = FillGradient | null;

export function drawRect(graphics: Graphics, node: RectFrame): Made {
  return drawBox(
    graphics,
    node.width,
    node.height,
    node.radius,
    node.fill,
    node.stroke,
    node.shadow,
  );
}

/**
 * The plate behind a text, drawn like a rectangle (its corner radius is the same on all four). A
 * slanted plate is never drawn here: `rasterPlate` gives it a shape of its own.
 */
export function drawPlate(graphics: Graphics, plate: TextPlate): Made {
  const r = plate.radius;
  return drawBox(graphics, plate.width, plate.height, [r, r, r, r], plate.fill, plate.stroke, null);
}

function drawBox(
  graphics: Graphics,
  width: number,
  height: number,
  radius: Radii,
  paint: Paint | null,
  stroke: FrameStroke | null,
  shadow: FrameShadow | null,
): Made {
  graphics.clear();
  if (width <= 0 || height <= 0) return null;
  if (shadow !== null) drawShadow(graphics, shadow, width, height, radius);
  let made: Made = null;
  if (paint !== null) {
    roundedRect(graphics, 0, 0, width, height, radius);
    made = fill(graphics, paint, width, height);
  }
  if (stroke !== null) strokeRect(graphics, stroke, width, height, radius);
  return made;
}

/**
 * The stroke of a box, on the path half its width in from the edge (`inside`, which also holds it
 * to half the short side), on the edge (`center`), half its width out (`outside`, where the
 * corners grow as the box does), or from the edge inwards as the renderer lays it (`inward`).
 */
function strokeRect(
  graphics: Graphics,
  stroke: FrameStroke,
  width: number,
  height: number,
  radius: Radii,
): void {
  const align = stroke.align ?? 'inside';
  // A fill that was not drawn (it is clear) leaves its path pending, which would be stroked too.
  graphics.beginPath();
  if (align === 'inward') {
    // The edge itself is the path; the renderer offsets the stroke inwards from it.
    roundedRect(graphics, 0, 0, width, height, radius);
    graphics.stroke({
      width: stroke.width,
      color: colourNumber(stroke.colour),
      alpha: stroke.colour.a,
      alignment: INWARD,
    });
    return;
  }
  const w = align === 'inside' ? Math.min(stroke.width, width / 2, height / 2) : stroke.width;
  // How far the path is from the edge, outwards.
  const out = align === 'inside' ? -w / 2 : align === 'center' ? 0 : w / 2;
  roundedRect(graphics, -out, -out, width + 2 * out, height + 2 * out, grow(radius, out));
  graphics.stroke({ width: w, color: colourNumber(stroke.colour), alpha: stroke.colour.a });
}

/** The radii of a path `by` out from a box's edge (in when negative): each corner moves with it. */
function grow(radii: Radii, by: number): Radii {
  return [
    Math.max(0, radii[0] + by),
    Math.max(0, radii[1] + by),
    Math.max(0, radii[2] + by),
    Math.max(0, radii[3] + by),
  ];
}

/**
 * An ellipse as the current path; a round one (equal radii) is a circle. (PixiJS 8 builds the
 * same vertices for both; a pack's round shape is a circle so that it does not depend on that.)
 */
function ellipsePath(graphics: Graphics, x: number, y: number, rx: number, ry: number): void {
  if (rx === ry) graphics.circle(x, y, rx);
  else graphics.ellipse(x, y, rx, ry);
}

export function drawEllipse(graphics: Graphics, node: EllipseFrame): Made {
  graphics.clear();
  const { width, height } = node;
  if (width <= 0 || height <= 0) return null;
  let made: Made = null;
  if (node.fill !== null) {
    ellipsePath(graphics, width / 2, height / 2, width / 2, height / 2);
    made = fill(graphics, node.fill, width, height);
  }
  if (node.stroke !== null) {
    const align = node.stroke.align ?? 'inside';
    // As for a box: the path a clear fill left pending is not stroked with it.
    graphics.beginPath();
    if (align === 'inward') {
      ellipsePath(graphics, width / 2, height / 2, width / 2, height / 2);
      graphics.stroke({
        width: node.stroke.width,
        color: colourNumber(node.stroke.colour),
        alpha: node.stroke.colour.a,
        alignment: INWARD,
      });
      return made;
    }
    const w =
      align === 'inside' ? Math.min(node.stroke.width, width / 2, height / 2) : node.stroke.width;
    const out = align === 'inside' ? -w / 2 : align === 'center' ? 0 : w / 2;
    ellipsePath(graphics, width / 2, height / 2, width / 2 + out, height / 2 + out);
    graphics.stroke({
      width: w,
      color: colourNumber(node.stroke.colour),
      alpha: node.stroke.colour.a,
    });
  }
  return made;
}

/**
 * The points of a line without those that repeat the point before: a segment of no length draws
 * nothing, but at the end of a line the renderer takes its direction to be undefined and draws the
 * round cap wrongly (a polygon cut exactly on one of its points ends in such a segment).
 */
export function withoutRepeats(points: readonly number[]): number[] {
  const kept: number[] = [];
  for (let at = 0; at < points.length; at += 2) {
    const x = points[at]!;
    const y = points[at + 1]!;
    if (kept.length >= 2 && kept[kept.length - 2] === x && kept[kept.length - 1] === y) continue;
    kept.push(x, y);
  }
  // A line of one point repeated is a dot (with round caps): it stays as it is.
  return kept.length >= 4 ? kept : [...points];
}

export function drawPolygon(graphics: Graphics, node: PolygonFrame): Made {
  graphics.clear();
  if (node.points.length < 4) return null;
  let made: Made = null;
  if (node.fill !== null && node.closed) {
    graphics.poly([...node.points], true);
    made = fill(graphics, node.fill, node.width, node.height);
  }
  if (node.stroke !== null) {
    // The stroke follows the polygon's own points when it is not the outline that is filled.
    if (node.linePoints !== undefined) graphics.poly(withoutRepeats(node.linePoints), false);
    else graphics.poly(withoutRepeats(node.points), node.closed);
    graphics.stroke({
      width: node.stroke.width,
      color: colourNumber(node.stroke.colour),
      alpha: node.stroke.colour.a,
      cap: node.stroke.cap ?? 'butt',
      join: node.stroke.join ?? 'miter',
    });
  }
  return made;
}

/**
 * A mask over a box of `width`×`height` (a stencil, with hard edges): what cuts to a box with
 * square corners. A box with a rounded corner cuts with a smooth picture instead (`mask-layer.ts`).
 */
export function drawMask(graphics: Graphics, width: number, height: number, radii: Radii): void {
  graphics.clear();
  if (width <= 0 || height <= 0) return;
  roundedRect(graphics, 0, 0, width, height, radii);
  graphics.fill(0xffffff);
}

/** A border over a box (an image's) with square corners, on whole device pixels (`rasterBorder`). */
export function drawBorder(
  graphics: Graphics,
  stroke: FrameStroke | null,
  width: number,
  height: number,
  radii: Radii,
): void {
  graphics.clear();
  if (stroke === null || width <= 0 || height <= 0) return;
  strokeRect(graphics, stroke, width, height, radii);
}
