/**
 * Telling an H.264 decoder how many frames it must hold back to put B-frames in order.
 *
 * A stream says it in its sequence parameter set (SPS), in the VUI's `max_num_reorder_frames`
 * (ITU-T H.264 §E.1.1). Many recorders (hardware encoders in particular) leave that out. A
 * decoder that is not told then starts by assuming that no frame is held back, and learns
 * otherwise only when a B-frame arrives that comes before a frame it has already shown: that
 * frame is dropped. The software decoder of Chromium (FFmpeg's) does exactly this, once for
 * every decoder it starts, so the first B-frame after a key frame never came out: a frame of the
 * video could not be decoded at all, and which frame depended on where decoding started.
 *
 * This module reads the depth from the track (the most frames that come before a frame in
 * decode order and after it in presentation order) and writes it into the SPS of the stream's
 * configuration record and of the SPS units within key frames, as the decoder is given them. The
 * file itself is never changed.
 */

import { avcLengthSize } from './h264.ts';
import type { VideoTrack } from './video-info.ts';

/** NAL unit type of a sequence parameter set. */
const SPS_NAL = 7;
/** The most frames a stream can hold back (the decoded picture buffer's largest size). */
const MAX_REORDER = 16;

/** What an H.264 decoder is given for a track once its reordering is declared. */
export interface DeclaredReorder {
  /** The track's `avcC` record, with the reordering declared in its SPS units. */
  description: Uint8Array;
  /** The reordering of a sample's frames, declared in the SPS units it holds (that sample itself when it holds none). */
  sample(data: Uint8Array): Uint8Array;
}

const declared = new WeakMap<VideoTrack, DeclaredReorder | null>();

/**
 * The most frames that come before a frame in decode order and after it in presentation order,
 * of any frame of `track` (what `max_num_reorder_frames` means), at most 16.
 */
export function reorderDepth(track: Readonly<VideoTrack>): number {
  return reorderDepthOf(track.order);
}

/** {@link reorderDepth} from the samples in presentation order (`VideoTrack.order`). */
export function reorderDepthOf(order: Uint32Array): number {
  const count = order.length;
  const presentation = new Uint32Array(count);
  order.forEach((sample, index) => {
    presentation[sample] = index;
  });
  let depth = 0;
  for (let sample = 1; sample < count && depth < MAX_REORDER; sample++) {
    let later = 0;
    for (let before = Math.max(0, sample - MAX_REORDER); before < sample; before++) {
      if (presentation[before]! > presentation[sample]!) later++;
    }
    if (later > depth) depth = later;
  }
  return Math.min(depth, MAX_REORDER);
}

/**
 * `track`'s configuration with its reordering declared, or null when there is nothing to declare:
 * not H.264, no B-frames, an SPS that already says (it is trusted), or one that cannot be read.
 * The same answer for the same track.
 * @internal Read only by the tests: the reference the media index is compared with.
 */
export function declareReorder(track: Readonly<VideoTrack>): DeclaredReorder | null {
  const known = declared.get(track);
  if (known !== undefined) return known;
  const made = make(track);
  declared.set(track, made);
  return made;
}

function make(track: Readonly<VideoTrack>): DeclaredReorder | null {
  if (track.info.codec !== 'h264' || track.description === null) return null;
  return declareReorderFor(track.description, reorderDepth(track));
}

/**
 * The reordering of an H.264 stream declared as {@link declareReorder} does, from its `avcC`
 * record and the depth `reorderDepth` found (a media index keeps both); null when there is
 * nothing to declare.
 */
export function declareReorderFor(description: Uint8Array, depth: number): DeclaredReorder | null {
  if (depth === 0) return null;
  const record = patchConfiguration(description, depth);
  if (record === null) return null;
  const lengthSize = avcLengthSize(description);
  return {
    description: record,
    sample: (data) => patchSample(data, lengthSize, depth),
  };
}

