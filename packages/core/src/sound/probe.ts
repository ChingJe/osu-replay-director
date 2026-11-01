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
import { readMp3 } from './mp3.ts';
import { readOgg } from './ogg.ts';
import { readWav } from './wav.ts';

/**
 * Reads the sound file `file` (its bytes, or a source of them): throws an `AudioProblem` (a
 * sentence for the user) when they are not a sound file taken, are damaged, or are beyond
 * `AUDIO_LIMITS`. The parsers are bounded in time and memory by the file's size, whatever the
 * file claims. The lengths it reports are the headers' word: the page can only measure the real
 * length by decoding the whole file, so a crafted header is trusted up to that decode (the files
 * are chosen by the user).
 */
export function readAudio(file: Uint8Array | AudioBytes): AudioInfo {
  const source = audioBytes(file);
  if (source.length > AUDIO_LIMITS.bytes) {
    throw new AudioProblem(`The sound file is larger than ${AUDIO_LIMITS.bytes / 1024 / 1024} MB.`);
  }
  let info: AudioInfo;
  switch (assetTypeOfBytes(readUpTo(source, 0, 12))) {
    case 'mp3':
      info = readMp3(source);
      break;
    case 'ogg':
      info = readOgg(source);
      break;
    case 'wav':
      info = readWav(source);
      break;
    case 'flac':
      info = readFlac(source);
      break;
    default:
      throw new AudioProblem('The file is not an MP3, Ogg, WAV or FLAC sound file.');
  }
  checkAudioLimits(info);
  return info;
}
