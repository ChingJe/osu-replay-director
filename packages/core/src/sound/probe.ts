/**
 * What a sound file is, read from its bytes alone: its kind by its first bytes (never by its
 * name), then enough of its container by our own reader of that kind, then the limits.
 */

import { assetTypeOfBytes } from '../asset-magic.ts';
import {
  AUDIO_LIMITS,
  AudioProblem,
  audioBytes,
  checkAudioLimits,
  readUpTo,
} from './audio-info.ts';
import type { AudioBytes, AudioInfo } from './audio-info.ts';
import { readFlac } from './flac.ts';
import { countedMp3Ms, readMp3 } from './mp3.ts';
import { readOgg } from './ogg.ts';
import { readWav } from './wav.ts';

/** What the sound file `source` is, however long; throws an `AudioProblem` as `readAudio` does. */
function describeAudio(source: AudioBytes): AudioInfo {
  switch (assetTypeOfBytes(readUpTo(source, 0, 12))) {
    case 'mp3':
      return readMp3(source);
    case 'ogg':
      return readOgg(source);
    case 'wav':
      return readWav(source);
    case 'flac':
      return readFlac(source);
    default:
      throw new AudioProblem('The file is not an MP3, Ogg, WAV or FLAC sound file.');
  }
}

/**
 * Reads the sound file `file` (its bytes, or a source of them): throws an `AudioProblem` (a
 * sentence for the user) when they are not a sound file taken, are damaged, or are beyond
 * the length limit of a sound read whole. The parsers are bounded in time and memory by the file's size, whatever the
 * file claims. The lengths it reports are the headers' word: the page can only measure the real
 * length by decoding the whole file, so a crafted header is trusted up to that decode (the files
 * are chosen by the user).
 */
export function readAudio(file: Uint8Array | AudioBytes): AudioInfo {
  const info = describeAudio(audioBytes(file));
  checkAudioLimits(info);
  return info;
}

/**
 * What the sound file `file` of any length says of its length and channels, without decoding it;
 * null when it does not say, or is not a kind of file read here.
 */
export function soundLength(file: Uint8Array): { durationMs: number; channels: number } | null {
  try {
    const source = audioBytes(file);
    const { type, durationMs, channels } = describeAudio(source);
    if (durationMs === null) return null;
    // Without a length in its header an MP3's is a guess from the bit rate of its first frame.
    const guessedLong = type === 'mp3' && durationMs > AUDIO_LIMITS.durationMs;
    return { durationMs: guessedLong ? countedMp3Ms(source) : durationMs, channels };
  } catch (error) {
    if (error instanceof AudioProblem) return null;
    throw error;
  }
}
