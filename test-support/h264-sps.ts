/**
 * H.264 sequence parameter sets made in code (no video files of anyone else's), and what ffmpeg
 * reads out of one: the tests of the reordering declaration check a patched SPS against a reader
 * that is not ours.
 */
import { spawnSync } from 'node:child_process';
import { FFMPEG } from './ffmpeg.ts';

/** Writes bits, most significant first. */
class BitWriter {
  readonly bits: number[] = [];

  u(count: number, value: number): void {
    for (let bit = count - 1; bit >= 0; bit--) this.bits.push(Math.floor(value / 2 ** bit) % 2);
  }

  flag(value: boolean): void {
    this.bits.push(value ? 1 : 0);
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

  /** The bytes, after the stop bit and padding, with emulation prevention bytes put in. */
  bytes(): number[] {
    const bits = [...this.bits, 1];
    while (bits.length % 8 !== 0) bits.push(0);
    const out: number[] = [];
    let zeros = 0;
    for (let at = 0; at < bits.length; at += 8) {
      let byte = 0;
      for (let bit = 0; bit < 8; bit++) byte = byte * 2 + bits[at + bit]!;
      if (zeros >= 2 && byte <= 3) {
        out.push(3);
        zeros = 0;
      }
      out.push(byte);
      zeros = byte === 0 ? zeros + 1 : 0;
    }
    return out;
  }
}

/** The VUI of an SPS: each part present when given. */
export interface SpsVui {
  /** `aspect_ratio_idc` (255: with an explicit shape). */
  aspect?: number;
  signal?: { fullRange: boolean; colour: [number, number, number] | null };
  chromaLocation?: boolean;
  timing?: { unitsInTick: number; timeScale: number };
  /** Coded picture buffers of a HRD (NAL HRD parameters). */
  hrd?: number;
  picStruct?: boolean;
  /** The stream's own `max_num_reorder_frames` and `max_dec_frame_buffering`. */
  restriction?: { reorder: number; buffering: number };
}

export interface SpsOptions {
  profile?: number;
  level?: number;
  widthMbs?: number;
  heightMapUnits?: number;
  frameMbsOnly?: boolean;
  pocType?: 0 | 1 | 2;
  refFrames?: number;
  /** Scaling lists (high profiles): how many of the 8 are present. */
  scalingLists?: number;
  cropping?: boolean;
  vui?: SpsVui;
}

const HIGH = new Set([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135]);

/** An SPS NAL unit (header byte first). */
export function buildSps(options: SpsOptions = {}): Uint8Array {
  const {
    profile = 100,
    level = 42,
    widthMbs = 120,
    heightMapUnits = 68,
    frameMbsOnly = true,
    pocType = 0,
    refFrames = 4,
    scalingLists = 0,
    cropping = false,
    vui,
  } = options;
  const w = new BitWriter();
  w.u(8, profile);
  w.u(8, 0);
  w.u(8, level);
  w.ue(0);
  if (HIGH.has(profile)) {
    w.ue(1);
    w.ue(0);
    w.ue(0);
    w.flag(false);
    w.flag(scalingLists > 0);
    if (scalingLists > 0) {
      for (let list = 0; list < 8; list++) {
        const present = list < scalingLists;
        w.flag(present);
        if (!present) continue;
        // A list of constant steps ending at 0 (the rest repeats the last value).
        w.se(4);
        w.se(-12);
      }
    }
  }
  w.ue(2);
  w.ue(pocType);
  if (pocType === 0) {
    w.ue(4);
  } else if (pocType === 1) {
    w.flag(false);
    w.se(-1);
    w.se(0);
    w.ue(3);
    for (const offset of [2, 1, -3]) w.se(offset);
  }
  w.ue(refFrames);
  w.flag(false);
  w.ue(widthMbs - 1);
  w.ue(heightMapUnits - 1);
  w.flag(frameMbsOnly);
  if (!frameMbsOnly) w.flag(true);
  w.flag(true);
  w.flag(cropping);
  if (cropping) for (const crop of [0, 0, 0, 4]) w.ue(crop);
  w.flag(vui !== undefined);
  if (vui !== undefined) {
    w.flag(vui.aspect !== undefined);
    if (vui.aspect !== undefined) {
      w.u(8, vui.aspect);
      if (vui.aspect === 255) {
        w.u(16, 4);
        w.u(16, 3);
      }
    }
    w.flag(false);
    w.flag(vui.signal !== undefined);
    if (vui.signal !== undefined) {
      w.u(3, 5);
      w.flag(vui.signal.fullRange);
      w.flag(vui.signal.colour !== null);
      if (vui.signal.colour !== null) for (const part of vui.signal.colour) w.u(8, part);
    }
    w.flag(vui.chromaLocation === true);
    if (vui.chromaLocation === true) {
      w.ue(0);
      w.ue(1);
    }
    w.flag(vui.timing !== undefined);
    if (vui.timing !== undefined) {
      w.u(32, vui.timing.unitsInTick);
      w.u(32, vui.timing.timeScale);
      w.flag(true);
    }
    w.flag(vui.hrd !== undefined);
    if (vui.hrd !== undefined) {
      w.ue(vui.hrd - 1);
      w.u(4, 3);
      w.u(4, 5);
      for (let cpb = 0; cpb < vui.hrd; cpb++) {
        w.ue(1000 + cpb);
        w.ue(2000 + cpb);
        w.flag(cpb % 2 === 0);
      }
      w.u(5, 23);
      w.u(5, 23);
      w.u(5, 23);
      w.u(5, 24);
      w.flag(false);
    }
    w.flag(false);
    w.flag(vui.picStruct === true);
    w.flag(vui.restriction !== undefined);
    if (vui.restriction !== undefined) {
      w.flag(true);
      w.ue(2);
      w.ue(1);
      w.ue(15);
      w.ue(15);
      w.ue(vui.restriction.reorder);
      w.ue(vui.restriction.buffering);
    }
  }
  return Uint8Array.from([0x67, ...w.bytes()]);
}

/** A picture parameter set NAL unit (nothing the tests read). */
export const PPS = Uint8Array.of(0x68, 0xeb, 0x8f, 0x2c);

/** An `avcC` record (ISO/IEC 14496-15) of `sps` and `pps`, with `tail` after them. */
export function buildAvcC(
  sps: readonly Uint8Array[],
  pps: readonly Uint8Array[] = [PPS],
  tail: readonly number[] = [],
): Uint8Array {
  const out: number[] = [1, sps[0]![1]!, sps[0]![2]!, sps[0]![3]!, 0xff, 0xe0 | sps.length];
  for (const unit of sps) out.push(unit.length >> 8, unit.length & 0xff, ...unit);
  out.push(pps.length);
  for (const unit of pps) out.push(unit.length >> 8, unit.length & 0xff, ...unit);
  return Uint8Array.from([...out, ...tail]);
}

/** The values ffmpeg's header trace reads from `nals`, by syntax element's name, in order. */
export function traceHeaders(nals: readonly Uint8Array[]): Map<string, number[]> {
  const stream = Uint8Array.from(nals.flatMap((nal) => [0, 0, 0, 1, ...nal]));
  const result = spawnSync(
    FFMPEG,
    [
      '-v',
      'trace',
      '-f',
      'h264',
      '-i',
      'pipe:0',
      '-c',
      'copy',
      '-bsf:v',
      'trace_headers',
      '-f',
      'null',
      '-',
    ],
    { input: stream, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  const values = new Map<string, number[]>();
  for (const line of result.stderr.split('\n')) {
    const match = /trace_headers[^\]]*\]\s+\d+\s+(\S+)\s+[01]+ = (-?\d+)/.exec(line);
    if (match === null) continue;
    const list = values.get(match[1]!) ?? [];
    list.push(Number(match[2]));
    values.set(match[1]!, list);
  }
  return values;
}
