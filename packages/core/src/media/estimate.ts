/**
 * What converting a file takes: how long and how large the converted file is, for each quality
 * and size, told before the user chooses (`estimatesFor`, about, never exact); and how fast this
 * computer converted a file once it has (`measuredPixelsPerSecond`), which the next estimate uses.
 * The bits a pixel takes also set the bitrate of an encoder that has no quality setting of its own.
 */

import type { MediaFacts } from './facts.ts';
import type { ConvertQuality } from './inspection.ts';
import { MEDIA_LIMITS } from './limits.ts';

/** The bits a pixel takes in the converted file at each quality (an average over usual footage). */
export const BITS_PER_PIXEL: Readonly<Record<ConvertQuality, number>> = {
  efficient: 0.05,
  balanced: 0.08,
  high: 0.14,
};
/** How much faster or slower than the balanced quality each one converts. */
const SPEED_FACTOR: Readonly<Record<ConvertQuality, number>> = {
  efficient: 1.6,
  balanced: 1,
  high: 0.5,
};
/** Pixels a second a computer converts at the balanced quality, before this one has been measured (a cautious guess). */
const DEFAULT_PIXELS_PER_SECOND = 4_000_000;
const SOUND_BITS_PER_SECOND = 192_000;
/** Seconds a conversion takes whatever the file (starting ffmpeg, finishing the file). */
const FIXED_SECONDS = 1;

/** The pixels of a frame of the converted video and its frame rate: what the encoder works on. */
function workOf(facts: MediaFacts): { pixels: number; fps: number } {
  const video = facts.video;
  const fit =
    video === null ? 1 : Math.min(1, MEDIA_LIMITS.side / Math.max(video.width, video.height));
  return {
    pixels: video === null ? 0 : video.width * fit * (video.height * fit),
    fps: Math.min(video?.frameRate?.average ?? 30, MEDIA_LIMITS.fps),
  };
}

/** How long and how large converting `facts` is, at each quality and size; `speed` is what this computer measured (null before it has). */
export function estimatesFor(facts: MediaFacts, speed: number | null) {
  const seconds = (facts.durationMs ?? 0) / 1000;
  const { pixels, fps } = workOf(facts);
  const pixelsPerSecond = speed ?? DEFAULT_PIXELS_PER_SECOND;
  const make = (quality: ConvertQuality, half: boolean) => {
    const size = half ? pixels / 4 : pixels;
    const pixelRate = Math.max(size * fps, 1);
    return {
      seconds: Math.ceil(
        (seconds * pixelRate) / (pixelsPerSecond * SPEED_FACTOR[quality]) + FIXED_SECONDS,
      ),
      bytes: Math.round(
        (size * fps * BITS_PER_PIXEL[quality] * seconds +
          facts.sounds.length * SOUND_BITS_PER_SECOND * seconds) /
          8,
      ),
    };
  };
  const both = (quality: ConvertQuality) => ({
    full: make(quality, false),
    half: make(quality, true),
  });
  return { efficient: both('efficient'), balanced: both('balanced'), high: both('high') };
}

/**
 * How many pixels a second (at the balanced quality) a conversion of `facts` at `quality` and
 * `half` the size ran at, when it took `elapsedMs`; null when the file has no picture or the
 * time is too short to tell anything.
 */
export function measuredPixelsPerSecond(
  facts: MediaFacts,
  quality: ConvertQuality,
  half: boolean,
  elapsedMs: number,
): number | null {
  const { pixels, fps } = workOf(facts);
  const seconds = (facts.durationMs ?? 0) / 1000;
  const working = elapsedMs / 1000 - FIXED_SECONDS;
  if (pixels === 0 || seconds === 0 || working < 2) return null;
  const size = half ? pixels / 4 : pixels;
  return Math.round((seconds * size * fps) / (working * SPEED_FACTOR[quality]));
}
