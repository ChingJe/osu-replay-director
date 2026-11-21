/**
 * Puts a resolved frame of a style pack (`FrameNode`s) on the screen: a tree of Pixi display
 * objects that is kept from frame to frame and brought up to date, so that only what changed is
 * drawn again. A node is matched to the object at its place in the tree; when the kind of node
 * at a place changes (a `repeat` that now has fewer items) the object is made again.
 */

import { Container, Graphics, NineSliceSprite, Sprite, Text } from 'pixi.js';
import type { Texture } from 'pixi.js';
import { ALIGN_SHARE, colourNumber, lineShift } from '@ord/core';
import type {
  Colour,
  EllipseFrame,
  FrameNode,
  FrameShadow,
  FrameStroke,
  ImageFrame,
  ImageRef,
  Paint,
  PolygonFrame,
  RectFrame,
  TextFrame,
} from '@ord/core';
import type { Made } from './pack-shapes.ts';
import {
  drawBorder,
  drawEllipse,
  drawMask,
  drawPlate,
  drawPolygon,
  drawRect,
} from './pack-shapes.ts';
import type { PackTextMeasurer } from './pack-text.ts';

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
}

const NO_TRANSLATE: readonly [number, number] = [0, 0];

abstract class NodeView {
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

class GroupView extends NodeView {
  private readonly content = new Container();
  private mask: Graphics | null = null;
  private readonly children: NodeView[] = [];
  private maskKey = '';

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
    this.#clip(node);
    reconcile(this.content, this.children, node.children, enlarged(context, node));
  }

  #clip(node: Extract<FrameNode, { type: 'group' }>): void {
    if (!node.clip) {
      if (this.mask !== null) {
        this.display.mask = null;
        this.mask.destroy();
        this.mask = null;
        this.maskKey = '';
      }
      return;
    }
    if (this.mask === null) {
      this.mask = new Graphics();
      this.display.addChild(this.mask);
      this.display.mask = this.mask;
    }
    const key = `${node.width}|${node.height}|${node.radius.join(',')}`;
    if (key === this.maskKey) return;
    this.maskKey = key;
    drawMask(this.mask, node.width, node.height, node.radius);
  }
}

/**
 * The context of what is in `group`: a group scaled up draws its text at a higher resolution, so
 * that the text stays sharp at its scale. A group scaled down leaves it as it is.
 */
