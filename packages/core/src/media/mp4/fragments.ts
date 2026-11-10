/**
 * The samples of a fragmented MP4 or QuickTime file (ISO/IEC 14496-12, movie fragments): files
 * written as they are recorded, such as OBS's fragmented and hybrid MP4, keep only the codec's
 * settings in `moov` and the samples in `moof`/`mdat` pairs after it. A `moof` holds a
 * `traf` per track with `tfhd` (defaults and the base of the offsets), `tfdt` (the decode time
 * of its first sample) and one or more `trun` (the samples: durations, sizes, flags and
 * composition offsets, each taken from the `trun`, else from `tfhd`, else from `mvex/trex`).
 *
 * A recording that was interrupted ends in the middle of a fragment: the samples whose bytes are
 * all in the file are kept and the rest are dropped.
 */

import { damaged } from '../reader.ts';
import type { VideoReader } from '../reader.ts';
import { VideoProblem } from '../video-info.ts';
import { boxes, child } from './boxes.ts';
import type { Box } from './boxes.ts';

/** One sample of a track, in the order of the file. */
export interface FragmentSample {
  /** Where its bytes are in the file. */
  offset: number;
  size: number;
  /** Its decode time and duration, in the track's timescale. */
  decode: number;
  duration: number;
  /** Its presentation time minus its decode time. */
  composition: number;
  /** Whether it is a sync sample (a key frame). */
  key: boolean;
}

/** The defaults `trex` gives the samples of a track. */
interface TrackDefaults {
  duration: number;
  size: number;
  flags: number;
}

/** The most samples one `trun` box may claim (a box with no per-sample fields claims them for free). */
const MAX_TRUN_SAMPLES = 4_000_000;

/** The sample flag that marks a sample that is not a sync sample. */
const NOT_SYNC = 0x10000;

/** The defaults of the track `id`, from `moov/mvex/trex`. */
function trackDefaults(reader: VideoReader, moov: Box, id: number): TrackDefaults {
  const mvex = child(reader, moov, 'mvex');
  const found = { duration: 0, size: 0, flags: 0 };
  if (mvex === null) return found;
  for (const trex of boxes(reader, mvex.body, mvex.end).filter((box) => box.type === 'trex')) {
    if (trex.end - trex.body < 24 || reader.u32(trex.body + 4) !== id) continue;
    return {
      duration: reader.u32(trex.body + 12),
      size: reader.u32(trex.body + 16),
      flags: reader.u32(trex.body + 20),
    };
  }
  return found;
}

interface TrackFragmentHeader {
  id: number;
  /** The base of the offsets; null when the fragment's own start or the end of the last data applies. */
  base: number | null;
  baseIsMoof: boolean;
  duration: number | null;
  size: number | null;
  flags: number | null;
}

function readTfhd(reader: VideoReader, tfhd: Box): TrackFragmentHeader {
  if (tfhd.end - tfhd.body < 8) throw damaged('a tfhd box is too short');
  const flags = reader.u32(tfhd.body) & 0xffffff;
  const header: TrackFragmentHeader = {
    id: reader.u32(tfhd.body + 4),
    base: null,
    baseIsMoof: (flags & 0x20000) !== 0,
    duration: null,
    size: null,
    flags: null,
  };
  let at = tfhd.body + 8;
  const field = (bit: number, bytes: 4 | 8): number | null => {
    if ((flags & bit) === 0) return null;
    if (at + bytes > tfhd.end) throw damaged('a tfhd box is too short');
    const value = bytes === 8 ? reader.u64(at) : reader.u32(at);
    at += bytes;
    return value;
  };
  header.base = field(0x01, 8);
  field(0x02, 4);
  header.duration = field(0x08, 4);
  header.size = field(0x10, 4);
  header.flags = field(0x20, 4);
  return header;
}

/** The refusal for a file with more samples than the caller allows. */
class TooManyFrames extends VideoProblem {}

/**
 * Calls `visit` with every sample of the tracks `wanted` (by track number) in the fragments of
 * the file, one pass over the file for all of them. `moov` is the movie box; `top` the top-level
 * boxes. Stops at the first sample whose bytes are not all in the file, and refuses the file
 * after `limit` samples.
 */
