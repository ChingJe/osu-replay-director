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

/** Output pixels per reference pixel in a frame `frameHeight` pixels high. */
export function referenceScale(frameHeight: number): number {
  return frameHeight / REFERENCE_FRAME.height;
}

/** The anchor `auto` stands for, for a rectangle. */
export function resolvedAnchor(rect: LayoutRect, anchor: Anchor): Exclude<Anchor, 'auto'> {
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
export function anchorX(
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
