/**
 * Puts a resolved frame of a style pack (`FrameNode`s) on the screen: a tree of Pixi display
 * objects that is kept from frame to frame and brought up to date, so that only what changed is
 * drawn again. A node is matched to the object at its place in the tree; when the kind of node
 * at a place changes (a `repeat` that now has fewer items) the object is made again.
 */

import { BlurFilter, Container, NineSliceSprite, Sprite } from 'pixi.js';
import type { Texture } from 'pixi.js';
import { colourNumber, framedPictureRect } from '@ord/core';
import type {
  Colour,
  EllipseFrame,
  FrameNode,
  FrameShadow,
  FrameStroke,
  ImageFrame,
  Paint,
  PolygonFrame,
  RectFrame,
} from '@ord/core';
import { BLUR_QUALITY } from '../background-view.ts';
import { NodeView, axisPixels, shapePerUnit } from './pack-node-view.ts';
import type { DrawablePicture, ViewContext } from './pack-node-view.ts';
import { TextView } from './pack-text-view.ts';
import type { Made } from './pack-shapes.ts';
import { drawBorder, drawEllipse, drawPolygon, drawRect } from './pack-shapes.ts';
import { MaskLayer } from './mask-layer.ts';
import { ShapeLayer } from './shape-layer.ts';
import { densityOf, rasterBorder, rasterEllipse, rasterPolygon, rasterRect } from './shape-plan.ts';
import type { AxisPixels, RasterShape } from './shape-plan.ts';

export type { DrawablePicture, ViewContext } from './pack-node-view.ts';

/**
 * Whether `node`, or any node in it, blends with what lies behind it otherwise than normally: a
 * group's clip is then the stencil, whatever its corners (see `MaskLayer`).
 */
function blendsOtherwise(node: FrameNode): boolean {
  return node.blend !== 'normal' || (node.type === 'group' && node.children.some(blendsOtherwise));
}

class GroupView extends NodeView {
  private readonly content = new Container();
  private readonly mask = new MaskLayer(this.display);
  private readonly children: NodeView[] = [];

  constructor() {
    super();
    this.display.addChild(this.content);
  }

  matches(node: FrameNode): boolean {
    return node.type === 'group';
  }

  update(node: FrameNode, context: ViewContext): void {
    if (node.type !== 'group') return;
    this.place(node);
    if (node.clip) {
      this.mask.cut(
        this.display,
        node.width,
        node.height,
        node.radius,
        shapePerUnit(context, node),
        blendsOtherwise(node),
      );
    } else {
      this.mask.uncut();
    }
    reconcile(this.content, this.children, node.children, enlarged(context, node));
  }

  /** The views of the children go too: each lets go of the picture it holds. */
  override destroy(): void {
    for (const view of this.children.splice(0)) view.destroy();
    this.mask.destroy();
    super.destroy();
  }
}

/**
 * The context of what is in `group`: a group scaled up draws its text at a higher resolution, so
 * that the text stays sharp at its scale. A group scaled down leaves it as it is. A blur follows
 * the whole chain of scales, down as well as up (`pixelsPerUnit`).
 */
function enlarged(context: ViewContext, group: FrameNode): ViewContext {
  const scale = Math.max(1, Math.abs(group.scaleX), Math.abs(group.scaleY));
  const chain = Math.sqrt(Math.abs(group.scaleX * group.scaleY));
  if (scale === 1 && chain === 1) return context;
  const perUnit = context.pixelsPerUnit ?? context.resolution;
  const along = context.axisPerUnit ?? { x: perUnit, y: perUnit };
  const uneven =
    context.axisPerUnit !== undefined || Math.abs(group.scaleX) !== Math.abs(group.scaleY);
  return {
    ...context,
    resolution: context.resolution * scale,
    pixelsPerUnit: perUnit * chain,
    rootPerUnit: context.rootPerUnit ?? perUnit,
    // The axes apart only when a group scales them apart: the mean is exact otherwise.
    ...(uneven
      ? {
          axisPerUnit: { x: along.x * Math.abs(group.scaleX), y: along.y * Math.abs(group.scaleY) },
        }
      : {}),
  };
}

type ShapeNode = RectFrame | EllipseFrame | PolygonFrame;

