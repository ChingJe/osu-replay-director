/** WAV: a RIFF file whose `fmt ` chunk (PCM or float) precedes its `data` chunk. */

import { AudioProblem, asciiAt, readExactly, viewOf } from './audio-info.ts';
import type { AudioBytes, AudioInfo } from './audio-info.ts';

/** Most chunks looked at before the `data` chunk. */
const MAX_CHUNKS = 1000;
const PCM = 1;
const FLOAT = 3;
const EXTENSIBLE = 0xfffe;

export function readWav(file: AudioBytes): AudioInfo {
  let at = 12;
  let format: { rate: number; channels: number; blockAlign: number } | null = null;
  for (let chunks = 0; chunks < MAX_CHUNKS && at + 8 <= file.length; chunks++) {
    const head = readExactly(file, at, 8);
    const id = asciiAt(head, 0, 4);
    const size = viewOf(head).getUint32(4, true);
    const body = at + 8;
    if (id === 'fmt ') {
      if (size < 16) throw new AudioProblem('The WAV file has a damaged format chunk.');
      const fmt = viewOf(readExactly(file, body, 16));
      const tag = fmt.getUint16(0, true);
      const bits = fmt.getUint16(14, true);
      if (tag !== PCM && tag !== FLOAT && tag !== EXTENSIBLE) {
        throw new AudioProblem('Only uncompressed WAV sound (PCM or float) is taken.');
      }
      if (![8, 16, 24, 32, 64].includes(bits)) {
        throw new AudioProblem(`WAV sound of ${bits} bits a sample is not taken.`);
      }
      format = {
        channels: fmt.getUint16(2, true),
        rate: fmt.getUint32(4, true),
        blockAlign: fmt.getUint16(12, true),
      };
      // A block size or byte rate that disagrees with the format would make the length wrong.
      const byteRate = fmt.getUint32(8, true);
      const frameBytes = (format.channels * bits) / 8;
      if (
        format.channels < 1 ||
        format.channels > 32 ||
        format.blockAlign !== frameBytes ||
        byteRate !== format.rate * frameBytes
      ) {
        throw new AudioProblem('The WAV file has a damaged format chunk.');
      }
      if (format.rate < 1000 || format.rate > 768_000) {
        throw new AudioProblem('The WAV file has a sample rate that is not taken.');
      }
    } else if (id === 'data') {
      if (format === null) throw new AudioProblem('The WAV file has sound before its format.');
      // A size that runs past the file (cut short, or left open by a program that streams) is the rest of it.
      const available = file.length - body;
      const bytes = size === 0xffffffff || size > available ? available : size;
      const frames = Math.floor(bytes / format.blockAlign);
      if (frames < 1) throw new AudioProblem('The WAV file holds no sound.');
      return {
        type: 'wav',
        durationMs: (frames / format.rate) * 1000,
        sampleRate: format.rate,
        channels: format.channels,
      };
    }
    at = body + size + (size % 2);
  }
  throw new AudioProblem(
    format === null ? 'The WAV file has no format chunk.' : 'The WAV file holds no sound.',
  );
}
