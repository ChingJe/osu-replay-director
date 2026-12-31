/**
 * What one frame of a style pack resolves to: a tree of nodes whose every property is a plain
 * number, text or colour, laid out in the pack's reference pixels. The renderer only draws it;
 * it works out nothing of the pack's expressions. A node whose data is missing (a property that
 * is `null`) is not in the tree.
 */

import type { Colour, Gradient, ImageRef } from './values.ts';

export type Paint = Colour | Gradient;

/** Where a box's stroke is drawn relative to its edge; `inside` is the default. */
export type StrokeAlign = 'inside' | 'center' | 'outside' | 'inward';

export interface FrameStroke {
  readonly width: number;
  readonly colour: Colour;
  /** Left out when `inside`. Only the stroke of a rectangle, ellipse or image has one. */
  readonly align?: StrokeAlign;
}

/** How the ends of a line are capped, and its corners joined (as in CSS and SVG). */
export type StrokeCap = 'butt' | 'round' | 'square';
export type StrokeJoin = 'miter' | 'round' | 'bevel';

/**
 * An object while it is being made: the members that are left out when they are the default are
 * set after it. (A conditional `...(x ? { a } : {})` in an object literal costs more than the rest
 * of the literal; a frame is made for every node of every frame drawn, so it is avoided.)
 */
export type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** The stroke of a polygon: a `cap` or `join` is left out when it is the default (`butt`, `miter`). */
export interface LineStroke extends FrameStroke {
  readonly cap?: StrokeCap;
  readonly join?: StrokeJoin;
}

/** The outline of a text: a band `width` wide round the glyphs, rounded at the corners. */
export interface FrameOutline {
  readonly width: number;
  readonly colour: Colour;
  /** Drawn in one picture with the glyphs, so that their shadow is cast by the outlined letters. */
  joined?: true;
}

/** The glow of a text: a blur round the glyphs that does not move, drawn in `strength` layers. */
export interface FrameGlow {
  readonly blur: number;
  readonly colour: Colour;
  readonly strength: number;
}

export interface FrameShadow {
  readonly x: number;
  readonly y: number;
  readonly blur: number;
  readonly colour: Colour;
  /** Set for the shadow of the theme's `Text shadow`, cast by the letters and their outline. */
  readonly themed?: true;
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
  /** Set on a child its row may leave out (`optional`); left out otherwise. */
  readonly optional?: true;
  /**
   * How far the node is drawn from its box, in its parent's pixels, after the layout and without
   * turning or scaling it; left out when it is not moved.
   */
  readonly translate?: readonly [number, number];
  /**
   * The list item the node was made for, when it is what a `repeat` over a list made for one of
   * its items; left out otherwise. The host that made the list can tell which of its entries the
   * node shows (the monitor picks a leaderboard's row this way). Not part of what is drawn, and
   * not part of the pack format: a pack cannot read it.
   */
  readonly item?: unknown;
}

export interface GroupFrame extends FrameBase {
  readonly type: 'group';
  /** Whether the children are cut to the box (with `radius`). */
  readonly clip: boolean;
  readonly radius: Radii;
  /** Set when the box was fitted to the children (`hug`); left out otherwise. */
  readonly hugged?: true;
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
  /** The points the stroke follows, open, when it is not the outline (`strokePoints`). */
  readonly linePoints?: readonly number[];
  readonly fill: Paint | null;
  readonly stroke: LineStroke | null;
}

export type ImageFit = 'fill' | 'contain' | 'cover' | 'none';

export interface ImageFrame extends FrameBase {
  readonly type: 'image';
  readonly src: ImageRef;
  readonly fit: ImageFit;
  readonly tint: Colour | null;
  readonly radius: Radii;
  readonly stroke: FrameStroke | null;
  /** The blur of the picture, reference px; left out when there is none. */
  readonly blur?: number;
}

export type TextAlign = 'left' | 'center' | 'right';
export type TextVAlign = 'top' | 'middle' | 'baseline' | 'bottom';

