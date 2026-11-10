/**
 * Codec configuration records and colour boxes made in code for the tests: an H.264 sequence
 * parameter set written bit by bit (the Exp-Golomb codes of ITU-T H.264 section 9.1) inside an
 * `avcC` record, and the fixed-layout records of HEVC, VP9 and AV1, so that the readers are
 * given files whose headers say what the test wants them to.
 */

import { box } from './videos.ts';

function bytes(...values: number[]): Uint8Array {
  return Uint8Array.from(values);
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

class BitWriter {
  readonly #bits: number[] = [];
  u(count: number, value: number): void {
    for (let i = count - 1; i >= 0; i--) this.#bits.push(Math.floor(value / 2 ** i) % 2);
  }
  ue(value: number): void {
    const code = value + 1;
    const length = Math.floor(Math.log2(code));
    this.u(length, 0);
    this.u(length + 1, code);
  }
  se(value: number): void {
    this.ue(value > 0 ? 2 * value - 1 : -2 * value);
  }
  /** The bits as bytes, ended with the stop bit and padded. */
  finish(): Uint8Array {
    const bits = [...this.#bits, 1];
    while (bits.length % 8 !== 0) bits.push(0);
    return Uint8Array.from({ length: bits.length / 8 }, (_, i) =>
      bits.slice(i * 8, i * 8 + 8).reduce((byte, bit) => byte * 2 + bit, 0),
    );
  }
}

export interface SpsOptions {
  profile?: number;
  level?: number;
  /** 0 to 3: monochrome, 4:2:0, 4:2:2, 4:4:4 (only written for the high profiles). */
  chromaFormat?: number;
  bitDepth?: number;
  /** False writes `frame_mbs_only_flag = 0`. */
  progressive?: boolean;
  /** Writes a scaling matrix of lists that are all default. */
  scaling?: boolean;
  /** The VUI's colour description: primaries, transfer, matrix and the full range flag. */
  colour?: { primaries: number; transfer: number; matrix: number; fullRange?: boolean };
}

/** Puts the emulation prevention bytes in a NAL unit's payload. */
function escapeNal(payload: Uint8Array): Uint8Array {
  const out: number[] = [];
  let zeros = 0;
  for (const byte of payload) {
    if (zeros >= 2 && byte <= 3) {
      out.push(3);
      zeros = 0;
    }
    out.push(byte);
    zeros = byte === 0 ? zeros + 1 : 0;
  }
  return Uint8Array.from(out);
}

/** An H.264 sequence parameter set NAL unit (header byte first). */
export function spsNal(options: SpsOptions = {}): Uint8Array {
  const profile = options.profile ?? 100;
  const bits = new BitWriter();
  bits.u(8, profile);
  bits.u(8, 0);
  bits.u(8, options.level ?? 31);
  bits.ue(0);
  if ([100, 110, 122, 244, 44, 83, 86, 118, 128].includes(profile)) {
    const chroma = options.chromaFormat ?? 1;
    bits.ue(chroma);
    if (chroma === 3) bits.u(1, 0);
    bits.ue((options.bitDepth ?? 8) - 8);
    bits.ue((options.bitDepth ?? 8) - 8);
    bits.u(1, 0);
    bits.u(1, options.scaling ? 1 : 0);
    if (options.scaling) {
      for (let i = 0; i < (chroma !== 3 ? 8 : 12); i++) {
        // A list with a first delta that makes the next scale 0 ends it: "use the default".
        bits.u(1, 1);
        bits.se(-8);
      }
    }
  }
  bits.ue(0); // log2_max_frame_num_minus4
  bits.ue(2); // pic_order_cnt_type
  bits.ue(1); // max_num_ref_frames
  bits.u(1, 0);
  bits.ue(3); // width
  bits.ue(2); // height
  const progressive = options.progressive ?? true;
  bits.u(1, progressive ? 1 : 0);
  if (!progressive) bits.u(1, 0);
  bits.u(1, 1); // direct_8x8_inference
  bits.u(1, 0); // cropping
  const colour = options.colour;
  bits.u(1, colour ? 1 : 0);
  if (colour) {
    bits.u(1, 1); // aspect_ratio_info_present: Extended_SAR
    bits.u(8, 255);
    bits.u(16, 4);
    bits.u(16, 3);
    bits.u(1, 1); // overscan_info_present
    bits.u(1, 0);
    bits.u(1, 1); // video_signal_type_present
    bits.u(3, 5);
    bits.u(1, colour.fullRange ? 1 : 0);
    bits.u(1, 1);
    bits.u(8, colour.primaries);
    bits.u(8, colour.transfer);
    bits.u(8, colour.matrix);
  }
  return concat([bytes(0x67), escapeNal(bits.finish())]);
}

/** The `avcC` record of a stream with the sequence parameter set `sps` (and no picture parameter set). */
export function avcRecord(options: SpsOptions = {}): Uint8Array {
  const sps = spsNal(options);
  return concat([
    bytes(
      1,
      options.profile ?? 100,
      0,
      options.level ?? 31,
      0xff,
      0xe1,
      sps.length >> 8,
      sps.length & 0xff,
    ),
    sps,
    bytes(0),
  ]);
}

/** An `hvcC` record. */
export function hevcRecord(
  options: { profile?: number; level?: number; chromaFormat?: number; bitDepth?: number } = {},
): Uint8Array {
  const record = new Uint8Array(23);
  record[0] = 1;
  record[1] = options.profile ?? 2;
  record[12] = options.level ?? 120;
  record[16] = 0xfc | (options.chromaFormat ?? 1);
  record[17] = 0xf8 | ((options.bitDepth ?? 10) - 8);
  record[18] = 0xf8 | ((options.bitDepth ?? 10) - 8);
  return record;
}

/** The contents of a `vpcC` box (a full box). */
export function vp9Record(
  options: {
    profile?: number;
    level?: number;
    bitDepth?: number;
    chroma?: number;
    fullRange?: boolean;
    colour?: [number, number, number];
  } = {},
): Uint8Array {
  const [primaries, transfer, matrix] = options.colour ?? [1, 1, 1];
  return bytes(
    1,
    0,
    0,
    0,
    options.profile ?? 0,
    options.level ?? 31,
    ((options.bitDepth ?? 8) << 4) | ((options.chroma ?? 1) << 1) | (options.fullRange ? 1 : 0),
    primaries,
    transfer,
    matrix,
    0,
    0,
  );
}

/** An `av1C` record. */
export function av1Record(
  options: {
    profile?: number;
    level?: number;
    bitDepth?: number;
    mono?: boolean;
    subX?: boolean;
    subY?: boolean;
  } = {},
): Uint8Array {
  const depth = options.bitDepth ?? 8;
  const flags =
    (depth > 8 ? 0x40 : 0) |
    (depth === 12 ? 0x20 : 0) |
    (options.mono ? 0x10 : 0) |
    ((options.subX ?? true) ? 0x08 : 0) |
    ((options.subY ?? true) ? 0x04 : 0);
  return bytes(0x81, ((options.profile ?? 0) << 5) | (options.level ?? 8), flags, 0);
}

/** The matrix of a track turned by `orientation`: `[a, b, c, d]`. */
export const MATRICES: readonly (readonly [number, number, number, number])[] = [
  [1, 0, 0, 1],
  [-1, 0, 0, 1],
  [-1, 0, 0, -1],
  [1, 0, 0, -1],
  [0, 1, 1, 0],
  [0, 1, -1, 0],
  [0, -1, -1, 0],
  [0, -1, 1, 0],
];

const ascii = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0));

