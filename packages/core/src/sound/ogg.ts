/**
 * Ogg: only Vorbis and Opus are taken. The first page holds the stream's identification header
 * (its kind, channels and rate); the last page's granule position tells how many samples it
 * plays. That page is the last one found searching from the end of the file, so a chained or
 * crafted stream may report another length than the one it plays; the decode check of the page
 * catches that.
 */

import { AudioProblem, asciiAt, readExactly, readUpTo, viewOf } from './audio-info.ts';
import type { AudioBytes, AudioInfo } from './audio-info.ts';

/** The largest Ogg page: 27 bytes of header, 255 segments of 255 bytes. */
const MAX_PAGE = 27 + 255 + 255 * 255;
/** Opus counts its granule position at this rate whatever the stream's input rate. */
const OPUS_RATE = 48_000;

export function readOgg(file: AudioBytes): AudioInfo {
  const first = readExactly(file, 0, 27);
  const segments = first[26] ?? 0;
  const table = readExactly(file, 27, segments);
  const packetLength = table[0] === 255 ? 0 : (table[0] ?? 0);
  // The first page of a stream is marked as such (bit 1 of its type), and holds its header alone.
  if (((first[5] ?? 0) & 0x02) === 0 || packetLength < 19) {
    throw new AudioProblem('The Ogg file does not start with a stream header.');
  }
  const packet = readExactly(file, 27 + segments, packetLength);
  const view = viewOf(packet);
  let opus: boolean;
  let channels: number;
  let sampleRate: number;
  let preSkip = 0;
  if (packet[0] === 1 && asciiAt(packet, 1, 6) === 'vorbis') {
    opus = false;
    channels = packet[11] ?? 0;
    sampleRate = view.getUint32(12, true);
  } else if (asciiAt(packet, 0, 8) === 'OpusHead') {
    opus = true;
    channels = packet[9] ?? 0;
    preSkip = view.getUint16(10, true);
    sampleRate = OPUS_RATE;
  } else {
    throw new AudioProblem('Only Vorbis and Opus sound is taken in an Ogg file.');
  }
  if (channels < 1 || sampleRate < 1) throw new AudioProblem('The Ogg file has a damaged header.');
  // The last page that starts within the file's end.
  const tailAt = Math.max(0, file.length - MAX_PAGE);
  const tail = readUpTo(file, tailAt, MAX_PAGE);
  let last = -1;
  for (let i = tail.length - 27; i >= 0; i--) {
    if (tail[i] === 0x4f && asciiAt(tail, i, 4) === 'OggS') {
      last = i;
      break;
    }
  }
  // Only the header page: nothing follows it.
  if (last < 0 || tailAt + last === 0) throw new AudioProblem('The Ogg file holds no sound.');
  const granule = viewOf(tail.subarray(last + 6, last + 14)).getBigInt64(0, true);
  if (granule <= 0n) throw new AudioProblem('The Ogg file holds no sound.');
  const samples = Number(granule) - preSkip;
  return {
    type: 'ogg',
    durationMs: (samples / (opus ? OPUS_RATE : sampleRate)) * 1000,
    sampleRate,
    channels,
  };
}
