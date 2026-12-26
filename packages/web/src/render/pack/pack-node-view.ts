/**
 * What every view of a node of a style pack's frame shares: the picture and the context a view
 * draws with, and the base class that puts a node's box, turn, scale, opacity and blending on its
 * Pixi display object.
 */

import { Container } from 'pixi.js';
import type { Texture } from 'pixi.js';
import type { FrameNode, ImageRef } from '@ord/core';
import type { PackTextMeasurer } from './pack-text.ts';
import { steppedPerUnit } from './shape-plan.ts';
import type { AxisPixels } from './shape-plan.ts';

/** A picture ready to draw, with its nine-slice borders when the pack declared some. */
export interface DrawablePicture {
  readonly texture: Texture;
  readonly slice: readonly [number, number, number, number] | null;
}

/** What drawing a frame needs besides the nodes. */
export interface ViewContext {
  readonly measurer: PackTextMeasurer;
  /** The picture an image node shows now; null while there is none to draw. */
  picture(ref: ImageRef): DrawablePicture | null;
  /**
   * Device pixels per reference pixel at which text is rasterised, before the scale of the groups
   * the text is in (see `GroupView`): a text is drawn at least at one pixel per pixel.
   */
  readonly resolution: number;
  /**
   * Device pixels per pixel of the pack at the node's place: `resolution` with the scale of every
   * group above the node, down as well as up (a filter works in device pixels, so a blur must
   * follow the whole chain). Left out: `resolution`.
   */
  readonly pixelsPerUnit?: number;
  /**
   * `pixelsPerUnit` before the scale of any group: the density the shapes are drawn at is stepped
   * from this one (see `steppedPerUnit`). Left out: the node's own `pixelsPerUnit`.
   */
  readonly rootPerUnit?: number;
  /**
   * The device pixels per pixel of the pack at the node's place along each axis, when the groups
   * above it are scaled unevenly (`pixelsPerUnit` is then only their mean). Left out: both are
   * `pixelsPerUnit`. A turn is not followed: under a quarter turn the two axes would swap, so a box
   * turned by a quarter inside an unevenly scaled group can be judged on the wrong axis.
   */
  readonly axisPerUnit?: AxisPixels;
  /** A shape scaled down keeps the picture of its full size, down to half of it. */
  readonly holdsShrunk?: boolean;
}

/** The smallest share of its full size a shape shows its full picture at. */
const SMALLEST_HELD = 0.5;

/**
 * The device pixels per pixel a shape of `node` is drawn at (a step, see `steppedPerUnit`): the
 * pixels at the node's place with the node's own scale (the larger of the two axes, so that a
 * node stretched along one axis stays sharp along it). A turn does not change it.
 */
export function shapePerUnit(
  context: ViewContext,
  node: Pick<FrameNode, 'scaleX' | 'scaleY'>,
): number {
  const perUnit = context.pixelsPerUnit ?? context.resolution;
  const own = Math.max(Math.abs(node.scaleX), Math.abs(node.scaleY));
  const root = context.rootPerUnit ?? perUnit;
  const needed = perUnit * own;
  if (context.holdsShrunk === true && needed < root && needed >= root * SMALLEST_HELD) return root;
  return steppedPerUnit(needed, root);
}

/**
 * The device pixels to a pixel of `node` along each of its axes: the pixels at the node's place
 * times its own scale on that axis. This is the real ratio, not the step a shape's picture is
 * drawn at: it tells whether a box with square corners lands on whole pixels (see `rasterRect`).
 */
export function axisPixels(
  context: Pick<ViewContext, 'resolution' | 'pixelsPerUnit' | 'axisPerUnit'>,
  node: Pick<FrameNode, 'scaleX' | 'scaleY'>,
): AxisPixels {
  const perUnit = context.pixelsPerUnit ?? context.resolution;
  const along = context.axisPerUnit ?? { x: perUnit, y: perUnit };
  return { x: along.x * Math.abs(node.scaleX), y: along.y * Math.abs(node.scaleY) };
}

const NO_TRANSLATE: readonly [number, number] = [0, 0];

export abstract class NodeView {
  readonly display = new Container();

  /** Whether this view can show `node` (the same kind of node, drawn the same way). */
  abstract matches(node: FrameNode, context: ViewContext): boolean;
  abstract update(node: FrameNode, context: ViewContext): void;

  /** The node's box, translation, turn, scale, opacity and blending. */
  protected place(node: FrameNode): void {
    const { display } = this;
    // A translation moves the drawing only, in the parent's pixels: it is added to the place and
    // is not turned or scaled with the node.
    const [moveX, moveY] = node.translate ?? NO_TRANSLATE;
    display.position.set(node.x + node.originX + moveX, node.y + node.originY + moveY);
    display.pivot.set(node.originX, node.originY);
    display.rotation = (node.rotation * Math.PI) / 180;
    display.scale.set(node.scaleX, node.scaleY);
    display.alpha = node.opacity;
    display.blendMode = node.blend;
  }

  destroy(): void {
    this.display.destroy({ children: true });
  }
}
