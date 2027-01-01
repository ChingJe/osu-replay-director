/**
 * Draws a shape of a style pack (see `shape-plan.ts`) with a 2D canvas into a picture whose
 * texels are the output's pixels, for the shapes whose edges are not straight on the pixel grid
 * (rounded corners, ellipses, slanted edges). The browser's own path filling gives the smooth
 * edge. The canvas is read by the CPU (like the canvases the text is drawn on), so that the same
 * shape at the same density is the same pixels every time it is drawn.
 *
 * The geometry is that of `pack-shapes.ts`, which draws the shapes that stay straight: a stroke
 * on the inside, the centre or the outside of the edge, the stroke that is held to half the short
 * side, the layers of a soft shadow, a linear gradient along a CSS angle and a round one from
 * `radialLayout`.
 */

import { DOMAdapter, ImageSource, Texture } from 'pixi.js';
import type { ICanvas } from 'pixi.js';
import { radialLayout } from '@ord/core';
import type { FrameShadow, FrameStroke, Paint, Radii } from '@ord/core';
import { cssColour, gradientAxis, spreadStops, withoutRepeats } from './pack-shapes.ts';
import type { PolygonShape, RasterShape, TexturePlan } from './shape-plan.ts';

type Context = CanvasRenderingContext2D;

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A stop's place held to 0–1: an expression can put it outside, and the canvas refuses that. */
const unit = (offset: number): number => (offset >= 0 ? Math.min(1, offset) : 0);

/**
 * The paint a fill is made with: its colour, or the gradient over a box of `width`×`height`. A
 * linear gradient is laid over `over` (the box itself when left out), as the same line scaled to
 * it: a polygon's gradient is laid over the box of its points, which need not be the node's box.
 */
function paintOf(
  context: Context,
  paint: Paint,
  width: number,
  height: number,
  over: Box = { x: 0, y: 0, width, height },
): string | CanvasGradient {
  if (paint.kind === 'colour') return cssColour(paint);
  if (paint.radial === true) {
    const { radius, offsets } = radialLayout(paint.stops, width, height);
    const gradient = context.createRadialGradient(
      width / 2,
      height / 2,
      0,
      width / 2,
      height / 2,
      radius,
    );
    for (const [index, stop] of paint.stops.entries()) {
      gradient.addColorStop(unit(offsets[index]!), cssColour(stop.colour));
    }
    return gradient;
  }
  const { dx, dy, half } = gradientAxis(paint, width, height);
  const along = (share: number, at: number, size: number, extent: number): number =>
    at + extent * (0.5 + (share * half) / size);
  const gradient = context.createLinearGradient(
    along(-dx, over.x, width, over.width),
    along(-dy, over.y, height, over.height),
    along(dx, over.x, width, over.width),
    along(dy, over.y, height, over.height),
  );
  for (const stop of spreadStops(paint)) gradient.addColorStop(unit(stop.offset), stop.color);
  return gradient;
}

/** Fills the current path with `paint` over a box of `width`×`height` (see `paintOf` for `over`). */
function fillPath(context: Context, paint: Paint, width: number, height: number, over?: Box): void {
  if (paint.kind === 'colour' ? !(paint.a > 0) : width <= 0 || height <= 0) return;
  context.fillStyle = paintOf(context, paint, width, height, over);
  context.fill();
}

/** A rectangle with these corner radii as the current path. */
function rectPath(
  context: Context,
  x: number,
  y: number,
  width: number,
  height: number,
  radii: Radii,
): void {
  context.beginPath();
  context.roundRect(x, y, width, height, [...radii]);
}

/** The radii of a path `by` out from a box's edge (in when negative): each corner moves with it. */
function grown(radii: Radii, by: number): Radii {
  return [
    Math.max(0, radii[0] + by),
    Math.max(0, radii[1] + by),
    Math.max(0, radii[2] + by),
    Math.max(0, radii[3] + by),
  ];
}

/** An ellipse of these radii round (`x`, `y`) as the current path. */
function ellipsePath(context: Context, x: number, y: number, rx: number, ry: number): void {
  context.beginPath();
  context.ellipse(x, y, Math.max(0, rx), Math.max(0, ry), 0, 0, Math.PI * 2);
}

/** Strokes the current path with `stroke`'s colour and `width`. */
function strokePath(context: Context, stroke: FrameStroke, width: number): void {
  context.lineWidth = width;
  context.strokeStyle = cssColour(stroke.colour);
  context.stroke();
}

/**
 * The stroke of a shape whose edge is `path` (it makes the path of the shape's outline `out`
 * further out, and has the radius or radii that go with it): inside (also held to half the short
 * side), on the edge, outside, or from the edge inwards (the stroke twice as wide, cut to the
 * shape).
 */
function strokeShape(
  context: Context,
  stroke: FrameStroke,
  width: number,
  height: number,
  path: (out: number) => void,
): void {
  const align = stroke.align ?? 'inside';
  if (align === 'inward') {
    context.save();
    path(0);
    context.clip();
    path(0);
    strokePath(context, stroke, stroke.width * 2);
    context.restore();
    return;
  }
  const line = align === 'inside' ? Math.min(stroke.width, width / 2, height / 2) : stroke.width;
  // How far the path is from the edge, outwards.
  const out = align === 'inside' ? -line / 2 : align === 'center' ? 0 : line / 2;
  path(out);
  strokePath(context, stroke, line);
}

