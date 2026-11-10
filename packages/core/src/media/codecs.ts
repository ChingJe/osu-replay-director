/**
 * The codec strings WebCodecs configures a decoder by, made from what a container stores about
 * its video (the codec registrations of WebCodecs; the records of ISO/IEC 14496-15 for H.264,
 * the AV1 codec ISO media file format binding for AV1, and the VP codec ISO media file format
 * binding and the VP9 bitstream specification for VP9).
 */

import { VideoProblem } from './video-info.ts';

const hex2 = (value: number): string => value.toString(16).padStart(2, '0');
const dec2 = (value: number): string => String(value).padStart(2, '0');

/**
 * `avc1.PPCCLL` from an `AVCDecoderConfigurationRecord` (`avcC`): its profile, constraint flags
 * and level bytes.
 */
export function avcCodecString(record: Uint8Array): string {
  if (record.length < 7 || record[0] !== 1) {
    throw new VideoProblem('The video file is damaged (its H.264 settings cannot be read).');
  }
  return `avc1.${hex2(record[1]!)}${hex2(record[2]!)}${hex2(record[3]!)}`;
}

/** `av01.P.LLT.DD` from an `AV1CodecConfigurationRecord` (`av1C`). */
export function av1CodecString(record: Uint8Array): string {
  if (record.length < 4 || record[0] !== 0x81) {
    throw new VideoProblem('The video file is damaged (its AV1 settings cannot be read).');
  }
  const profile = record[1]! >> 5;
  const level = record[1]! & 0x1f;
  const tier = record[2]! >> 7 === 1 ? 'H' : 'M';
  const high = (record[2]! >> 6) & 1;
  const twelve = (record[2]! >> 5) & 1;
  const depth = high === 0 ? 8 : twelve === 1 ? 12 : 10;
  return `av01.${profile}.${dec2(level)}${tier}.${dec2(depth)}`;
}

/** `vp09.PP.LL.DD`. */
export function vp9CodecString(profile: number, level: number, bitDepth: number): string {
  return `vp09.${dec2(profile)}.${dec2(level)}.${dec2(bitDepth)}`;
}

/** The VP9 levels by the most samples a frame of each may have (from the VP9 level table). */
const VP9_LEVELS: readonly (readonly [number, number])[] = [
  [36_864, 10],
  [73_728, 11],
  [122_880, 20],
  [245_760, 21],
  [552_960, 30],
  [983_040, 31],
  [2_228_224, 41],
  [8_912_896, 51],
  [35_651_584, 61],
];

/** The lowest VP9 level whose frames may be `width`×`height` (for a codec string; decoders do not hold to it). */
export function vp9LevelOf(width: number, height: number): number {
  const area = width * height;
  return VP9_LEVELS.find(([most]) => area <= most)?.[1] ?? 62;
}

/** What a VP9 key frame's uncompressed header says: its profile and bit depth; null when it is no key frame. */
export function vp9FrameProfile(frame: Uint8Array): { profile: number; bitDepth: number } | null {
  let bit = 0;
  const read = (count: number): number => {
    let value = 0;
    for (let i = 0; i < count; i++, bit++) {
      const byte = frame[bit >> 3];
      if (byte === undefined)
        throw new VideoProblem('The video file is damaged (a VP9 frame is cut short).');
      value = (value << 1) | ((byte >> (7 - (bit & 7))) & 1);
    }
    return value;
  };
  if (read(2) !== 2) return null;
  const low = read(1);
  const high = read(1);
  const profile = (high << 1) | low;
  if (profile === 3) read(1);
  if (read(1) === 1) return null; // show_existing_frame
  if (read(1) !== 0) return null; // not a key frame
  read(2); // show_frame, error_resilient_mode
  if (read(24) !== 0x498342) return null;
  const bitDepth = profile >= 2 ? (read(1) === 1 ? 12 : 10) : 8;
  return { profile, bitDepth };
}

/**
 * A VP9 codec string from `vpcC` (a full box: version and flags, then profile, level and bit
 * depth), or null when it is too short.
 */
export function vpcCodecString(box: Uint8Array): string | null {
  if (box.length < 7) return null;
  return vp9CodecString(box[4]!, box[5]!, box[6]! >> 4);
}

/**
 * A VP9 codec string from WebM's `CodecPrivate` (a list of ID, length, value: 1 profile, 2
 * level, 3 bit depth), with what is missing taken from `fallback`.
 */
export function vp9PrivateCodecString(
  data: Uint8Array,
  fallback: { profile: number; level: number; bitDepth: number },
): string {
  const values = { ...fallback };
  for (let at = 0; at + 2 <= data.length;) {
    const id = data[at]!;
    const length = data[at + 1]!;
    if (at + 2 + length > data.length) break;
    if (length === 1) {
      const value = data[at + 2]!;
      if (id === 1) values.profile = value;
      else if (id === 2) values.level = value;
      else if (id === 3) values.bitDepth = value;
    }
    at += 2 + length;
  }
  return vp9CodecString(values.profile, values.level, values.bitDepth);
}
