/**
 * The video track of an MP4 file (ISO/IEC 14496-12, the ISO base media file format), read from
 * the boxes that describe it: `moov/trak/mdia` (`mdhd` for the timescale, `hdlr` for the kind of
 * track) and the sample table `minf/stbl` (`stsd` the codec, `stts` decode times, `ctts`
 * presentation offsets, `stss` key frames, `stsc`/`stsz`/`stz2`/`stco`/`co64` where each sample
 * is). The track's edit list (`edts/elst`) moves its times as players move them: a leading empty
 * edit delays the track, the first edit's media time is where it starts.
 *
 * Only what is needed is read. Fragmented files (`moof`, `mvex`) and encrypted tracks are
 * refused, and so is any codec but H.264 (`avc1`, `avc3`), VP9 (`vp09`) and AV1 (`av01`). Every
 * table's length is checked against its box before it is read, and the samples against the
 * frame limit before anything is kept, so that a file claiming huge tables is refused at once.
 */

import {
  av1CodecString,
  avcCodecString,
  vp9CodecString,
  vp9LevelOf,
  vpcCodecString,
} from './codecs.ts';
import { damaged } from './reader.ts';
import type { VideoReader } from './reader.ts';
import { VIDEO_LIMITS, VideoProblem } from './video-info.ts';
import type { VideoCodec } from './video-info.ts';
import type { DemuxedVideo } from './track.ts';

interface Box {
  type: string;
  /** Its contents. */
  body: number;
  end: number;
}

/** The boxes from `start` to `end`. */
function boxes(reader: VideoReader, start: number, end: number): Box[] {
  const found: Box[] = [];
  let at = start;
  while (at < end) {
    reader.part();
    if (end - at < 8) throw damaged('a box is cut short');
    let size = reader.u32(at);
    const type = reader.fourCC(at + 4);
    let body = at + 8;
    if (size === 1) {
      size = reader.u64(at + 8);
      body = at + 16;
    } else if (size === 0) {
      size = end - at;
    }
    if (size < body - at || at + size > end)
      throw damaged(`the box ${JSON.stringify(type)} does not fit`);
    found.push({ type, body, end: at + size });
    at += size;
  }
  return found;
}

function child(reader: VideoReader, parent: Box, type: string): Box | null {
  return boxes(reader, parent.body, parent.end).find((box) => box.type === type) ?? null;
}

function required(reader: VideoReader, parent: Box, type: string): Box {
  const box = child(reader, parent, type);
  if (box === null) throw damaged(`it has no ${type} box`);
  return box;
}

/**
 * Throws unless `count` entries of `size` bytes from `at` fit in `box`, and there are no more
 * entries than the frame limit (every entry of a table stands for at least one sample).
 */
function entriesFit(box: Box, at: number, count: number, size: number): void {
  if (count * size > box.end - at) throw damaged(`the ${box.type} table does not fit its box`);
  if (count > VIDEO_LIMITS.frames) throw damaged(`the ${box.type} table is too long`);
}

/** A track's timescale and the codec of its first sample entry. */
interface TrackHead {
  timescale: number;
  handler: string;
  stbl: Box;
  entry: Box | null;
  /** Its edit list: the delay of leading empty edits (s) and the media time it starts at (ticks). */
  delay: number;
  start: number;
}

function trackHead(reader: VideoReader, trak: Box, movieTimescale: number): TrackHead {
  const mdia = required(reader, trak, 'mdia');
  const mdhd = required(reader, mdia, 'mdhd');
  const version = reader.u8(mdhd.body);
  const timescale = reader.u32(mdhd.body + (version === 1 ? 20 : 12));
  if (timescale === 0) throw damaged('a track has no timescale');
  const hdlr = required(reader, mdia, 'hdlr');
  const handler = reader.fourCC(hdlr.body + 8);
  const stbl = required(reader, required(reader, mdia, 'minf'), 'stbl');
  const stsd = required(reader, stbl, 'stsd');
  const entry = boxes(reader, stsd.body + 8, stsd.end)[0] ?? null;
  let delay = 0;
  let start = 0;
  const edts = child(reader, trak, 'edts');
  const elst = edts === null ? null : child(reader, edts, 'elst');
  if (elst !== null) {
    const v1 = reader.u8(elst.body) === 1;
    const count = reader.u32(elst.body + 4);
    const size = v1 ? 20 : 12;
    entriesFit(elst, elst.body + 8, count, size);
    for (let i = 0; i < count; i++) {
      const at = elst.body + 8 + i * size;
      const duration = v1 ? reader.u64(at) : reader.u32(at);
      const mediaTime = v1 ? reader.i64(at + 8) : reader.i32(at + 4);
      if (mediaTime === -1) {
        delay += movieTimescale > 0 ? duration / movieTimescale : 0;
        continue;
      }
      start = mediaTime;
      break;
    }
  }
  return { timescale, handler, stbl, entry, delay, start };
}

