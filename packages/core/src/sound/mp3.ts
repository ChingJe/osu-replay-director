/**
 * MP3 (MPEG audio layer III): an optional ID3v2 tag, then frames. The first frame must be whole
 * inside the file and followed by another frame header where its length says. The length comes
 * from the Xing, Info or VBRI header when the first frame has one, else from the size of the
 * file at the first frame's bit rate.
 */

import { AudioProblem, asciiAt, readExactly, readUpTo, viewOf } from './audio-info.ts';
import type { AudioBytes, AudioInfo } from './audio-info.ts';

/** How far past the tag the first frame may start (tags are padded). */
const SEARCH_BYTES = 64 * 1024;
const BITRATES_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const BITRATES_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
/** Sample rates by version bits: MPEG 1 (3), MPEG 2 (2) and MPEG 2.5 (0). */
const RATES: Readonly<Record<number, readonly number[]>> = {
  3: [44100, 48000, 32000],
  2: [22050, 24000, 16000],
  0: [11025, 12000, 8000],
};

interface Frame {
  length: number;
  bitrate: number;
  sampleRate: number;
  samples: number;
  channels: number;
  /** MPEG 1 (else 2 or 2.5). */
  v1: boolean;
}

/** The frame whose header is the first four bytes of `head`; null when they are not one. */
function frameAt(head: Uint8Array): Frame | null {
  if (head.length < 4) return null;
  const [b0, b1, b2, b3] = head as unknown as [number, number, number, number];
  if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return null;
  const version = (b1 >> 3) & 3;
  const layer = (b1 >> 1) & 3;
  const bitrateIndex = b2 >> 4;
  const rateIndex = (b2 >> 2) & 3;
  if (
    version === 1 ||
    layer !== 1 ||
    bitrateIndex === 0 ||
    bitrateIndex === 15 ||
    rateIndex === 3
  ) {
    return null;
  }
  const v1 = version === 3;
  const bitrate = (v1 ? BITRATES_V1 : BITRATES_V2)[bitrateIndex]! * 1000;
  const sampleRate = RATES[version]![rateIndex]!;
  const samples = v1 ? 1152 : 576;
  const length = Math.floor(((samples / 8) * bitrate) / sampleRate) + ((b2 >> 1) & 1);
  return { length, bitrate, sampleRate, samples, channels: b3 >> 6 === 3 ? 1 : 2, v1 };
}

/** The size, bytes, of the ID3v2 tag the file starts with; 0 for none. */
function tagLength(file: AudioBytes): number {
  const head = readUpTo(file, 0, 10);
  if (head.length < 10 || asciiAt(head, 0, 3) !== 'ID3') return 0;
  const size =
    ((head[6]! & 0x7f) << 21) |
    ((head[7]! & 0x7f) << 14) |
    ((head[8]! & 0x7f) << 7) |
    (head[9]! & 0x7f);
  return 10 + size + ((head[5]! & 0x10) !== 0 ? 10 : 0);
}

/** The first frame, and where it is. */
function firstFrame(file: AudioBytes): { at: number; frame: Frame } {
  const start = tagLength(file);
  const window = readUpTo(file, start, SEARCH_BYTES + 4);
  for (let i = 0; i + 4 <= window.length; i++) {
    if (window[i] !== 0xff) continue;
    const frame = frameAt(window.subarray(i, i + 4));
    if (frame === null) continue;
    const at = start + i;
    if (at + frame.length > file.length) continue;
    const next = readUpTo(file, at + frame.length, 4);
    if (next.length > 0 && frameAt(next) === null) continue;
    return { at, frame };
  }
  throw new AudioProblem('The file holds no MP3 sound.');
}

export function readMp3(file: AudioBytes): AudioInfo {
  const { at, frame } = firstFrame(file);
  return describe(file, at, frame);
}

/** How long the frames of the file play, each one looked at: for a file whose headers only let it be guessed. */
export function countedMp3Ms(file: AudioBytes): number {
  let seconds = 0;
  for (let { at } = firstFrame(file); at + 4 <= file.length;) {
    const frame = frameAt(file.read(at, 4));
    if (frame !== null) seconds += frame.samples / frame.sampleRate;
    at += frame?.length ?? 1;
  }
  return seconds * 1000;
}

function describe(file: AudioBytes, at: number, frame: Frame): AudioInfo {
  const body = readExactly(file, at, frame.length);
  // The Xing or Info header follows the frame's side information; VBRI sits at a fixed place.
  const side = frame.v1 ? (frame.channels === 1 ? 17 : 32) : frame.channels === 1 ? 9 : 17;
  const view = viewOf(body);
  let frames: number | null = null;
  const tag = body.length >= 4 + side + 12 ? asciiAt(body, 4 + side, 4) : '';
  if ((tag === 'Xing' || tag === 'Info') && (view.getUint32(4 + side + 4) & 1) !== 0) {
    frames = view.getUint32(4 + side + 8);
  } else if (body.length >= 54 && asciiAt(body, 36, 4) === 'VBRI') {
    frames = view.getUint32(36 + 14);
  }
  const durationMs =
    frames !== null && frames > 0
      ? ((frames * frame.samples) / frame.sampleRate) * 1000
      : (((file.length - at) * 8) / frame.bitrate) * 1000;
  return { type: 'mp3', durationMs, sampleRate: frame.sampleRate, channels: frame.channels };
}
