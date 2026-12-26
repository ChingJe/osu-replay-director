/**
 * The windows a sound track is decoded in (see the page's `sound-windows.ts`): N samples each,
 * at fixed places on the track's clock (the file's clock: sample 0 is time 0 of the file).
 */

import type { SoundIndexTrack } from './format.ts';

/** N: the samples of a window (about 10.9 seconds at 48 kHz); a power of two. */
export const SOUND_WINDOW_FRAMES = 1 << 19;

type Clocked = Pick<SoundIndexTrack, 'startUs' | 'sampleRate' | 'outputFrames' | 'primingFrames'>;

/** The track's clock at which its first kept sample plays: the samples before it are silence (or, below 0, cut). */
export function soundFirstFrame(track: Clocked): number {
  return Math.round((track.startUs * track.sampleRate) / 1e6);
}

/** Where the track's last kept sample ends on its clock. */
export function soundEndFrame(track: Clocked): number {
  return soundFirstFrame(track) + Math.max(0, track.outputFrames - track.primingFrames);
}

/** How many windows hold sound. */
export function soundWindowCount(track: Clocked): number {
  return Math.ceil(Math.max(0, soundEndFrame(track)) / SOUND_WINDOW_FRAMES);
}

/**
 * How long a file plays with its sound track `track`, ms: the length of its video when it has
 * one, else where the track's last kept sample ends on the file's clock (0 without the track).
 */
export function playedMs(
  video: { readonly durationUs: number } | null,
  track: Clocked | undefined,
): number {
  if (video !== null) return video.durationUs / 1000;
  return track === undefined ? 0 : (soundEndFrame(track) * 1000) / track.sampleRate;
}