/** The most bytes a codec's settings box may hold. */
const MAX_SETTINGS_BYTES = 64 * 1024;

/** The contents of a codec's settings box (`avcC`, `av1C`, `vpcC`). */
function settings(reader: VideoReader, box: Box): Uint8Array {
  const length = box.end - box.body;
  if (length > MAX_SETTINGS_BYTES) throw damaged(`its ${box.type} box is too large`);
  return reader.slice(box.body, length);
}

/** The codec of a visual sample entry: its name, WebCodecs string and description. */
function videoCodec(
  reader: VideoReader,
  entry: Box,
  width: number,
  height: number,
): { codec: VideoCodec; codecString: string; description: Uint8Array | null } {
  // A visual sample entry: 78 bytes of fields, then its boxes.
  const inner = { type: entry.type, body: entry.body + 78, end: entry.end };
  reader.need(entry.body, 78);
  switch (entry.type) {
    case 'avc1':
    case 'avc3': {
      const avcC = required(reader, inner, 'avcC');
      const description = settings(reader, avcC);
      return { codec: 'h264', codecString: avcCodecString(description), description };
    }
    case 'av01': {
      const av1C = required(reader, inner, 'av1C');
      const description = settings(reader, av1C);
      return { codec: 'av1', codecString: av1CodecString(description), description };
    }
    case 'vp09': {
      const vpcC = child(reader, inner, 'vpcC');
      const string =
        (vpcC === null ? null : vpcCodecString(settings(reader, vpcC))) ??
        vp9CodecString(0, vp9LevelOf(width, height), 8);
      return { codec: 'vp9', codecString: string, description: null };
    }
    case 'encv':
      throw new VideoProblem('The video is encrypted.');
    default:
      throw new VideoProblem(
        `The video's codec (${entry.type.trim() || 'unknown'}) is not supported: use H.264, VP9 or AV1 in MP4.`,
      );
  }
}

/** The number of samples of `stbl` (from `stsz` or `stz2`), checked against the limit. */
function sampleSizes(reader: VideoReader, stbl: Box): Uint32Array {
  const stsz = child(reader, stbl, 'stsz');
  if (stsz !== null) {
    const fixed = reader.u32(stsz.body + 4);
    const count = reader.u32(stsz.body + 8);
    if (count > VIDEO_LIMITS.frames)
      throw new VideoProblem(`The video has more than ${VIDEO_LIMITS.frames} frames.`);
    const sizes = new Uint32Array(count);
    if (fixed !== 0) return sizes.fill(fixed);
    entriesFit(stsz, stsz.body + 12, count, 4);
    for (let i = 0; i < count; i++) sizes[i] = reader.u32(stsz.body + 12 + i * 4);
    return sizes;
  }
  const stz2 = child(reader, stbl, 'stz2');
  if (stz2 === null) throw damaged('it has no sample sizes');
  const field = reader.u8(stz2.body + 7);
  const count = reader.u32(stz2.body + 8);
  if (count > VIDEO_LIMITS.frames)
    throw new VideoProblem(`The video has more than ${VIDEO_LIMITS.frames} frames.`);
  if (field !== 4 && field !== 8 && field !== 16) throw damaged('its sample sizes cannot be read');
  const at = stz2.body + 12;
  if (Math.ceil((count * field) / 8) > stz2.end - at)
    throw damaged('the stz2 table does not fit its box');
  const sizes = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    if (field === 16) sizes[i] = reader.u16(at + i * 2);
    else if (field === 8) sizes[i] = reader.u8(at + i);
    else sizes[i] = (reader.u8(at + (i >> 1)) >> (i & 1 ? 0 : 4)) & 0xf;
  }
  return sizes;
}

