/**
 * Pictures the user adds to a video (the image elements): which kinds are taken, how
 * large they may be, and what reading one tells about it. A picture is read by the structure of
 * its file alone (see `probeImage`), never by running a decoder of the system, so that a file
 * that is too large or damaged is refused before anything decodes it.
 */

/** The kinds of picture taken; SVG is not (it can hold scripts, and it draws differently by version). */
export const IMAGE_TYPES = ['png', 'jpeg', 'webp', 'gif'] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];

/**
 * The largest picture taken: a file of 128 MB (a 12-megapixel photo converted to PNG is 15 to 25 MB), 8,192 pixels a side and 40 million pixels in all
 * (a full frame of a 4K video still fits), and an animation of 1,000 frames of 1,000 million
 * pixels in all (480 frames of 1080p, or 1,000 of 1,000×1,000), which bounds the work of
 * decoding every frame of it.
 */
export const IMAGE_LIMITS = Object.freeze({
  bytes: 128 * 1024 * 1024,
  side: 8192,
  pixels: 40_000_000,
  frames: 1000,
  animationPixels: 1_000_000_000,
});

/**
 * The longest side, in pixels, of a picture that is scaled down before it is drawn. Skia's raster
 * image shader has 16-bit coordinates and takes no side over this (its SkImageShader.cpp).
 */
export const SCALED_IMAGE_SIDE = 32_767;

/** What reading a picture told about it. */
export interface ImageInfo {
  type: ImageType;
  /** Its size in pixels as shown (an animation's canvas; a JPEG turned upright by its EXIF orientation). */
  width: number;
  height: number;
  /** How many frames it has: 1 for a still picture. */
  frames: number;
  /** How long each frame shows, ms (see {@link frameDuration}); empty for a still picture. */
  durations: number[];
  /** How many times an animation plays through; 0 for ever (1 for a still picture). */
  plays: number;
}

/**
 * How long an animation frame stored as `stored` ms shows: as browsers show it, a frame of 10 ms
 * or less shows for 100 ms (many old animations store 0).
 */
export function frameDuration(stored: number): number {
  return stored <= 10 ? 100 : stored;
}

/** The result of reading a picture: what it is, or why it is refused (a sentence for the user). */
export type ImageProbe = { ok: true; info: ImageInfo } | { ok: false; problem: string };

/** A picture is refused for `problem`. */
export class ImageProblem extends Error {}

/** Throws an {@link ImageProblem} unless `info` is within {@link IMAGE_LIMITS}, its sides within `side`. */
export function checkImageLimits(
  info: Readonly<ImageInfo>,
  side: number = IMAGE_LIMITS.side,
): void {
  const { pixels, frames } = IMAGE_LIMITS;
  if (info.width < 1 || info.height < 1) throw new ImageProblem('The picture has no pixels.');
  if (info.width > side || info.height > side) {
    throw new ImageProblem(`The picture is larger than ${side} pixels a side.`);
  }
  if (info.width * info.height > pixels) {
    throw new ImageProblem(`The picture has more than ${pixels / 1_000_000} million pixels.`);
  }
  if (info.frames > frames) {
    throw new ImageProblem(`The animation has more than ${frames} frames.`);
  }
  if (info.frames > 1 && info.frames * info.width * info.height > IMAGE_LIMITS.animationPixels) {
    throw new ImageProblem(
      `The animation is too large: its frames have more than ${IMAGE_LIMITS.animationPixels / 1_000_000} million pixels in all.`,
    );
  }
}

/**
 * The frame of an animation to show `time` ms after it started: each frame in turn for its
 * duration, over and over (`plays` times in all, then the last frame stays; for ever when
 * `plays` is 0). Before it starts, and for a still picture, the first frame. A pure function of
 * the time, so that an export shows the same frame however it got there.
 */
export function animationFrameAt(
  durations: readonly number[],
  plays: number,
  time: number,
): number {
  const total = durations.reduce((sum, duration) => sum + duration, 0);
  if (durations.length <= 1 || !(total > 0) || !(time > 0)) return 0;
  const round = Math.floor(time / total);
  if (plays > 0 && round >= plays) return durations.length - 1;
  let left = time - round * total;
  for (let index = 0; index < durations.length; index++) {
    left -= durations[index]!;
    if (left < 0) return index;
  }
  return durations.length - 1;
}
