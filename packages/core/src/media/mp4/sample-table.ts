/**
 * The sample table of an MP4 track (`minf/stbl`): `stsz`/`stz2` sizes, `stco`/`co64` chunk
 * offsets with `stsc` samples per chunk, `stts` decode times, `ctts` presentation offsets and
 * `stss` key frames, from which every sample's place, time and kind are worked out.
 */

import { damaged } from '../reader.ts';
import type { VideoReader } from '../reader.ts';
import { VIDEO_LIMITS, VideoProblem } from '../video-info.ts';
import { child, entries, head, required, u64 } from './boxes.ts';
import type { Box } from './boxes.ts';

/** The number of samples of `stbl` (from `stsz` or `stz2`), checked against the limit. */
export function sampleSizes(reader: VideoReader, stbl: Box): Uint32Array {
  const tooMany = () => new VideoProblem(`The video has more than ${VIDEO_LIMITS.frames} frames.`);
  const stsz = child(reader, stbl, 'stsz');
  if (stsz !== null) {
    const fields = head(reader, stsz, 12);
    const fixed = fields.getUint32(4);
    const count = fields.getUint32(8);
    if (count > VIDEO_LIMITS.frames) throw tooMany();
    const sizes = new Uint32Array(count);
    if (fixed !== 0) return sizes.fill(fixed);
    const table = entries(reader, stsz, stsz.body + 12, count, 4);
    for (let i = 0; i < count; i++) sizes[i] = table.getUint32(i * 4);
    return sizes;
  }
  const stz2 = child(reader, stbl, 'stz2');
  if (stz2 === null) throw damaged('it has no sample sizes');
  const fields = head(reader, stz2, 12);
  const field = fields.getUint8(7);
  const count = fields.getUint32(8);
  if (count > VIDEO_LIMITS.frames) throw tooMany();
  if (field !== 4 && field !== 8 && field !== 16) throw damaged('its sample sizes cannot be read');
  const table = entries(reader, stz2, stz2.body + 12, Math.ceil((count * field) / 8), 1);
  const sizes = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    if (field === 16) sizes[i] = table.getUint16(i * 2);
    else if (field === 8) sizes[i] = table.getUint8(i);
    else sizes[i] = (table.getUint8(i >> 1) >> (i & 1 ? 0 : 4)) & 0xf;
  }
  return sizes;
}

/** Where each sample starts, from the chunks (`stco`/`co64`) and samples per chunk (`stsc`). */
export function sampleOffsets(reader: VideoReader, stbl: Box, sizes: Uint32Array): Float64Array {
  const stco = child(reader, stbl, 'stco');
  const co64 = stco === null ? child(reader, stbl, 'co64') : null;
  const box = stco ?? co64;
  if (box === null) throw damaged('it has no chunk offsets');
  const chunks = head(reader, box, 8).getUint32(4);
  const wide = co64 !== null;
  const chunkTable = entries(reader, box, box.body + 8, chunks, wide ? 8 : 4);
  const stsc = required(reader, stbl, 'stsc');
  const runs = head(reader, stsc, 8).getUint32(4);
  const runTable = entries(reader, stsc, stsc.body + 8, runs, 12);
  const offsets = new Float64Array(sizes.length);
  let sample = 0;
  for (let run = 0; run < runs && sample < sizes.length; run++) {
    const at = run * 12;
    const first = runTable.getUint32(at) - 1;
    const perChunk = runTable.getUint32(at + 4);
    const next = run + 1 < runs ? runTable.getUint32(at + 12) - 1 : chunks;
    if (first < 0 || next <= first || next > chunks) {
      throw damaged('its chunk table is out of order');
    }
    for (let chunk = first; chunk < next && sample < sizes.length; chunk++) {
      let offset = wide ? u64(chunkTable, chunk * 8) : chunkTable.getUint32(chunk * 4);
      for (let i = 0; i < perChunk && sample < sizes.length; i++) {
        offsets[sample] = offset;
        offset += sizes[sample]!;
        sample++;
      }
    }
  }
  if (sample !== sizes.length) throw damaged('its chunks do not hold every sample');
  return offsets;
}

/** Each sample's decode time and duration (ticks), from `stts`. */
export function decodeTimes(
  reader: VideoReader,
  stbl: Box,
  count: number,
): { times: Float64Array; durations: Float64Array } {
  const stts = required(reader, stbl, 'stts');
  const runs = head(reader, stts, 8).getUint32(4);
  const table = entries(reader, stts, stts.body + 8, runs, 8);
  const times = new Float64Array(count);
  const durations = new Float64Array(count);
  let sample = 0;
  let time = 0;
  for (let run = 0; run < runs && sample < count; run++) {
    const many = table.getUint32(run * 8);
    const delta = table.getUint32(run * 8 + 4);
    for (let i = 0; i < many && sample < count; i++) {
      times[sample] = time;
      durations[sample] = delta;
      time += delta;
      sample++;
    }
  }
  if (sample !== count) throw damaged('its time table does not cover every sample');
  return { times, durations };
}

/** Adds each sample's presentation offset (`ctts`) to `times`. */
export function addOffsets(reader: VideoReader, stbl: Box, times: Float64Array): void {
  const ctts = child(reader, stbl, 'ctts');
  if (ctts === null) return;
  const runs = head(reader, ctts, 8).getUint32(4);
  const table = entries(reader, ctts, ctts.body + 8, runs, 8);
  let sample = 0;
  for (let run = 0; run < runs && sample < times.length; run++) {
    const many = table.getUint32(run * 8);
    // Version 1 offsets are signed; version 0 ones are too in practice whenever they would be.
    const offset = table.getInt32(run * 8 + 4);
    for (let i = 0; i < many && sample < times.length; i++) times[sample++]! += offset;
  }
}

/** Which samples are key frames (`stss`; every one when there is none). */
export function keyFrames(reader: VideoReader, stbl: Box, count: number): Uint8Array {
  const keys = new Uint8Array(count);
  const stss = child(reader, stbl, 'stss');
  if (stss === null) return keys.fill(1);
  const many = head(reader, stss, 8).getUint32(4);
  const table = entries(reader, stss, stss.body + 8, many, 4);
  for (let i = 0; i < many; i++) {
    const sample = table.getUint32(i * 4) - 1;
    if (sample >= 0 && sample < count) keys[sample] = 1;
  }
  return keys;
}
