/**
 * How large the converted file is, for each quality and size, told before the user chooses
 * (`estimatesFor`, about, never exact; the disk-space check uses it), or nothing when the size of
 * the picture is not known.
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
const SOUND_BITS_PER_SECOND = 192_000;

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

/** How large converting `facts` makes the file, at each quality and size; null when nothing is known of its picture. */
export function estimatesFor(facts: MediaFacts) {
  if (facts.video === null && facts.kind !== 'audio') return null;
  const seconds = (facts.durationMs ?? 0) / 1000;
  const { pixels, fps } = workOf(facts);
  const make = (quality: ConvertQuality, half: boolean) => {
    const size = half ? pixels / 4 : pixels;
    return {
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