/** One line of a text that wraps, in the text node's own coordinates. */
export interface TextLine {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The plate behind a text, in the text node's own coordinates. */
export interface TextPlate {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly radius: number;
  readonly fill: Paint;
  readonly stroke: FrameStroke | null;
  /**
   * Set for a plate that is a parallelogram: its top edge is moved right by this much, px (the
   * plate's box is as wide as the top and the bottom edge together span), and it has no rounded
   * corners (its stroke, if any, is a band inside the slanted outline); left out for a rectangle.
   */
  readonly slant?: number;
}

/**
 * A text placed by its cap edge instead of the font's own box: its box is as high as a capital
 * letter (from the cap line to the baseline), and its ink is centred across the text's width.
 */
export interface CapEdge {
  /** The height of the text's box: that of a capital letter, as drawn. */
  readonly height: number;
  /**
   * How far, in the node's pixels, the glyphs are moved from where the font's box (the node's
   * `valign`) holds them: down, so that the capitals are held where the box says, and right,
   * so that the ink is as far from the box's left edge as from its right.
   */
  readonly shiftX: number;
  readonly shiftY: number;
}

export interface TextFrame extends FrameBase {
  readonly type: 'text';
  readonly text: string;
  /** A role of the theme, a shipped font or a font of the pack, by id. */
  readonly font: string;
  readonly size: number;
  readonly weight: number;
  /** Drawn in italic; left out (not false) of a text that is upright. */
  readonly italic?: boolean;
  /** Pixels. */
  readonly letterSpacing: number;
  readonly colour: Colour;
  readonly align: TextAlign;
  readonly valign: TextVAlign;
  readonly uppercase: boolean;
  readonly tabular: boolean;
  /** Whether the text breaks into lines at the node's width (then `lines` is set). */
  readonly wrap: boolean;
  /** The lines of a text that wraps as drawn: where and how large; empty without `wrap`. */
  readonly lines: readonly TextLine[];
  readonly shadow: FrameShadow | null;
  /**
   * A second print of the letters that the style writes as their shadow (`shadowIsPrint`), over
   * the theme's `shadow`; set only where the theme has one, and otherwise it is `shadow`.
   */
  readonly print?: FrameShadow;
  /** The band round the glyphs, under their fill and over the glow; left out without one. */
  readonly outline?: FrameOutline;
  /** The glow round the glyphs, over the shadow and under the outline; left out without one. */
  readonly glow?: FrameGlow;
  /**
   * A gradient that colours the glyphs instead of `colour` (which is then the solid colour the
   * node would have without it); left out for a text of one plain colour. It is spread over
   * `colourBox`.
   */
  readonly gradient?: Gradient;
  /**
   * What `gradient` is spread over, in the text node's own coordinates: the union of the boxes
   * of the text's lines as drawn. Set with `gradient` (when the text has any line).
   */
  readonly colourBox?: TextLine;
  /** The text's width as drawn (after `maxWidth` shrank it), and the font's measures. */
  readonly textWidth: number;
  readonly ascent: number;
  readonly descent: number;
  /** The horizontal shrink `maxWidth` asks for (1: none). */
  readonly shrink: number;
  /**
   * Set when the text shrinks in both directions (`shrink: "both"`) and is shrunk: it is drawn
   * `shrink` as high as it is wide, and `ascent`, `descent` and `lines` are those of the shrunk
   * text. Left out otherwise.
   */
  readonly shrinkBoth?: true;
  /**
   * Set when the text's letters are spaced wider than its `fitSpacing` (below 1): the text is
   * laid out at `fitSpacing` and drawn with the spacing it has, made this much smaller in both
   * directions on top of `shrink`, so that it is as wide as it was laid out. `ascent`, `descent`,
   * `lines` and `textWidth` are those of the text as drawn. Left out otherwise.
   */
  readonly fitScale?: number;
  /** The distance from one line to the next, in sizes of the font; left out for the font's own. */
  readonly lineHeight?: number;
  /** Set when the text is placed by its cap edge (`textEdge: "cap"`); left out otherwise. */
  readonly capEdge?: CapEdge;
  /** Room kept round the glyphs for the shadow's blur, px; left out when none. */
  readonly bleed?: number;
  /** The plate behind the text; left out without one. */
  readonly plate?: TextPlate;
  /** A colour the drawn text (its glyphs and shadow) is multiplied by; null: none. */
  readonly tint: Colour | null;
}

export type FrameNode =
  GroupFrame | RectFrame | EllipseFrame | PolygonFrame | ImageFrame | TextFrame;
