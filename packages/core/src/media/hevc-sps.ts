/**
 * The colour description in the video usability information (VUI) of an HEVC sequence parameter
 * set (ITU-T H.265 section 7.3.2.2.1), found through the arrays of an `hvcC` record (ISO/IEC
 * 14496-15). Phones and cameras that write HDR to MP4 without a `colr` box put it only here. The
 * fields before the VUI are read to be skipped: the profile, tier and level, the picture sizes
 * and coding parameters, the scaling lists and the short-term reference picture sets.
 */

import { BitReader } from './bits.ts';
import type { ColourFacts } from './facts.ts';
import { unescapeNal } from './h264-sps.ts';

/** The NAL unit type of a sequence parameter set. */
const SPS_NAL = 33;

/** Skips `profile_tier_level` for a stream of `maxSubLayersMinus1 + 1` sub-layers. */
function skipProfileTierLevel(bits: BitReader, maxSubLayersMinus1: number): void {
  bits.skip(88 + 8); // the general profile (88 bits) and level
  const profilePresent: boolean[] = [];
  const levelPresent: boolean[] = [];
  for (let i = 0; i < maxSubLayersMinus1; i++) {
    profilePresent.push(bits.flag());
    levelPresent.push(bits.flag());
  }
  if (maxSubLayersMinus1 > 0) bits.skip(2 * (8 - maxSubLayersMinus1));
  for (let i = 0; i < maxSubLayersMinus1; i++) {
    if (profilePresent[i]) bits.skip(88);
    if (levelPresent[i]) bits.skip(8);
  }
}

/** Skips `scaling_list_data`. */
function skipScalingLists(bits: BitReader): void {
  for (let size = 0; size < 4; size++) {
    for (let matrix = 0; matrix < 6; matrix += size === 3 ? 3 : 1) {
      if (!bits.flag()) {
        bits.ue();
        continue;
      }
      if (size > 1) bits.se();
      for (let i = 0; i < Math.min(64, 1 << (4 + (size << 1))); i++) bits.se();
    }
  }
}

/** Skips the short-term reference picture set `index` (`counts` has the number of delta POCs of each earlier one). */
function skipRefPicSet(bits: BitReader, index: number, counts: number[]): void {
  if (index !== 0 && bits.flag()) {
    // Predicted from the set before it.
    bits.skip(1);
    bits.ue();
    let kept = 0;
    for (let j = 0; j <= (counts[index - 1] ?? 0); j++) {
      const used = bits.flag();
      if (used || bits.flag()) kept++;
    }
    counts.push(kept);
    return;
  }
  const negative = bits.ue();
  const positive = bits.ue();
  for (let i = 0; i < negative + positive; i++) {
    bits.ue();
    bits.skip(1);
  }
  counts.push(negative + positive);
}

/** The colour description of the sequence parameter set `nal` (with its two header bytes); null when it has none or is cut short. */
export function colourOfHevcSps(nal: Uint8Array): ColourFacts | null {
  try {
    const bits = new BitReader(unescapeNal(nal.subarray(2)));
    bits.skip(4);
    const maxSubLayersMinus1 = bits.u(3);
    bits.skip(1);
    skipProfileTierLevel(bits, maxSubLayersMinus1);
    bits.ue();
    if (bits.ue() === 3) bits.skip(1);
    bits.ue();
    bits.ue();
    if (bits.flag()) for (let i = 0; i < 4; i++) bits.ue();
    bits.ue();
    bits.ue();
    const pocBits = bits.ue() + 4;
    const ordered = bits.flag();
    for (let i = ordered ? 0 : maxSubLayersMinus1; i <= maxSubLayersMinus1; i++) {
      bits.ue();
      bits.ue();
      bits.ue();
    }
    for (let i = 0; i < 6; i++) bits.ue();
    if (bits.flag() && bits.flag()) skipScalingLists(bits);
    bits.skip(2); // amp, sample adaptive offset
    if (bits.flag()) {
      bits.skip(8);
      bits.ue();
      bits.ue();
      bits.skip(1);
    }
    const sets = bits.ue();
    const counts: number[] = [];
    for (let i = 0; i < sets; i++) skipRefPicSet(bits, i, counts);
    if (bits.flag()) {
      const longTerm = bits.ue();
      for (let i = 0; i < longTerm; i++) bits.skip(pocBits + 1);
    }
    bits.skip(2); // temporal motion vector prediction, strong intra smoothing
    if (!bits.flag()) return null; // no VUI
    if (bits.flag() && bits.u(8) === 255) bits.skip(32); // aspect ratio
    if (bits.flag()) bits.skip(1); // overscan
    if (!bits.flag()) return null; // no video signal type
    bits.skip(3);
    const fullRange = bits.flag();
    if (!bits.flag()) return { primaries: null, transfer: null, matrix: null, fullRange };
    return { primaries: bits.u(8), transfer: bits.u(8), matrix: bits.u(8), fullRange };
  } catch {
    return null;
  }
}

/** The colour description in the first sequence parameter set of an `hvcC` record; null when it has none. */
export function colourOfHvcC(record: Uint8Array): ColourFacts | null {
  if (record.length < 23) return null;
  let at = 23;
  for (let array = 0; array < record[22]!; array++) {
    if (at + 3 > record.length) return null;
    const type = record[at]! & 0x3f;
    const count = (record[at + 1]! << 8) | record[at + 2]!;
    at += 3;
    for (let i = 0; i < count; i++) {
      if (at + 2 > record.length) return null;
      const length = (record[at]! << 8) | record[at + 1]!;
      at += 2;
      if (type === SPS_NAL && length >= 3 && at + length <= record.length) {
        return colourOfHevcSps(record.subarray(at, at + length));
      }
      at += length;
    }
  }
  return null;
}