function enlarged(context: ViewContext, group: FrameNode): ViewContext {
  const scale = Math.max(1, Math.abs(group.scaleX), Math.abs(group.scaleY));
  return scale === 1 ? context : { ...context, resolution: context.resolution * scale };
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

class ShapeView extends NodeView {
  private readonly graphics = new Graphics();
  private readonly kind: 'rect' | 'ellipse' | 'polygon';
  private last: ShapeNode | null = null;
  private made: Made = null;

  constructor(kind: 'rect' | 'ellipse' | 'polygon') {
    super();
    this.kind = kind;
    this.display.addChild(this.graphics);
  }

  matches(node: FrameNode): boolean {
    return node.type === this.kind;
  }

  update(node: FrameNode): void {
    if (node.type !== 'rect' && node.type !== 'ellipse' && node.type !== 'polygon') return;
    this.place(node);
    if (this.last !== null && sameShape(this.last, node)) return;
    this.last = node;
    this.made?.destroy();
    this.made =
      node.type === 'rect'
        ? drawRect(this.graphics, node)
        : node.type === 'ellipse'
          ? drawEllipse(this.graphics, node)
          : drawPolygon(this.graphics, node);
  }

  override destroy(): void {
    this.made?.destroy();
    super.destroy();
  }
}

class ImageView extends NodeView {
  private sprite: Sprite | NineSliceSprite | null = null;
  private readonly mask = new Graphics();
  private readonly border = new Graphics();
  private masked = false;
  private maskKey = '';
  private borderKey = '';

  constructor() {
    super();
    this.display.addChild(this.mask, this.border);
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
    this.#cut(sprite, node);
    const border = `${node.stroke?.width}|${node.stroke?.align}|${node.stroke?.colour.r}|${node.stroke?.colour.g}|${node.stroke?.colour.b}|${node.stroke?.colour.a}|${node.width}|${node.height}|${node.radius.join(',')}`;
    if (border !== this.borderKey) {
      this.borderKey = border;
      drawBorder(this.border, node.stroke, node.width, node.height, node.radius);
    }
  }

  /** Drops the sprite, its cut and the border: what a view that has drawn nothing yet has. */
  #reset(): void {
    this.sprite?.destroy();
    this.sprite = null;
    this.masked = false;
    this.maskKey = '';
    this.borderKey = '';
    this.mask.clear();
    this.border.clear();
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

  /** Fits the picture into the box like CSS's `object-fit`, centred. */
  #fit(sprite: Sprite, texture: Texture, node: ImageFrame): void {
    const { width, height } = node;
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

  /** Cuts the picture to the box when it overflows it or has rounded corners. */
  #cut(sprite: Sprite | NineSliceSprite, node: ImageFrame): void {
    const rounded = node.radius.some((radius) => radius > 0);
    const overflows = node.fit === 'cover' || node.fit === 'none';
    const wanted = rounded || overflows;
    if (!wanted) {
      if (this.masked) {
        sprite.mask = null;
        this.masked = false;
        this.maskKey = '';
        this.mask.clear();
      }
      return;
    }
    const key = `${node.width}|${node.height}|${node.radius.join(',')}`;
    if (key !== this.maskKey) {
      this.maskKey = key;
      drawMask(this.mask, node.width, node.height, node.radius);
    }
    if (!this.masked) {
      sprite.mask = this.mask;
      this.masked = true;
    }
  }
}

/** Where in the text its anchor is, by its alignment (`baseline` is placed by its ascent instead). */
const ANCHOR_Y = { top: 0, middle: 0.5, baseline: 0, bottom: 1 } as const;

class TextView extends NodeView {
  private shadowKey = '';
  private readonly text = new Text({ text: '', style: { fontSize: 16 } });
  /** The plate under the text, made when the text has one (it is the first thing drawn). */
  private plate: Graphics | null = null;
  private plateKey = '';
  private plateMade: Made = null;

  constructor() {
    super();
    this.display.addChild(this.text);
  }

  matches(node: FrameNode): boolean {
    return node.type === 'text';
  }

  update(node: FrameNode, context: ViewContext): void {
    if (node.type !== 'text') return;
    this.place(node);
    const { text } = this;
    this.#style(node, context);
    this.#plate(node);
    if (text.text !== node.text) text.text = node.text;
    const resolution = Math.max(1, context.resolution);
    if (text.resolution !== resolution) text.resolution = resolution;
    // Shrunk in both directions, the text is as much lower as it is narrower.
    text.scale.set(node.shrink, node.shrinkBoth === true ? node.shrink : 1);
    // The text is placed by PixiJS's anchor (which the application's own overlays always used), so
    // that a centred text is centred as drawn. The anchor counts the distance of a shadow in the
    // size it multiplies; that is added back here, so that a shadow never moves the text: it sits
    // where its box and alignment say. A baseline is the text's top less its ascent.
    const grow = node.shadow === null ? 0 : Math.hypot(node.shadow.x, node.shadow.y);
    const ax = ALIGN_SHARE[node.align];
    const ay = node.valign === 'baseline' ? 0 : ANCHOR_Y[node.valign];
    text.anchor.set(ax, ay);
    // The display's origin is the node's top left corner.
    // A line height above the font's sets the glyphs lower in their line; the first baseline
    // is still the one that sits on the box's bottom edge.
    const lineHeight =
      node.lineHeight === undefined
        ? 0
        : node.lineHeight * node.size * (node.shrinkBoth === true ? node.shrink : 1);
    text.position.set(
      node.width * ax + grow * ax,
      node.valign === 'baseline'
        ? node.height - node.ascent - lineShift(lineHeight, node.ascent, node.descent)
        : node.height * ay + grow * ay,
    );
    // A tint multiplies the drawn text, so a white text tinted differs at the glyph edges from
    // the same text filled with that colour.
    text.tint = node.tint === null ? 0xffffff : colourNumber(node.tint);
    text.alpha = node.tint === null ? node.colour.a : node.colour.a * node.tint.a;
  }

