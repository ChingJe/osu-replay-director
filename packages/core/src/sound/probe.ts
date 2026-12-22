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

/** The bits a second Ogg sound has: Opus goes down to 6 kb/s, and no song of two channels comes near 1 Mb/s. */
const OGG_BIT_RATES = { least: 6_000, most: 1_000_000 };

/**
 * What the sound file `file` says of its length and channels when it is longer than a sound that is
 * read whole; null when it is not, or its length is only known by decoding it. `pause` is awaited
 * now and then, so that the thread is never held for more than a few milliseconds.
 */
export async function longSoundOf(
  file: Uint8Array,
  pause: () => Promise<void>,
): Promise<{ durationMs: number; channels: number } | null> {
  try {
    const source = audioBytes(file);
    const { type, durationMs, channels } = describeAudio(source);
    if (durationMs === null || durationMs <= AUDIO_LIMITS.durationMs) return null;
    const known = await checkedMs(type, durationMs, source, pause);
    return known === null || known <= AUDIO_LIMITS.durationMs
      ? null
      : { durationMs: known, channels };
  } catch (error) {
    if (error instanceof AudioProblem) return null;
    throw error;
  }
}

/** The length `durationMs` that the header of `file` tells, checked against what the file holds; null when that does not bear it out. */
async function checkedMs(
  type: AudioInfo['type'],
  durationMs: number,
  file: AudioBytes,
  pause: () => Promise<void>,
): Promise<number | null> {
  switch (type) {
    case 'wav':
      // Worked out from the bytes that are there.
      return durationMs;
    case 'mp3':
      return countedMp3Ms(file, pause);
    case 'ogg': {
      const bitRate = (file.length * 8) / (durationMs / 1000);
      return bitRate >= OGG_BIT_RATES.least && bitRate <= OGG_BIT_RATES.most ? durationMs : null;
    }
    case 'flac':
      // Silence takes next to no bytes: a file of any size may be as long as it says.
      return null;
  }
}