function drawShadow(
  context: Context,
  shadow: FrameShadow,
  width: number,
  height: number,
  radii: Radii,
): void {
  const layers = Math.max(1, Math.min(8, Math.round(shadow.blur / 2)));
  const { r, g, b } = shadow.colour;
  const alpha = shadow.colour.a / layers;
  context.fillStyle = `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${alpha})`;
  for (let layer = 0; layer < layers; layer++) {
    const spread = shadow.blur === 0 ? 0 : -shadow.blur / 2 + (shadow.blur * (layer + 1)) / layers;
    if (width + 2 * spread <= 0 || height + 2 * spread <= 0) continue;
    rectPath(
      context,
      shadow.x - spread,
      shadow.y - spread,
      width + 2 * spread,
      height + 2 * spread,
      grown(radii, spread),
    );
    context.fill();
  }
}

function drawBox(context: Context, shape: Extract<RasterShape, { kind: 'box' }>): void {
  const { width, height, radius } = shape;
  if (width <= 0 || height <= 0) return;
  if (shape.shadow !== null) drawShadow(context, shape.shadow, width, height, radius);
  if (shape.fill !== null) {
    rectPath(context, 0, 0, width, height, radius);
    fillPath(context, shape.fill, width, height);
  }
  if (shape.stroke !== null) {
    strokeShape(context, shape.stroke, width, height, (out) =>
      rectPath(context, -out, -out, width + 2 * out, height + 2 * out, grown(radius, out)),
    );
  }
}

function drawEllipse(context: Context, shape: Extract<RasterShape, { kind: 'ellipse' }>): void {
  const { width, height } = shape;
  if (width <= 0 || height <= 0) return;
  if (shape.fill !== null) {
    ellipsePath(context, width / 2, height / 2, width / 2, height / 2);
    fillPath(context, shape.fill, width, height);
  }
  if (shape.stroke !== null) {
    strokeShape(context, shape.stroke, width, height, (out) =>
      ellipsePath(context, width / 2, height / 2, width / 2 + out, height / 2 + out),
    );
  }
}

/** The points as the current path. */
function polygonPath(context: Context, points: readonly number[], closed: boolean): void {
  context.beginPath();
  context.moveTo(points[0]!, points[1]!);
  for (let at = 2; at + 1 < points.length; at += 2) context.lineTo(points[at]!, points[at + 1]!);
  if (closed) context.closePath();
}

/** The box of a polygon's points: what the gradient of its fill is laid over. */
function boundsOfPoints(points: readonly number[]): Box {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let at = 0; at + 1 < points.length; at += 2) {
    x0 = Math.min(x0, points[at]!);
    y0 = Math.min(y0, points[at + 1]!);
    x1 = Math.max(x1, points[at]!);
    y1 = Math.max(y1, points[at + 1]!);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

function drawPolygon(context: Context, shape: PolygonShape): void {
  if (shape.points.length < 4) return;
  if (shape.fill !== null && shape.closed) {
    polygonPath(context, shape.points, true);
    // A linear gradient follows the box of the points (as Pixi's `local` texture space does,
    // which drew this fill before); its line is the node's own, so that its angle is the same.
    fillPath(context, shape.fill, shape.width, shape.height, boundsOfPoints(shape.points));
  }
  const { stroke, slant } = shape;
  if (stroke !== null && slant !== undefined) {
    // A slanted plate's stroke is the band of the stroke's width inside its outline: a line twice
    // as wide on the outline, cut to the outline. It cannot cross itself or leave the plate, and
    // it fills the plate when it is wider than the plate is. The mitre is long enough that no
    // corner is bevelled before the cut takes the tip off.
    context.save();
    polygonPath(context, shape.points, true);
    context.clip();
    context.lineJoin = 'miter';
    context.miterLimit = 1000;
    strokePath(context, stroke, stroke.width * 2);
    context.restore();
    return;
  }
  if (stroke !== null) {
    // The stroke follows the polygon's own points when it is not the outline that is filled.
    if (shape.linePoints !== undefined) {
      polygonPath(context, withoutRepeats(shape.linePoints), false);
    } else {
      polygonPath(context, withoutRepeats(shape.points), shape.closed);
    }
    context.lineCap = stroke.cap ?? 'butt';
    context.lineJoin = stroke.join ?? 'miter';
    context.miterLimit = 10;
    strokePath(context, stroke, stroke.width);
  }
}

const contextOf = (canvas: ICanvas): Context =>
  canvas.getContext('2d', { willReadFrequently: true }) as Context;

function drawPlan(plan: TexturePlan, context: Context): void {
  // The shape's pixels are `density` texels; its top left is a whole texel in.
  context.setTransform(plan.density, 0, 0, plan.density, plan.originX, plan.originY);
  const { shape } = plan;
  if (shape.kind === 'box') drawBox(context, shape);
  else if (shape.kind === 'ellipse') drawEllipse(context, shape);
  else drawPolygon(context, shape);
}

/**
 * The texture of `plan`, never cut or wrapped at the edges: `used` drawn over, which must have the
 * plan's size, or a new one the caller destroys with its source.
 */
export function rasterise(plan: TexturePlan, used: Texture | null = null): Texture {
  if (used !== null) {
    const context = contextOf(used.source.resource as ICanvas);
    // Not a clear alone: the line caps and joins of the last shape would stay.
    context.reset();
    drawPlan(plan, context);
    used.source.update();
    used.label = plan.key;
    return used;
  }
  const canvas = DOMAdapter.get().createCanvas(plan.width, plan.height);
  drawPlan(plan, contextOf(canvas));
  const source = new ImageSource({
    resource: canvas,
    scaleMode: 'linear',
    addressMode: 'clamp-to-edge',
  });
  return new Texture({ source, label: plan.key });
}