  /** The plate behind the text, drawn again only when it changes. */
  #plate(node: TextFrame): void {
    const { plate } = node;
    if (plate === undefined) {
      if (this.plate === null) return;
      this.plateMade?.destroy();
      this.plateMade = null;
      this.plate.destroy();
      this.plate = null;
      this.plateKey = '';
      return;
    }
    if (this.plate === null) {
      this.plate = new Graphics();
      this.display.addChildAt(this.plate, 0);
    }
    const key = JSON.stringify(plate);
    if (key === this.plateKey) return;
    this.plateKey = key;
    this.plate.position.set(plate.x, plate.y);
    this.plateMade?.destroy();
    this.plateMade = drawPlate(this.plate, plate);
  }

  override destroy(): void {
    this.plateMade?.destroy();
    super.destroy();
  }

  #style(node: TextFrame, context: ViewContext): void {
    const style = this.text.style;
    const base = context.measurer.style(node);
    const family = base.fontFamily;
    if (style.fontFamily !== family) style.fontFamily = family;
    if (style.fontSize !== node.size) style.fontSize = node.size;
    if (style.fontWeight !== base.fontWeight) style.fontWeight = base.fontWeight;
    if (style.fontStyle !== base.fontStyle) style.fontStyle = base.fontStyle;
    if (style.letterSpacing !== node.letterSpacing) style.letterSpacing = node.letterSpacing;
    // A text that wraps breaks into lines at its box's width (inside a word that is longer than
    // that) and aligns them as it is aligned; it is measured the same way (`PackTextMeasurer`).
    // (A text shrunk in both directions breaks at the width its shrunk size has room for.)
    const lineWidth = Math.max(1, node.shrinkBoth === true ? node.width / node.shrink : node.width);
    if (style.wordWrap !== node.wrap) style.wordWrap = node.wrap;
    if (node.wrap) {
      if (!style.breakWords) style.breakWords = true;
      if (style.wordWrapWidth !== lineWidth) style.wordWrapWidth = lineWidth;
    }
    // The line height is in sizes of the font (the text's own size, which a shrink scales along
    // with the line height); without one the font's own is used.
    const lineHeight = node.lineHeight === undefined ? 0 : node.lineHeight * node.size;
    if (style.lineHeight !== lineHeight) style.lineHeight = lineHeight;
    // Room round the glyphs for a shadow's blur (PixiJS's own padding of the text's picture).
    const bleed = node.bleed ?? 0;
    if (style.padding !== bleed) style.padding = bleed;
    const lineAlign = node.wrap ? node.align : 'left';
    if (style.align !== lineAlign) style.align = lineAlign;
    const fill = colourNumber(node.colour);
    if (style.fill !== fill) style.fill = fill;
    const shadow = node.shadow;
    if (shadow === null) {
      if (style.dropShadow) style.dropShadow = false;
    } else {
      // Assigning a shadow makes the text draw again, so only a different one is assigned.
      const key = `${shadow.x}|${shadow.y}|${shadow.blur}|${shadow.colour.r}|${shadow.colour.g}|${shadow.colour.b}|${shadow.colour.a}`;
      if (key !== this.shadowKey) {
        this.shadowKey = key;
        style.dropShadow = {
          color: colourNumber(shadow.colour),
          alpha: shadow.colour.a,
          blur: shadow.blur,
          distance: Math.hypot(shadow.x, shadow.y),
          angle: Math.atan2(shadow.y, shadow.x),
        };
      }
    }
    if (shadow === null) this.shadowKey = '';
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