function samePaint(a: Paint | null, b: Paint | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (a.kind === 'colour' && b.kind === 'colour') return sameColour(a, b);
  return a.kind === 'gradient' && b.kind === 'gradient' && JSON.stringify(a) === JSON.stringify(b);
}

function sameColour(a: Colour, b: Colour): boolean {
  return a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;
}

function sameStroke(a: FrameStroke | null, b: FrameStroke | null): boolean {
  if (a === b) return true;
  return (
    a !== null &&
    b !== null &&
    a.width === b.width &&
    (a.align ?? 'inside') === (b.align ?? 'inside') &&
    sameColour(a.colour, b.colour)
  );
}

/** A polygon's stroke also looks different with another cap or join (butt and miter when left out). */
function sameLineStroke(a: PolygonFrame['stroke'], b: PolygonFrame['stroke']): boolean {
  if (!sameStroke(a, b)) return false;
  return (a?.cap ?? 'butt') === (b?.cap ?? 'butt') && (a?.join ?? 'miter') === (b?.join ?? 'miter');
}

function sameShadow(a: FrameShadow | null, b: FrameShadow | null): boolean {
  if (a === b) return true;
  return (
    a !== null &&
    b !== null &&
    a.x === b.x &&
    a.y === b.y &&
    a.blur === b.blur &&
    sameColour(a.colour, b.colour)
  );
}

function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
  // The points of a chart drawn from a list are the same array in every frame (the frame keeps
  // them while the list is the same), so the common case needs no comparison of thousands of numbers.
  if (a === b) return true;
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/** Whether two nodes look the same as shapes: all that is needed to draw one again, and nothing of where it is. */
function sameShape(a: ShapeNode, b: ShapeNode): boolean {
  if (
    a.type !== b.type ||
    a.width !== b.width ||
    a.height !== b.height ||
    !samePaint(a.fill, b.fill) ||
    !sameStroke(a.stroke, b.stroke)
  ) {
    return false;
  }
  if (a.type === 'rect' && b.type === 'rect') {
    return sameNumbers(a.radius, b.radius) && sameShadow(a.shadow, b.shadow);
  }
  if (a.type === 'polygon' && b.type === 'polygon') {
    return (
      a.closed === b.closed &&
      sameNumbers(a.points, b.points) &&
      sameNumbers(a.linePoints ?? [], b.linePoints ?? []) &&
      sameLineStroke(a.stroke, b.stroke)
    );
  }
  return true;
}

/**
 * The smooth picture a node is drawn as, or null for a shape that stays a Graphics; `pixels` are
 * the device pixels to a pixel of the node along each axis (see `rasterRect`).
 */
function rasterOf(node: ShapeNode, pixels: AxisPixels): RasterShape | null {
  if (node.type === 'rect') return rasterRect(node, pixels);
  return node.type === 'ellipse' ? rasterEllipse(node) : rasterPolygon(node);
}

class ShapeView extends NodeView {
  private readonly layer = new ShapeLayer(this.display);
  private readonly kind: 'rect' | 'ellipse' | 'polygon';
  private last: ShapeNode | null = null;
  /** The density the shape was last drawn at (the picture of a smooth shape depends on it). */
  private lastDensity = 0;
  /**
   * Whether the shape was last drawn as a picture: a box with square corners changes from the one
   * kind to the other with the device pixels it covers, which can change while its look and its
   * density stay (a resolution a hair off, or its own scale within a step).
   */
  private lastSmooth = false;
  private made: Made = null;

  constructor(kind: 'rect' | 'ellipse' | 'polygon') {
    super();
    this.kind = kind;
  }

  matches(node: FrameNode): boolean {
    return node.type === this.kind;
  }

  update(node: FrameNode, context: ViewContext): void {
    if (node.type !== 'rect' && node.type !== 'ellipse' && node.type !== 'polygon') return;
    this.place(node);
    const perUnit = shapePerUnit(context, node);
    const density = densityOf(perUnit);
    const smooth = rasterOf(node, axisPixels(context, node));
    if (
      this.last !== null &&
      this.lastDensity === density &&
      this.lastSmooth === (smooth !== null) &&
      sameShape(this.last, node)
    ) {
      return;
    }
    this.last = node;
    this.lastDensity = density;
    this.lastSmooth = smooth !== null;
    this.made?.destroy();
    this.made = null;
    if (smooth !== null) {
      this.layer.useRaster(smooth, perUnit);
      return;
    }
    this.layer.useGraphics();
    const { graphics } = this.layer;
    this.made =
      node.type === 'rect'
        ? drawRect(graphics, node)
        : node.type === 'ellipse'
          ? drawEllipse(graphics, node)
          : drawPolygon(graphics, node);
  }