/** The `avcC` record `record` with every SPS patched; null unless all of them were (ISO/IEC 14496-15 §5.3.3). */
function patchConfiguration(record: Uint8Array, depth: number): Uint8Array | null {
  if (record.length < 7) return null;
  const parts: Uint8Array[] = [record.subarray(0, 6)];
  const units = record[5]! & 0x1f;
  let at = 6;
  if (units === 0) return null;
  for (let unit = 0; unit < units; unit++) {
    if (at + 2 > record.length) return null;
    const length = (record[at]! << 8) | record[at + 1]!;
    if (at + 2 + length > record.length) return null;
    const nal = record.subarray(at + 2, at + 2 + length);
    // All or nothing: a record with some SPS units patched and some not would say two things.
    const patched = (nal[0]! & 0x1f) === SPS_NAL ? patchSps(nal, depth) : null;
    if (patched === null || patched.length > 0xffff) return null;
    parts.push(Uint8Array.of(patched.length >> 8, patched.length & 0xff), patched);
    at += 2 + length;
  }
  parts.push(record.subarray(at));
  return concat(parts);
}

/** The sample `data` (NAL units, each after its length) with every SPS patched; `data` when none was (or one cannot be). */
function patchSample(data: Uint8Array, lengthSize: number, depth: number): Uint8Array {
  const parts: Uint8Array[] = [];
  let changed = false;
  let at = 0;
  while (at + lengthSize < data.length) {
    let length = 0;
    for (let i = 0; i < lengthSize; i++) length = length * 256 + data[at + i]!;
    const end = at + lengthSize + length;
    if (length === 0 || end > data.length) return data;
    const nal = data.subarray(at + lengthSize, end);
    const patched = (nal[0]! & 0x1f) === SPS_NAL ? patchSps(nal, depth) : null;
    if (patched === null) {
      parts.push(data.subarray(at, end));
    } else {
      // A patched SPS that no longer fits the length field: the sample stays as it is.
      if (patched.length >= 2 ** (8 * lengthSize)) return data;
      changed = true;
      const size = new Uint8Array(lengthSize);
      for (let i = 0, rest = patched.length; i < lengthSize; i++, rest = Math.floor(rest / 256)) {
        size[lengthSize - 1 - i] = rest & 0xff;
      }
      parts.push(size, patched);
    }
    at = end;
  }
  return changed ? concat(parts) : data;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** The bits of an SPS's payload (emulation prevention bytes removed), as 0s and 1s. */
function unescapeBits(payload: Uint8Array): Uint8Array {
  const bits: number[] = [];
  let zeros = 0;
  for (const byte of payload) {
    if (zeros >= 2 && byte === 3) {
      zeros = 0;
      continue;
    }
    zeros = byte === 0 ? zeros + 1 : 0;
    for (let bit = 7; bit >= 0; bit--) bits.push((byte >> bit) & 1);
  }
  return Uint8Array.from(bits);
}

/** The bytes of `bits` (the last byte padded with zeros), with emulation prevention bytes put in. */
function escapeBits(bits: readonly number[]): number[] {
  const out: number[] = [];
  let zeros = 0;
  for (let at = 0; at < bits.length; at += 8) {
    let byte = 0;
    for (let bit = 0; bit < 8; bit++) byte = (byte << 1) | (bits[at + bit] ?? 0);
    if (zeros >= 2 && byte <= 3) {
      out.push(3);
      zeros = 0;
    }
    out.push(byte);
    zeros = byte === 0 ? zeros + 1 : 0;
  }
  return out;
}

/** Reads the fields of an SPS from its bits. */
class BitReader {
  at = 0;
  private readonly bits: Uint8Array;

  constructor(bits: Uint8Array) {
    this.bits = bits;
  }

  bit(): number {
    if (this.at >= this.bits.length) throw new RangeError('The parameter set ends too soon.');
    return this.bits[this.at++]!;
  }

  u(count: number): number {
    let value = 0;
    for (let i = 0; i < count; i++) value = value * 2 + this.bit();
    return value;
  }

  /** An unsigned Exp-Golomb code. */
  ue(): number {
    let zeros = 0;
    while (this.bit() === 0) {
      if (++zeros > 31) throw new RangeError('The parameter set has a number too long.');
    }
    return 2 ** zeros - 1 + this.u(zeros);
  }

  /** A signed Exp-Golomb code. */
  se(): number {
    const code = this.ue();
    return code % 2 === 1 ? (code + 1) / 2 : -(code / 2);
  }
}

/** The profiles whose SPS has the chroma format, bit depths and scaling matrices (H.264 §7.3.2.1.1). */
const HIGH_PROFILES = new Set([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135]);

/** The most macroblocks of the decoded picture buffer of a level (`level_idc`), H.264 Table A-1. */
const MAX_DPB_MBS = new Map<number, number>([
  [10, 396],
  [11, 900],
  [12, 2376],
  [13, 2376],
  [20, 2376],
  [21, 4752],
  [22, 8100],
  [30, 8100],
  [31, 18000],
  [32, 20480],
  [40, 32768],
  [41, 32768],
  [42, 34816],
  [50, 110400],
  [51, 184320],
  [52, 184320],
  [60, 696320],
  [61, 696320],
  [62, 696320],
]);

/** Skips a scaling list of `size` entries. */
function skipScalingList(reader: BitReader, size: number): void {
  let last = 8;
  let next = 8;
  for (let i = 0; i < size && next !== 0; i++) {
    next = (last + reader.se() + 256) % 256;
    if (next !== 0) last = next;
  }
}

/** Skips the HRD parameters of a VUI (H.264 §E.1.2). */
function skipHrd(reader: BitReader): void {
  const cpbCount = reader.ue() + 1;
  reader.u(8);
  for (let i = 0; i < cpbCount; i++) {
    reader.ue();
    reader.ue();
    reader.bit();
  }
  reader.u(20);
}

interface SpsFacts {
  /** Where the bits that say a VUI follows are. */
  vuiFlagAt: number;
  hasVui: boolean;
  /** Where the VUI's `bitstream_restriction_flag` is (only with a VUI). */
  restrictionFlagAt: number;
  restricted: boolean;
  /** Where the bits that are read end (what follows should be the trailing bits). */
  end: number;
  /** The frames its decoded picture buffer may hold. */
  dpbFrames: number;
  refFrames: number;
}

/** Reads an SPS's bits up to the end of its VUI's flags (H.264 §7.3.2.1.1, §E.1.1). */
function readSps(bits: Uint8Array): SpsFacts {
  const reader = new BitReader(bits);
  const profile = reader.u(8);
  reader.u(8);
  const level = reader.u(8);
  reader.ue();
  if (HIGH_PROFILES.has(profile)) {
    const chroma = reader.ue();
    if (chroma === 3) reader.bit();
    reader.ue();
    reader.ue();
    reader.bit();
    if (reader.bit() === 1) {
      for (let list = 0; list < (chroma !== 3 ? 8 : 12); list++) {
        if (reader.bit() === 1) skipScalingList(reader, list < 6 ? 16 : 64);
      }
    }
  }
  reader.ue();
  const pocType = reader.ue();
  if (pocType === 0) {
    reader.ue();
  } else if (pocType === 1) {
    reader.bit();
    reader.se();
    reader.se();
    const cycle = reader.ue();
    for (let i = 0; i < cycle; i++) reader.se();
  }
  const refFrames = reader.ue();
  reader.bit();
  const widthMbs = reader.ue() + 1;
  const heightUnits = reader.ue() + 1;
  const frameMbsOnly = reader.bit();
  if (frameMbsOnly === 0) reader.bit();
  reader.bit();
  if (reader.bit() === 1) {
    for (let i = 0; i < 4; i++) reader.ue();
  }
  const dpbMbs = MAX_DPB_MBS.get(level);
  const frameMbs = widthMbs * heightUnits * (frameMbsOnly === 1 ? 1 : 2);
  const dpbFrames =
    dpbMbs === undefined ? MAX_REORDER : Math.min(MAX_REORDER, Math.floor(dpbMbs / frameMbs));
  const vuiFlagAt = reader.at;
  const hasVui = reader.bit() === 1;
  const facts = {
    vuiFlagAt,
    hasVui,
    restrictionFlagAt: vuiFlagAt,
    restricted: false,
    end: reader.at,
    dpbFrames,
    refFrames,
  };
  if (!hasVui) return facts;
  if (reader.bit() === 1 && reader.u(8) === 255) reader.u(32);
  if (reader.bit() === 1) reader.bit();
  if (reader.bit() === 1) {
    reader.u(4);
    if (reader.bit() === 1) reader.u(24);
  }
  if (reader.bit() === 1) {
    reader.ue();
    reader.ue();
  }
  if (reader.bit() === 1) {
    reader.u(32);
    reader.u(32);
    reader.bit();
  }
  const nalHrd = reader.bit() === 1;
  if (nalHrd) skipHrd(reader);
  const vclHrd = reader.bit() === 1;
  if (vclHrd) skipHrd(reader);
  if (nalHrd || vclHrd) reader.bit();
  reader.bit();
  facts.restrictionFlagAt = reader.at;
  facts.restricted = reader.bit() === 1;
  facts.end = reader.at;
  return facts;
}

/** Whether `bits` from `at` on are an rbsp_trailing_bits: a one, then zeros. */
function onlyTrailingBits(bits: Uint8Array, at: number): boolean {
  if (bits[at] !== 1) return false;
  for (let i = at + 1; i < bits.length; i++) if (bits[i] !== 0) return false;
  return true;
}

/** Appends the Exp-Golomb code of `value` to `bits`. */
function writeUe(bits: number[], value: number): void {
  const code = value + 1;
  const length = Math.floor(Math.log2(code));
  for (let i = 0; i < length; i++) bits.push(0);
  for (let bit = length; bit >= 0; bit--) bits.push(Math.floor(code / 2 ** bit) % 2);
}

/**
 * The SPS `nal` (its NAL unit, header byte first) with a VUI that says `depth` frames are held
 * back; null when it says so already (a stream's own word is kept) or cannot be read.
 */
function patchSps(nal: Uint8Array, depth: number): Uint8Array | null {
  if (nal.length < 5) return null;
  const bits = unescapeBits(nal.subarray(1));
  let facts: SpsFacts;
  try {
    facts = readSps(bits);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
  if (facts.restricted) return null;
  // Only the trailing bits (a one, then zeros) may follow what was read: anything else means the
  // SPS was not read as it is written, and it is better left alone than rewritten.
  if (!onlyTrailingBits(bits, facts.end)) return null;
  const out = Array.from(
    bits.subarray(0, facts.hasVui ? facts.restrictionFlagAt : facts.vuiFlagAt),
  );
  // Without a VUI: one that says nothing but the restriction (every flag before it is 0).
  if (!facts.hasVui) out.push(1, 0, 0, 0, 0, 0, 0, 0, 0);
  // bitstream_restriction_flag, then what the VUI says when the stream is not restricted in
  // anything but the reordering (H.264 §E.2.1: the values it is taken to have without it).
  out.push(1, 1);
  writeUe(out, 2);
  writeUe(out, 1);
  writeUe(out, 15);
  writeUe(out, 15);
  writeUe(out, depth);
  writeUe(out, Math.max(facts.dpbFrames, facts.refFrames, depth, 1));
  // rbsp_trailing_bits
  out.push(1);
  return Uint8Array.from([nal[0]!, ...escapeBits(out)]);
}
