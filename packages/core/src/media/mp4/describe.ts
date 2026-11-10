/**
 * What a track's boxes say about it: its timescale, handler and edit list (`mdhd`, `hdlr`,
 * `edts/elst`), and the codec of a visual sample entry with its WebCodecs string and description.
 */

import {
  av1CodecString,
  avcCodecString,
  vp9CodecString,
  vp9LevelOf,
  vpcCodecString,
} from '../codecs.ts';
import { damaged } from '../reader.ts';
import type { VideoReader } from '../reader.ts';
import { VideoProblem } from '../video-info.ts';
import type { VideoCodec } from '../video-info.ts';
import { boxes, child, entries, head, required, u64 } from './boxes.ts';
import type { Box } from './boxes.ts';

/** A track's timescale and the codec of its first sample entry. */
export interface TrackHead {
  timescale: number;
  handler: string;
  stbl: Box;
  entry: Box | null;
  /** Its edit list: the delay of leading empty edits (s) and the media time it starts at (ticks). */
  delay: number;
  start: number;
}

export function trackHead(reader: VideoReader, trak: Box, movieTimescale: number): TrackHead {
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
    const fields = head(reader, elst, 8);
    const v1 = fields.getUint8(0) === 1;
    const count = fields.getUint32(4);
    const size = v1 ? 20 : 12;
    const table = entries(reader, elst, elst.body + 8, count, size);
    for (let i = 0; i < count; i++) {
      reader.part();
      const at = i * size;
      const duration = v1 ? u64(table, at) : table.getUint32(at);
      const mediaTime = v1 ? Number(table.getBigInt64(at + 8)) : table.getInt32(at + 4);
      if (mediaTime === -1) {
        delay += movieTimescale > 0 ? duration / movieTimescale : 0;
        continue;
      }
      if (!Number.isSafeInteger(mediaTime)) throw damaged('a number too large');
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
export function videoCodec(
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
