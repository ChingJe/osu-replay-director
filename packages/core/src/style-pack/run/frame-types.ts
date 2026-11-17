/**
 * What one frame of a style pack resolves to: a tree of nodes whose every property is a plain
 * number, text or colour, laid out in the pack's reference pixels. The renderer only draws it;
 * it works out nothing of the pack's expressions. A node whose data is missing (a property that
 * is `null`) is not in the tree.
 */

import type { Colour, Gradient, ImageRef } from './values.ts';

export type Paint = Colour | Gradient;

export interface FrameStroke {
  readonly width: number;
  readonly colour: Colour;
}

export interface FrameShadow {
  readonly x: number;
  readonly y: number;
  readonly blur: number;
  readonly colour: Colour;
}

/** Corner radii: top left, top right, bottom right, bottom left. */
export type Radii = readonly [number, number, number, number];

export type BlendMode = 'normal' | 'add' | 'multiply' | 'screen';

export interface FrameBase {
  readonly id: string | null;
  /** The node's box in its parent's coordinates. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** The point of the box that turning and scaling keep fixed. */
  readonly originX: number;
  readonly originY: number;
  /** Degrees, clockwise. */
  readonly rotation: number;
  readonly scaleX: number;
  readonly scaleY: number;
  /** 0–1 (the parents' opacity multiplies it when drawn). */
  readonly opacity: number;
  readonly blend: BlendMode;
}

export interface GroupFrame extends FrameBase {
  readonly type: 'group';
  /** Whether the children are cut to the box (with `radius`). */
  readonly clip: boolean;
  readonly radius: Radii;
  readonly children: readonly FrameNode[];
}

export interface RectFrame extends FrameBase {
  readonly type: 'rect';
  readonly radius: Radii;
  readonly fill: Paint | null;
  readonly stroke: FrameStroke | null;
  readonly shadow: FrameShadow | null;
}

export interface EllipseFrame extends FrameBase {
  readonly type: 'ellipse';
  readonly fill: Paint | null;
  readonly stroke: FrameStroke | null;
}

export interface PolygonFrame extends FrameBase {
  readonly type: 'polygon';
  /** x, y, x, y… in the node's own coordinates. */
  readonly points: readonly number[];
  readonly closed: boolean;
  readonly fill: Paint | null;
  readonly stroke: FrameStroke | null;
}

export type ImageFit = 'fill' | 'contain' | 'cover' | 'none';

export interface ImageFrame extends FrameBase {
  readonly type: 'image';
  readonly src: ImageRef;
  readonly fit: ImageFit;
  readonly tint: Colour | null;
  readonly radius: Radii;
  readonly stroke: FrameStroke | null;
}

export type TextAlign = 'left' | 'center' | 'right';
export type TextVAlign = 'top' | 'middle' | 'baseline' | 'bottom';

export interface TextFrame extends FrameBase {
  readonly type: 'text';
  readonly text: string;
  /** A role of the theme, a shipped font or a font of the pack, by id. */
  readonly font: string;
  readonly size: number;
  readonly weight: number;
  /** Pixels. */
  readonly letterSpacing: number;
  readonly colour: Colour;
  readonly align: TextAlign;
  readonly valign: TextVAlign;
  readonly uppercase: boolean;
  readonly tabular: boolean;
  readonly shadow: FrameShadow | null;
  /** The text's width as drawn (after `maxWidth` shrank it), and the font's measures. */
  readonly textWidth: number;
  readonly ascent: number;
  readonly descent: number;
  /** The horizontal shrink `maxWidth` asks for (1: none). */
  readonly shrink: number;
}

export type FrameNode =
  GroupFrame | RectFrame | EllipseFrame | PolygonFrame | ImageFrame | TextFrame;

/** Where the top left corner of a text node's text is, in its parent's coordinates. */
export function textCorner(node: TextFrame): { x: number; y: number } {
  const wide = node.textWidth;
  const left =
    node.align === 'left'
      ? node.x
      : node.align === 'center'
        ? node.x + node.width / 2 - wide / 2
        : node.x + node.width - wide;
  const height = node.ascent + node.descent;
  const top =
    node.valign === 'top'
      ? node.y
      : node.valign === 'middle'
        ? node.y + node.height / 2 - height / 2
        : node.valign === 'baseline'
          ? node.y + node.height - node.ascent
          : node.y + node.height - height;
  return { x: left, y: top };
}
