/**
 * The page's own look at a sound file of the library, for the studio: whether this computer can
 * decode it (`decodeAudioData`, asked when the file is chosen, since the main process can only
 * read its container), and how long it plays by the decoded sound. The decoder's verdict is the
 * one that counts: a file whose container reads well but whose sound does not decode is refused.
 */

import { AUDIO_LIMITS, AUDIO_TYPES } from '@ord/core';
import type { AssetType } from '@ord/core';
import { assetBytes } from '../render/media/asset-bytes.ts';
import { rememberLength } from './asset-catalogue.ts';

/** Whether files of the kind `type` are sound files. */
export const isAudioType = (type: AssetType | null): boolean =>
  type !== null && (AUDIO_TYPES as readonly string[]).includes(type);

/** The rate the check decodes at: low, since only the length is asked (an hour of sound is small). */
const CHECK_RATE = 8000;

/** A decoded sound: planar samples at `sampleRate`. */
export interface DecodedSound {
  sampleRate: number;
  channels: Float32Array[];
  durationMs: number;
}

/**
 * Decodes the sound file `bytes` at `sampleRate` (the decoder resamples); throws when it cannot.
 * The decoder takes the buffer it is given, so it is given a copy and the shared bytes stay.
 */
export async function decodeSound(bytes: Uint8Array, sampleRate: number): Promise<DecodedSound> {
  const context = new OfflineAudioContext(2, 1, sampleRate);
  const buffer = await context.decodeAudioData(bytes.slice().buffer);
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
  return { sampleRate: buffer.sampleRate, channels, durationMs: buffer.duration * 1000 };
}

/** Why the sound file `sha256` of the library cannot be used; null when it can. */
export async function audioProblem(sha256: string): Promise<string | null> {
  let bytes: Uint8Array | null;
  try {
    bytes = await assetBytes(sha256);
  } catch {
    return 'The sound file could not be read.';
  }
  if (bytes === null) return 'The sound file is not in the library.';
  let sound: DecodedSound;
  try {
    sound = await decodeSound(bytes, CHECK_RATE);
  } catch {
    return 'This computer cannot decode the sound file.';
  }
  if (!(sound.durationMs > 0)) return 'The sound file holds no sound.';
  if (sound.durationMs > AUDIO_LIMITS.durationMs) {
    return `The sound is longer than ${AUDIO_LIMITS.durationMs / 60_000} minutes.`;
  }
  rememberLength(sha256, sound.durationMs);
  return null;
}