  override destroy(): void {
    this.made?.destroy();
    this.layer.destroy();
    super.destroy();
  }
}

class ImageView extends NodeView {
  private sprite: Sprite | NineSliceSprite | null = null;
  private readonly mask = new MaskLayer(this.display);
  /**
   * What holds the border, above the picture (which is put first): its Graphics and its smooth
   * picture are apart from the picture of the cut (`MaskLayer`), which is a child of the node too.
   */
  private readonly borderHolder = new Container();
  private readonly border = new ShapeLayer(this.borderHolder);
  /** What the border was last drawn for: its look, and the density of its picture. */
  private borderKey = '';
  /** The blur filter of the picture, made when a node asks for a blur and kept for the next one. */
  private blurFilter: BlurFilter | null = null;

  constructor() {
    super();
    this.borderHolder.label = 'border';
    this.display.addChild(this.borderHolder);
  }

  matches(node: FrameNode): boolean {
    return node.type === 'image';
  }

  update(node: FrameNode, context: ViewContext): void {
    if (node.type !== 'image') return;
    this.place(node);
    const picture = context.picture(node.src);
    if (picture === null || node.width <= 0 || node.height <= 0) {
      // Nothing to show: back to what a view that never had a picture looks like, so that a
      // picture that comes later is drawn the same as in a view that was made for it.
      this.#reset();
      return;
    }
    const sliced = picture.slice !== null;
    if (this.sprite === null || sliced !== this.sprite instanceof NineSliceSprite) {
      this.#reset();
      this.sprite = sliced
        ? new NineSliceSprite({ texture: picture.texture })
        : new Sprite(picture.texture);
      this.display.addChildAt(this.sprite, 0);
    }
    const sprite = this.sprite;
    sprite.visible = true;
    sprite.texture = picture.texture;
    sprite.tint = node.tint === null ? 0xffffff : colourNumber(node.tint);
    sprite.alpha = node.tint === null ? 1 : node.tint.a;
    if (sprite instanceof NineSliceSprite) this.#slice(sprite, picture, node);
    else this.#fit(sprite, picture.texture, node);
    this.#blur(sprite, node, context);
    this.#cut(sprite, node, context);
    this.#border(node, context);
  }

