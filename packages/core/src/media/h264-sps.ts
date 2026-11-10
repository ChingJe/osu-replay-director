/**
 * What an H.264 sequence parameter set says (ITU-T H.264 section 7.3.2.1.1) that the container
 * does not: the bit depth and chroma format, whether the pictures may be interlaced, and the
 * colour description of the video usability information (VUI). Fields that follow what is needed
 * are not read.
 */

import { BitReader } from './bits.ts';
import type { ColourFacts } from './facts.ts';

export interface AvcSps {
  profile: number;
  /** The constraint flags byte. */
  constraints: number;
  level: number;
  /** 0 monochrome, 1 for 4:2:0, 2 for 4:2:2, 3 for 4:4:4. */
  chromaFormat: number;
  bitDepth: number;
  /** False when the pictures may be fields or macroblock-adaptive frames. */
  progressive: boolean;
  /** The VUI's colour description; null when it gives none. */
  colour: ColourFacts | null;
}

/** The profiles whose parameter sets carry the chroma format, bit depth and scaling lists. */
const HIGH_PROFILES: ReadonlySet<number> = new Set([
  100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135,
]);

/** `nal` without the emulation prevention bytes (`00 00 03` stands for `00 00`) of a NAL unit. */
export function unescapeNal(nal: Uint8Array): Uint8Array {
  const out = new Uint8Array(nal.length);
  let length = 0;
  let zeros = 0;
  for (const byte of nal) {
    if (zeros >= 2 && byte === 3) {
      zeros = 0;
      continue;
    }
    out[length++] = byte;
    zeros = byte === 0 ? zeros + 1 : 0;
  }
  return out.subarray(0, length);
}

/** Skips a scaling list of `size` entries. */
function skipScalingList(bits: BitReader, size: number): void {
  let last = 8;
  let next = 8;
  for (let i = 0; i < size; i++) {
    if (next !== 0) next = (last + bits.se() + 256) % 256;
    if (next !== 0) last = next;
  }
}

/** The VUI's colour description, or null. */
function readVui(bits: BitReader): ColourFacts | null {
  if (bits.flag() && bits.u(8) === 255) bits.skip(32); // aspect ratio
  if (bits.flag()) bits.skip(1); // overscan
  if (!bits.flag()) return null;
  bits.skip(3); // video format
  const fullRange = bits.flag();
  if (!bits.flag()) return { primaries: null, transfer: null, matrix: null, fullRange };
  return { primaries: bits.u(8), transfer: bits.u(8), matrix: bits.u(8), fullRange };
}

/** The sequence parameter set `nal` (a NAL unit, header byte first), or null when it is cut short. */
export function parseSps(nal: Uint8Array): AvcSps | null {
  try {
    const bits = new BitReader(unescapeNal(nal.subarray(1)));
    const profile = bits.u(8);
    const constraints = bits.u(8);
    const level = bits.u(8);
    bits.ue(); // seq_parameter_set_id
    let chromaFormat = 1;
    let bitDepth = 8;
    if (HIGH_PROFILES.has(profile)) {
      chromaFormat = bits.ue();
      if (chromaFormat === 3) bits.skip(1);
      bitDepth = 8 + bits.ue();
      bits.ue(); // chroma bit depth
      bits.skip(1);
      if (bits.flag()) {
        for (let i = 0; i < (chromaFormat !== 3 ? 8 : 12); i++) {
          if (bits.flag()) skipScalingList(bits, i < 6 ? 16 : 64);
        }
      }
    }
    bits.ue(); // log2_max_frame_num_minus4
    const pocType = bits.ue();
    if (pocType === 0) bits.ue();
    else if (pocType === 1) {
      bits.skip(1);
      bits.se();
      bits.se();
      const cycle = bits.ue();
      for (let i = 0; i < cycle; i++) bits.se();
    }
    bits.ue(); // max_num_ref_frames
    bits.skip(1);
    bits.ue(); // width in macroblocks
    bits.ue(); // height in map units
    const progressive = bits.flag();
    if (!progressive) bits.skip(1);
    bits.skip(1); // direct_8x8_inference
    if (bits.flag()) for (let i = 0; i < 4; i++) bits.ue(); // cropping
    const colour = bits.flag() ? readVui(bits) : null;
    return { profile, constraints, level, chromaFormat, bitDepth, progressive, colour };
  } catch {
    return null;
  }
}

/** The first sequence parameter set of an `avcC` record, parsed; null when it has none or cannot be read. */
export function spsOfAvcC(record: Uint8Array): AvcSps | null {
  if (record.length < 8 || (record[5]! & 0x1f) === 0) return null;
  const length = (record[6]! << 8) | record[7]!;
  if (8 + length > record.length || length < 4) return null;
  return parseSps(record.subarray(8, 8 + length));
}