/** Where each sample starts, from the chunks (`stco`/`co64`) and samples per chunk (`stsc`). */
function sampleOffsets(reader: VideoReader, stbl: Box, sizes: Uint32Array): Float64Array {
  const stco = child(reader, stbl, 'stco');
  const co64 = stco === null ? child(reader, stbl, 'co64') : null;
  const table = stco ?? co64;
  if (table === null) throw damaged('it has no chunk offsets');
  const chunks = reader.u32(table.body + 4);
  const wide = co64 !== null;
  entriesFit(table, table.body + 8, chunks, wide ? 8 : 4);
  const stsc = required(reader, stbl, 'stsc');
  const runs = reader.u32(stsc.body + 4);
  entriesFit(stsc, stsc.body + 8, runs, 12);
  const offsets = new Float64Array(sizes.length);
  let sample = 0;
  for (let run = 0; run < runs && sample < sizes.length; run++) {
    const at = stsc.body + 8 + run * 12;
    const first = reader.u32(at) - 1;
    const perChunk = reader.u32(at + 4);
    const next = run + 1 < runs ? reader.u32(at + 12) - 1 : chunks;
    if (first < 0 || next <= first || next > chunks)
      throw damaged('its chunk table is out of order');
    for (let chunk = first; chunk < next && sample < sizes.length; chunk++) {
      let offset = wide
        ? reader.u64(table.body + 8 + chunk * 8)
        : reader.u32(table.body + 8 + chunk * 4);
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
function decodeTimes(
  reader: VideoReader,
  stbl: Box,
  count: number,
): { times: Float64Array; durations: Float64Array } {
  const stts = required(reader, stbl, 'stts');
  const runs = reader.u32(stts.body + 4);
  entriesFit(stts, stts.body + 8, runs, 8);
  const times = new Float64Array(count);
  const durations = new Float64Array(count);
  let sample = 0;
  let time = 0;
  for (let run = 0; run < runs && sample < count; run++) {
    const many = reader.u32(stts.body + 8 + run * 8);
    const delta = reader.u32(stts.body + 12 + run * 8);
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
function addOffsets(reader: VideoReader, stbl: Box, times: Float64Array): void {
  const ctts = child(reader, stbl, 'ctts');
  if (ctts === null) return;
  const runs = reader.u32(ctts.body + 4);
  entriesFit(ctts, ctts.body + 8, runs, 8);
  let sample = 0;
  for (let run = 0; run < runs && sample < times.length; run++) {
    const many = reader.u32(ctts.body + 8 + run * 8);
    // Version 1 offsets are signed; version 0 ones are too in practice whenever they would be.
    const offset = reader.i32(ctts.body + 12 + run * 8);
    for (let i = 0; i < many && sample < times.length; i++) times[sample++]! += offset;
  }
}

/** Which samples are key frames (`stss`; every one when there is none). */
function keyFrames(reader: VideoReader, stbl: Box, count: number): Uint8Array {
  const keys = new Uint8Array(count);
  const stss = child(reader, stbl, 'stss');
  if (stss === null) return keys.fill(1);
  const many = reader.u32(stss.body + 4);
  entriesFit(stss, stss.body + 8, many, 4);
  for (let i = 0; i < many; i++) {
    const sample = reader.u32(stss.body + 8 + i * 4) - 1;
    if (sample >= 0 && sample < count) keys[sample] = 1;
  }
  return keys;
}

/** The video track of the MP4 file of `reader` (see the module's notes). */
export function readMp4(reader: VideoReader): DemuxedVideo {
  const top = boxes(reader, 0, reader.length);
  if (top[0]?.type !== 'ftyp') throw damaged('it does not start with ftyp');
  if (top.some((box) => box.type === 'moof')) {
    throw new VideoProblem(
      'Fragmented MP4 files are not supported: save the video as a plain MP4.',
    );
  }
  const moovs = top.filter((box) => box.type === 'moov');
  if (moovs.length !== 1)
    throw damaged(moovs.length === 0 ? 'it has no moov box' : 'it has two moov boxes');
  const moov = moovs[0]!;
  const inMoov = boxes(reader, moov.body, moov.end);
  if (inMoov.some((box) => box.type === 'mvex')) {
    throw new VideoProblem(
      'Fragmented MP4 files are not supported: save the video as a plain MP4.',
    );
  }
  const mvhd = inMoov.find((box) => box.type === 'mvhd');
  const movieTimescale =
    mvhd === undefined ? 0 : reader.u32(mvhd.body + (reader.u8(mvhd.body) === 1 ? 20 : 12));
  const heads = inMoov
    .filter((box) => box.type === 'trak')
    .map((trak) => trackHead(reader, trak, movieTimescale));
  const video = heads.find((head) => head.handler === 'vide' && head.entry !== null);
  if (video === undefined) throw new VideoProblem('The file has no video track.');
  const audio = heads.find((head) => head.handler === 'soun' && head.entry !== null);
  const entry = video.entry!;
  reader.need(entry.body, 28);
  const width = reader.u16(entry.body + 24);
  const height = reader.u16(entry.body + 26);
  const codec = videoCodec(reader, entry, width, height);

  const { stbl, timescale } = video;
  const sizes = sampleSizes(reader, stbl);
  const offsets = sampleOffsets(reader, stbl, sizes);
  const { times, durations } = decodeTimes(reader, stbl, sizes.length);
  addOffsets(reader, stbl, times);
  const keys = keyFrames(reader, stbl, sizes.length);
  const toUs = 1e6 / timescale;
  const delayUs = video.delay * 1e6;
  let endUs = 0;
  for (let i = 0; i < times.length; i++) {
    times[i] = Math.round((times[i]! - video.start) * toUs + delayUs);
    endUs = Math.max(endUs, times[i]! + Math.round(durations[i]! * toUs));
  }
  return {
    type: 'mp4',
    ...codec,
    width,
    height,
    audio: audio === undefined ? null : audio.entry!.type.trim(),
    offsets,
    sizes,
    times,
    keys,
    durationUs: endUs,
  };
}