/** A `colr` box: `nclx` (with the full range flag) or `nclc`. */
export function colrBox(
  type: 'nclx' | 'nclc',
  primaries: number,
  transfer: number,
  matrix: number,
  fullRange = false,
): Uint8Array {
  return box(
    'colr',
    ascii(type),
    bytes(
      primaries >> 8,
      primaries & 0xff,
      transfer >> 8,
      transfer & 0xff,
      matrix >> 8,
      matrix & 0xff,
    ),
    ...(type === 'nclx' ? [bytes(fullRange ? 0x80 : 0)] : []),
  );
}

/** A `fiel` box (QuickTime): 1 field is progressive, 2 is interlaced. */
export function fielBox(fields: number, detail: number): Uint8Array {
  return box('fiel', bytes(fields, detail));
}

/** A Dolby Vision configuration box (`dvcC` or `dvvC`): profile 8, level 6, with a base layer. */
export function dolbyBox(type: 'dvcC' | 'dvvC' = 'dvcC'): Uint8Array {
  return box(type, bytes(1, 0, 8 << 1, (6 << 3) | 1), new Uint8Array(20));
}

/** A codec settings box: `type` with `contents`. */
export function settingsBox(type: string, contents: Uint8Array): Uint8Array {
  return box(type, contents);
}
