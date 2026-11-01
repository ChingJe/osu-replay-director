/** FLAC: the `fLaC` marker, a STREAMINFO block first, and at least one audio frame after the metadata. */

import { AudioProblem, readExactly, readUpTo, viewOf } from './audio-info.ts';
import type { AudioBytes, AudioInfo } from './audio-info.ts';

const MAX_BLOCKS = 1000;

export function readFlac(file: AudioBytes): AudioInfo {
  const first = readExactly(file, 4, 4);
  if ((first[0]! & 0x7f) !== 0 || ((first[1]! << 16) | (first[2]! << 8) | first[3]!) !== 34) {
    throw new AudioProblem('The FLAC file does not start with its stream information.');
  }
  const info = readExactly(file, 8, 34);
  const view = viewOf(info);
  // 20 bits of sample rate, 3 of channels - 1, 5 of bits - 1, then 36 of samples.
  const high = view.getUint32(10);
  const low = view.getUint32(14);
  const sampleRate = high >>> 12;
  const channels = ((high >>> 9) & 7) + 1;
  const samples = (low >>> 0) + (high & 0xf) * 2 ** 32;
  if (sampleRate < 1) throw new AudioProblem('The FLAC file has no sample rate.');
  // Past the metadata blocks, an audio frame starts with 14 bits of sync.
  // The walk starts after the stream information, which the first header already told is there.
  let at = 4 + 4 + 34;
  let last = (first[0]! & 0x80) !== 0;
  for (let blocks = 0; !last; blocks++) {
    if (blocks >= MAX_BLOCKS) throw new AudioProblem('The FLAC file has too many metadata blocks.');
    const head = readExactly(file, at, 4);
    last = (head[0]! & 0x80) !== 0;
    at += 4 + ((head[1]! << 16) | (head[2]! << 8) | head[3]!);
  }
  const frame = readUpTo(file, at, 2);
  if (frame.length < 2 || frame[0] !== 0xff || (frame[1]! & 0xfc) !== 0xf8) {
    throw new AudioProblem('The FLAC file holds no sound.');
  }
  return {
    type: 'flac',
    durationMs: samples === 0 ? null : (samples / sampleRate) * 1000,
    sampleRate,
    channels,
  };
}
