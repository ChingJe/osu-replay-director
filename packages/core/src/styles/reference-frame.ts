/**
 * The reference frames of layouts: every element is placed in the pixels of the reference frame
 * of the video's shape, whatever the output size. An output frame `W×H` shows a reference pixel
 * as `H / (the reference frame's height)` of its own pixels, and places an element horizontally
 * by its anchor (see {@link anchorX}). Every output size offered has the proportions of its
 * reference frame, so that is a plain scaling; anchors matter only for frames of other ones.
 */

export type FrameShape = 'horizontal' | 'vertical';

interface Size {
  readonly width: number;
  readonly height: number;
}

/** The frame layouts are given in. */
export const REFERENCE_FRAME = Object.freeze({ width: 1920, height: 1080 });

/**
 * How an element keeps its horizontal place in a frame of another shape: `left`, `right` and
 * `center` keep its distance from that edge or from the centre; `auto` picks by where its
 * centre is (the left, middle or right third of the reference frame).
 */
export const ANCHORS = ['auto', 'left', 'center', 'right'] as const;
export type Anchor = (typeof ANCHORS)[number];

/** A rectangle in reference pixels: the element's box before it is rotated. */
export interface LayoutRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The frames layouts are given in. */
export const REFERENCE_FRAMES: Readonly<Record<FrameShape, Readonly<LayoutRect>>> = Object.freeze({
  horizontal: Object.freeze({ x: 0, y: 0, width: 1920, height: 1080 }),
  vertical: Object.freeze({ x: 0, y: 0, width: 1080, height: 1920 }),
});

function shapeOfSize({ width, height }: Size): FrameShape {
  return height > width ? 'vertical' : 'horizontal';
}

/** The reference frame of a frame of `size`. */
export function referenceFrameOf(size: Size): Readonly<LayoutRect> {
  return REFERENCE_FRAMES[shapeOfSize(size)];
}

/** How far outside the reference frame a rectangle may be, and how large, reference pixels. */
export const LAYOUT_RECT_LIMITS = Object.freeze({
  position: { min: -100_000, max: 100_000 },
  size: { min: 1, max: 100_000 },
});

/** The smallest side an edit gives a box, reference pixels. */
export const MIN_BOX_SIDE = 8;

/** Output pixels per reference pixel in a frame of `size`. */
export function referenceScale(size: Size): number {
  return size.height / referenceFrameOf(size).height;
}

/** The anchor `auto` stands for, for a rectangle of a reference frame `width` wide. */
function resolvedAnchor(rect: LayoutRect, width: number, anchor: Anchor): Exclude<Anchor, 'auto'> {
  if (anchor !== 'auto') return anchor;
  const centre = rect.x + rect.width / 2;
  const third = width / 3;
  if (centre < third) return 'left';
  if (centre > 2 * third) return 'right';
  return 'center';
}

/**
 * Where the left edge of a rectangle of a reference frame `referenceWidth` wide is in a frame
 * `frameWidth` wide whose pixels are `scale` reference pixels (see {@link referenceScale}), by
 * its anchor. In a frame of the reference size (scale 1) this is `rect.x` for every anchor.
 */
function anchorX(
  rect: LayoutRect,
  referenceWidth: number,
  frameWidth: number,
  scale: number,
  anchor: Anchor,
): number {
  switch (resolvedAnchor(rect, referenceWidth, anchor)) {
    case 'left':
      return rect.x * scale;
    case 'right':
      return frameWidth - (referenceWidth - rect.x) * scale;
    case 'center':
      return frameWidth / 2 + (rect.x - referenceWidth / 2) * scale;
  }
}

/** A rectangle of the reference frame in the pixels of a `frameWidth × frameHeight` frame. */
export function toFrameRect(
  rect: LayoutRect,
  frameWidth: number,
  frameHeight: number,
  anchor: Anchor = 'auto',
): LayoutRect {
  const size = { width: frameWidth, height: frameHeight };
  const scale = referenceScale(size);
  return {
    x: anchorX(rect, referenceFrameOf(size).width, frameWidth, scale, anchor),
    y: rect.y * scale,
    width: rect.width * scale,
    height: rect.height * scale,
  };
}

/**
 * `rect` at `size`, keeping the point it is anchored by: in each direction its near edge when it
 * is in the first or last third of `frame` (the reference frame), otherwise its middle (as elements keep
 * their distance from the nearest edge or the centre on frames of other shapes).
 */
export function resizedInPlace(rect: Readonly<LayoutRect>, size: Size, frame: Size): LayoutRect {
  const place = (start: number, length: number, next: number, side: number): number => {
    const middle = start + length / 2;
    if (middle < side / 3) return start;
    if (middle > (side * 2) / 3) return start + length - next;
    return middle - next / 2;
  };
  return {
    x: place(rect.x, rect.width, size.width, frame.width),
    y: place(rect.y, rect.height, size.height, frame.height),
    width: size.width,
    height: size.height,
  };
}

/**
 * What a clip's box becomes when its style changes: `keep` it, take the new style's own place
 * (`own`), or take the size given, staying where it is.
 */
export type BoxOnStyleChange = 'keep' | 'own' | { readonly width: number; readonly height: number };

/** How a style is placed by whoever draws it: by itself (the skin's), in a box, or filling it. */
export type StylePlace =
  | { readonly placement: 'anchored' }
  | {
      readonly placement: 'box' | 'fill';
      readonly defaultBox: { readonly width: number; readonly height: number };
    };

/**
 * What an element's box becomes when its style changes from `from` to `to` (a style that is not
 * drawn is `undefined`):
 * - `keep`: both place themselves, or each is drawn in a box or fills it (a style that fills
 *   takes whatever box it is given, and a box style's natural size is only a default), or both
 *   are drawn in a box of the same natural size;
 * - the new style's natural size, when both are drawn in boxes of different sizes (a key
 *   overlay's narrow column would squash a wide trail), the element staying where it is;
 * - `own`: the new style's own place, between a style that places itself and one in a box.
 */
export function boxAfterStyleChange(
  from: StylePlace | undefined,
  to: StylePlace | undefined,
): BoxOnStyleChange {
  if (from === undefined || to === undefined) return 'own';
  if (from.placement === 'anchored' || to.placement === 'anchored') {
    return from.placement === to.placement ? 'keep' : 'own';
  }
  if (from.placement === 'fill' || to.placement === 'fill') return 'keep';
  const { width, height } = to.defaultBox;
  return from.defaultBox.width === width && from.defaultBox.height === height
    ? 'keep'
    : { width, height };
}
