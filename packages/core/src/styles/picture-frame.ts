/** How a picture of the user's is framed, and where it lies in its frame. */

/**
 * How a picture of the user's sits in the frame the style draws: the picture covers the frame (as
 * CSS `object-fit: cover` would), is scaled up by `scale` (1 to 4) and moved by `x` and `y` (-1 to
 * 1: the share of the part that overflows the frame, so that the picture always covers it).
 */
export interface PictureFrame {
  x: number;
  y: number;
  scale: number;
}

/** The framing a picture starts with: filling the frame, centred. */
export const DEFAULT_PICTURE_FRAME: Readonly<PictureFrame> = Object.freeze({
  x: 0,
  y: 0,
  scale: 1,
});

/**
 * Where a picture of `picture` pixels lies in a frame of `frame` pixels (its top left, from the
 * frame's, and its size): covering the frame, scaled up by the framing's scale and moved by its
 * offsets. The one geometry the cards, the elements, the thumbnail and the inspector draw a framed
 * picture by.
 */
export function framedPictureRect(
  frame: Readonly<{ w: number; h: number }>,
  picture: Readonly<{ w: number; h: number }>,
  framing: Readonly<PictureFrame>,
): { x: number; y: number; w: number; h: number } {
  const factor = Math.max(frame.w / picture.w, frame.h / picture.h) * framing.scale;
  const w = picture.w * factor;
  const h = picture.h * factor;
  return {
    x: (frame.w - w) * (0.5 + framing.x / 2),
    y: (frame.h - h) * (0.5 + framing.y / 2),
    w,
    h,
  };
}

/** Limits of {@link PictureFrame}. */
export const PICTURE_FRAME_LIMITS = Object.freeze({
  offset: Object.freeze({ min: -1, max: 1 }),
  scale: Object.freeze({ min: 1, max: 4 }),
});

/** How much a unit of a wheel's `deltaY` zooms a picture: a notch of a mouse wheel (100) is about 16 %. */
const WHEEL_ZOOM = 0.0015;

function clampTo(value: number, limits: Readonly<{ min: number; max: number }>): number {
  return Math.max(limits.min, Math.min(limits.max, value));
}

function tidy4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/**
 * The framing after the picture of `picture` pixels is dragged by (`dx`, `dy`) in the frame's own
 * pixels, from `start`: the picture follows the pointer. The picture always covers the frame, so a
 * side it exactly fits cannot move; the offsets stay within their limits.
 */
export function movedPictureFrame(
  frame: Readonly<{ w: number; h: number }>,
  picture: Readonly<{ w: number; h: number }>,
  start: Readonly<PictureFrame>,
  dx: number,
  dy: number,
): PictureFrame {
  const at = framedPictureRect(frame, picture, start);
  const next: PictureFrame = { ...start };
  if (at.w > frame.w) {
    next.x = tidy4(clampTo(start.x + (2 * dx) / (frame.w - at.w), PICTURE_FRAME_LIMITS.offset));
  }
  if (at.h > frame.h) {
    next.y = tidy4(clampTo(start.y + (2 * dy) / (frame.h - at.h), PICTURE_FRAME_LIMITS.offset));
  }
  return next;
}

/** The framing after a turn of the wheel by `deltaY` (positive: away from the user zooms out). */
export function zoomedPictureFrame(frame: Readonly<PictureFrame>, deltaY: number): PictureFrame {
  const scale = clampTo(frame.scale * Math.exp(-deltaY * WHEEL_ZOOM), PICTURE_FRAME_LIMITS.scale);
  return { ...frame, scale: tidy4(scale) };
}