  /**
   * Draws the node's stroke over its box, as a rectangle's is drawn: a smooth picture when the
   * box is rounded or not on whole device pixels (`rasterBorder`), a Graphics otherwise.
   */
  #border(node: ImageFrame, context: ViewContext): void {
    const perUnit = shapePerUnit(context, node);
    const smooth = rasterBorder(
      node.stroke,
      node.width,
      node.height,
      node.radius,
      axisPixels(context, node),
    );
    const look = `${node.stroke?.width}|${node.stroke?.align}|${node.stroke?.colour.r}|${node.stroke?.colour.g}|${node.stroke?.colour.b}|${node.stroke?.colour.a}|${node.width}|${node.height}|${node.radius.join(',')}`;
    // A Graphics does not depend on the density; a picture does.
    const key = smooth === null ? `${look}|graphics` : `${look}|${densityOf(perUnit)}`;
    if (key === this.borderKey) return;
    this.borderKey = key;
    if (smooth !== null) {
      this.border.useRaster(smooth, perUnit);
      return;
    }
    this.border.useGraphics();
    drawBorder(this.border.graphics, node.stroke, node.width, node.height, node.radius);
  }

  /**
   * Blurs the picture by the node's `blur`, which is in the pack's own pixels: the filter works in
   * the pixels of the picture it is drawn into, so it is as strong as those are many.
   */
  #blur(sprite: Sprite | NineSliceSprite, node: ImageFrame, context: ViewContext): void {
    const blur = node.blur ?? 0;
    if (blur <= 0) {
      if (sprite.filters !== null && sprite.filters !== undefined) sprite.filters = null;
      return;
    }
    const strength = blur * (context.pixelsPerUnit ?? context.resolution);
    this.blurFilter ??= new BlurFilter({ strength, quality: BLUR_QUALITY });
    if (this.blurFilter.strength !== strength) this.blurFilter.strength = strength;
    const filters = sprite.filters as readonly unknown[] | null | undefined;
    if (filters?.[0] !== this.blurFilter) sprite.filters = [this.blurFilter];
  }

  override destroy(): void {
    this.mask.destroy();
    this.border.destroy();
    super.destroy();
    this.blurFilter?.destroy();
  }

  /** Drops the sprite, its cut and the border: what a view that has drawn nothing yet has. */
  #reset(): void {
    this.mask.uncut();
    this.sprite?.destroy();
    this.sprite = null;
    this.borderKey = '';
    this.border.useGraphics();
    this.border.graphics.clear();
  }

  #slice(sprite: NineSliceSprite, picture: DrawablePicture, node: ImageFrame): void {
    const [top, right, bottom, left] = picture.slice!;
    sprite.topHeight = top;
    sprite.rightWidth = right;
    sprite.bottomHeight = bottom;
    sprite.leftWidth = left;
    sprite.width = node.width;
    sprite.height = node.height;
    sprite.position.set(0, 0);
  }

  /**
   * Fits the picture into the box like CSS's `object-fit`, centred; a picture the user framed
   * covers the box and sits where its framing puts it (the box is a mask over it).
   */
  #fit(sprite: Sprite, texture: Texture, node: ImageFrame): void {
    const { width, height } = node;
    const framing = node.src.frame;
    if (framing !== undefined) {
      const at = framedPictureRect(
        { w: width, h: height },
        { w: texture.width, h: texture.height },
        framing,
      );
      sprite.scale.set(at.w / texture.width, at.h / texture.height);
      sprite.position.set(at.x, at.y);
      return;
    }
    let scaleX = width / texture.width;
    let scaleY = height / texture.height;
    if (node.fit === 'none') {
      scaleX = 1;
      scaleY = 1;
    } else if (node.fit !== 'fill') {
      const scale = node.fit === 'contain' ? Math.min(scaleX, scaleY) : Math.max(scaleX, scaleY);
      scaleX = scale;
      scaleY = scale;
    }
    sprite.scale.set(scaleX, scaleY);
    sprite.position.set(
      (width - texture.width * scaleX) / 2,
      (height - texture.height * scaleY) / 2,
    );
  }

  /**
   * Cuts the picture to the box when it overflows it or has rounded corners (smooth corners, at
   * the density of the node, unless the picture blends otherwise than normally: see `MaskLayer`).
   */
  #cut(sprite: Sprite | NineSliceSprite, node: ImageFrame, context: ViewContext): void {
    const rounded = node.radius.some((radius) => radius > 0);
    const overflows = node.fit === 'cover' || node.fit === 'none' || node.src.frame !== undefined;
    if (rounded || overflows) {
      this.mask.cut(
        sprite,
        node.width,
        node.height,
        node.radius,
        shapePerUnit(context, node),
        node.blend !== 'normal',
      );
    } else {
      this.mask.uncut();
    }
  }
}

function create(node: FrameNode): NodeView {
  switch (node.type) {
    case 'group':
      return new GroupView();
    case 'image':
      return new ImageView();
    case 'text':
      return new TextView();
    default:
      return new ShapeView(node.type);
  }
}

/** Brings `views` (the children of `parent`) to show `nodes`, making and dropping views as needed. */
function reconcile(
  parent: Container,
  views: NodeView[],
  nodes: readonly FrameNode[],
  context: ViewContext,
): void {
  nodes.forEach((node, index) => {
    let view = views[index];
    if (view !== undefined && !view.matches(node, context)) {
      view.destroy();
      view = undefined;
    }
    if (view === undefined) {
      view = create(node);
      views[index] = view;
      parent.addChildAt(view.display, index);
    }
    view.update(node, context);
  });
  for (const view of views.splice(nodes.length)) view.destroy();
}

/** The tree of Pixi objects of one pack element. */
export class PackView {
  readonly display = new Container();
  private readonly views: NodeView[] = [];

  /** Brings the tree to show `nodes`. */
  update(nodes: readonly FrameNode[], context: ViewContext): void {
    reconcile(this.display, this.views, nodes, context);
  }

  /** Removes everything drawn. */
  clear(): void {
    for (const view of this.views.splice(0)) view.destroy();
  }

  destroy(): void {
    this.clear();
    this.display.destroy({ children: true });
  }
}
