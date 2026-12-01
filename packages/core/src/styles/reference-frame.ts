/**
 * The reference frame of layouts: every element is placed in the pixels of a 1920x1080 frame,
 * whatever the output size. An output frame `W×H` shows a reference pixel as `H / 1080` of its
 * own pixels (as the skin's HUD scales with the frame's height), and places an element
 * horizontally by its anchor (see {@link anchorX}). Every output size offered is 16:9, so today
 * that is a plain scaling; anchors matter only for frames of another shape.
 */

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

/** How far outside the reference frame a rectangle may be, and how large, reference pixels. */
export const LAYOUT_RECT_LIMITS = Object.freeze({
  position: { min: -100_000, max: 100_000 },
  size: { min: 1, max: 100_000 },
});

/** The smallest side an edit gives a box, reference pixels. */
export const MIN_BOX_SIDE = 8;

/** Output pixels per reference pixel in a frame `frameHeight` pixels high. */
export function referenceScale(frameHeight: number): number {
  return frameHeight / REFERENCE_FRAME.height;
}

/** The anchor `auto` stands for, for a rectangle. */
function resolvedAnchor(rect: LayoutRect, anchor: Anchor): Exclude<Anchor, 'auto'> {
  if (anchor !== 'auto') return anchor;
  const centre = rect.x + rect.width / 2;
  const third = REFERENCE_FRAME.width / 3;
  if (centre < third) return 'left';
  if (centre > 2 * third) return 'right';
  return 'center';
}

/**
 * Where a rectangle's left edge is in a frame `frameWidth` wide whose pixels are `scale`
 * reference pixels (see {@link referenceScale}), by its anchor. In a 1920 pixel wide frame
 * (scale 1) this is `rect.x` for every anchor.
 */
function anchorX(
  rect: LayoutRect,
  frameWidth: number,
  scale: number,
  anchor: Anchor = 'auto',
): number {
  switch (resolvedAnchor(rect, anchor)) {
    case 'left':
      return rect.x * scale;
    case 'right':
      return frameWidth - (REFERENCE_FRAME.width - rect.x) * scale;
    case 'center':
      return frameWidth / 2 + (rect.x - REFERENCE_FRAME.width / 2) * scale;
  }
}

/** A rectangle of the reference frame in the pixels of a `frameWidth × frameHeight` frame. */
export function toFrameRect(
  rect: LayoutRect,
  frameWidth: number,
  frameHeight: number,
  anchor: Anchor = 'auto',
): LayoutRect {
  const scale = referenceScale(frameHeight);
  return {
    x: anchorX(rect, frameWidth, scale, anchor),
    y: rect.y * scale,
    width: rect.width * scale,
    height: rect.height * scale,
  };
}

/**
 * `rect` at `size`, keeping the point it is anchored by: in each direction its near edge when it
 * is in the first or last third of the reference frame, otherwise its middle (as elements keep
 * their distance from the nearest edge or the centre on frames of other shapes).
 */
export function resizedInPlace(
  rect: Readonly<LayoutRect>,
  size: { readonly width: number; readonly height: number },
): LayoutRect {
  const place = (start: number, length: number, next: number, frame: number): number => {
    const middle = start + length / 2;
    if (middle < frame / 3) return start;
    if (middle > (frame * 2) / 3) return start + length - next;
    return middle - next / 2;
  };
  return {
    x: place(rect.x, rect.width, size.width, REFERENCE_FRAME.width),
    y: place(rect.y, rect.height, size.height, REFERENCE_FRAME.height),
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