export function walkFragments(
  reader: VideoReader,
  moov: Box,
  top: readonly Box[],
  wanted: readonly number[],
  limit: number,
  visit: (id: number, sample: FragmentSample) => void,
): void {
  const defaults = new Map<number, TrackDefaults>();
  const defaultsOf = (id: number): TrackDefaults => {
    let found = defaults.get(id);
    if (found === undefined) {
      found = trackDefaults(reader, moov, id);
      defaults.set(id, found);
    }
    return found;
  };
  let samples = 0;
  // Where the next sample of each track starts when no `tfdt` says.
  const next = new Map<number, number>();
  for (const moof of top) {
    if (moof.type !== 'moof') continue;
    reader.part();
    try {
      let previousEnd = moof.start;
      for (const traf of boxes(reader, moof.body, moof.end, moof.cut === true)) {
        if (traf.type !== 'traf') continue;
        // One look at the children of the traf.
        const inside = boxes(reader, traf.body, traf.end);
        const tfhd = inside.find((box) => box.type === 'tfhd');
        if (tfhd === undefined) throw damaged('a traf box has no tfhd');
        const header = readTfhd(reader, tfhd);
        const tfdt = inside.find((box) => box.type === 'tfdt');
        const wantsThis = wanted.includes(header.id);
        if (wantsThis && tfdt !== undefined) {
          next.set(
            header.id,
            reader.u8(tfdt.body) === 1 ? reader.u64(tfdt.body + 4) : reader.u32(tfdt.body + 4),
          );
        }
        // The first traf's offsets count from the moof, the next from the end of the data before.
        let dataAt = header.base ?? (header.baseIsMoof ? moof.start : previousEnd);
        const base = dataAt;
        for (const trun of inside.filter((box) => box.type === 'trun')) {
          const result = readTrun(
            reader,
            trun,
            header,
            defaultsOf(header.id),
            base,
            dataAt,
            wantsThis,
            (sample) => {
              if (sample.offset + sample.size > reader.length) return false;
              if (++samples > limit) {
                throw new TooManyFrames(`The video has more than ${limit} frames.`);
              }
              const decode = next.get(header.id) ?? 0;
              visit(header.id, { ...sample, decode });
              next.set(header.id, decode + sample.duration);
              return true;
            },
          );
          dataAt = result.end;
          if (!result.complete) return;
        }
        previousEnd = dataAt;
      }
    } catch (error) {
      // A fragment cut short at the end of the file is dropped; anywhere else it is damage.
      if (error instanceof VideoProblem && !(error instanceof TooManyFrames) && moof.cut) break;
      throw error;
    }
  }
}

/**
 * Reads the `trun` box `trun`. When `wanted`, calls `each` with its samples (the caller fills in
 * their decode times; `each` answers false to stop). Returns where its data ends, and whether
 * all its samples were given.
 */
function readTrun(
  reader: VideoReader,
  trun: Box,
  header: TrackFragmentHeader,
  defaults: TrackDefaults,
  base: number,
  dataAt: number,
  wanted: boolean,
  each: (sample: Omit<FragmentSample, 'decode'>) => boolean,
): { end: number; complete: boolean } {
  if (trun.end - trun.body < 8) throw damaged('a trun box is too short');
  const version = reader.u8(trun.body);
  const flags = reader.u32(trun.body) & 0xffffff;
  const count = reader.u32(trun.body + 4);
  let at = trun.body + 8;
  let offset = dataAt;
  if (flags & 0x01) {
    offset = base + reader.i32(at);
    at += 4;
  }
  const firstFlags = flags & 0x04 ? reader.u32(at) : null;
  if (flags & 0x04) at += 4;
  const fields = [0x100, 0x200, 0x400, 0x800].filter((bit) => flags & bit).length;
  if (count * fields * 4 > trun.end - at) throw damaged('a trun table does not fit its box');
  if (count > MAX_TRUN_SAMPLES) throw damaged('a trun table is too long');
  // The samples of a track nobody wants only move the offset, and without sizes of their own
  // they do it in one step.
  if (!wanted && (flags & 0x200) === 0) {
    return { end: offset + count * (header.size ?? defaults.size), complete: true };
  }
  const table = fields === 0 ? null : reader.slice(at, count * fields * 4);
  const view =
    table === null ? null : new DataView(table.buffer, table.byteOffset, table.byteLength);
  let cursor = 0;
  const read = (bit: number): number | null => {
    if ((flags & bit) === 0 || view === null) return null;
    const value = bit === 0x800 && version === 1 ? view.getInt32(cursor) : view.getUint32(cursor);
    cursor += 4;
    return value;
  };
  for (let i = 0; i < count; i++) {
    const duration = read(0x100) ?? header.duration ?? defaults.duration;
    const size = read(0x200) ?? header.size ?? defaults.size;
    const sampleFlags =
      read(0x400) ?? (i === 0 ? firstFlags : null) ?? header.flags ?? defaults.flags;
    const composition = read(0x800) ?? 0;
    if (
      wanted &&
      !each({ offset, size, duration, composition, key: (sampleFlags & NOT_SYNC) === 0 })
    ) {
      return { end: offset, complete: false };
    }
    offset += size;
  }
  return { end: offset, complete: true };
}
