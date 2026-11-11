/**
 * Sound files the user adds to a video (a sound clip on the time line): which kinds are taken,
 * how large they may be, and what reading one tells about it. A sound file is read by the
 * structure of its file alone (see `readAudio`): enough of its container is parsed to know it is
 * what its first bytes say, that it holds sound, and how long it plays. The sound itself is
 * decoded by the page (`decodeAudioData`), which checks the length again from the decoded sound.
 * Until that decode, the lengths are what the headers claim: the page decodes the whole file
 * before it can measure the real length, so the headers of crafted files are trusted up to there.
 */

import { MEDIA_LIMITS } from '../media/limits.ts';

/** The kinds of sound file taken (Ogg holds Vorbis or Opus). */
export const AUDIO_TYPES = ['mp3', 'ogg', 'wav', 'flac'] as const;
export type AudioType = (typeof AUDIO_TYPES)[number];

/**
 * The kinds of file a sound clip may play: the sound files above, which are decoded whole, and
 * M4A (sound in an MP4), which is read a part at a time like a video's sound.
 */
export const SOUND_TYPES = [...AUDIO_TYPES, 'm4a'] as const;

/** The longest sound file taken whole: 60 minutes of sound (a longer one is converted). */
export const AUDIO_LIMITS = Object.freeze({
  durationMs: MEDIA_LIMITS.wholeSoundMs,
});

/** What reading a sound file told about it (plain data). */
export interface AudioInfo {
  type: AudioType;
  /** How long it plays, ms; null when its header does not tell (the page measures it by decoding). */
  durationMs: number | null;
  /** Samples a second of one channel. */
  sampleRate: number;
  channels: number;
}

/** A sound file that is not a file taken: the message is a sentence for the user. */
export class AudioProblem extends Error {}

/** Throws an {@link AudioProblem} unless `info` is within {@link AUDIO_LIMITS}. */
export function checkAudioLimits(info: Readonly<{ durationMs: number | null }>): void {
  if (info.durationMs === null) return;
  if (!(info.durationMs > 0)) throw new AudioProblem('The sound file holds no sound.');
  if (info.durationMs > AUDIO_LIMITS.durationMs) {
    throw new AudioProblem(`The sound is longer than ${AUDIO_LIMITS.durationMs / 60_000} minutes.`);
  }
}

/** A sound file to read: its length and its bytes, `count` from `at` (always inside it). */
export interface AudioBytes {
  readonly length: number;
  read(at: number, count: number): Uint8Array;
}

/** `file` as {@link AudioBytes}. */
export function audioBytes(file: Uint8Array | AudioBytes): AudioBytes {
  return file instanceof Uint8Array
    ? { length: file.length, read: (at, count) => file.subarray(at, at + count) }
    : file;
}

/** The `count` bytes from `at` of `file`, fewer at its end. */
export function readUpTo(file: AudioBytes, at: number, count: number): Uint8Array {
  const start = Math.min(Math.max(at, 0), file.length);
  return file.read(start, Math.min(count, file.length - start));
}

/** The `count` bytes from `at`; an {@link AudioProblem} when the file ends before. */
export function readExactly(file: AudioBytes, at: number, count: number): Uint8Array {
  if (at < 0 || at + count > file.length) {
    throw new AudioProblem('The sound file is cut short.');
  }
  return file.read(at, count);
}

export const viewOf = (bytes: Uint8Array): DataView =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

export const asciiAt = (bytes: Uint8Array, at: number, length: number): string =>
  String.fromCharCode(...bytes.subarray(at, at + length));
