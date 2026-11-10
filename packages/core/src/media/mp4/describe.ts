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
import { decodeUtf8 } from '../utf8.ts';
import type { VideoReader } from '../reader.ts';
import { VideoProblem } from '../video-info.ts';
import type { VideoCodec } from '../video-info.ts';
import { boxes, child, entries, head, required, u64 } from './boxes.ts';
import type { Box } from './boxes.ts';

/** A track's timescale and the codec of its first sample entry. */
export interface TrackHead {
  /** The track's number (`tkhd`'s track_ID), which fragments name it by. */
  id: number;
  timescale: number;
  handler: string;
  /** The name the file gives the track; null when it gives none (or only a program's default). */
  name: string | null;
  stbl: Box;
  entry: Box | null;
  /** Its edit list: the delay of leading empty edits (s) and the media time it starts at (ticks). */
  delay: number;
  start: number;
  /** How long the edit list shows the track, seconds; null when it has none or does not say. */
  editSeconds: number | null;
}

/**
 * The head of the track `trak`. What only the inspection of a file needs (the track's name, how
 * long its edits last) is read when `extended` is set, so that the reader behind Add file reads
 * what it always did.
 */
export function trackHead(
  reader: VideoReader,
  trak: Box,
  movieTimescale: number,
  extended: boolean,
): TrackHead {
  const mdia = required(reader, trak, 'mdia');
  const mdhd = required(reader, mdia, 'mdhd');
  const version = reader.u8(mdhd.body);
  const timescale = reader.u32(mdhd.body + (version === 1 ? 20 : 12));
  if (timescale === 0) throw damaged('a track has no timescale');
  const hdlr = required(reader, mdia, 'hdlr');
  const handler = reader.fourCC(hdlr.body + 8);
  const tkhd = extended ? child(reader, trak, 'tkhd') : null;
  const id = tkhd === null ? 0 : reader.u32(tkhd.body + (reader.u8(tkhd.body) === 1 ? 20 : 12));
  const stbl = required(reader, required(reader, mdia, 'minf'), 'stbl');
  const stsd = required(reader, stbl, 'stsd');
  const entry = boxes(reader, stsd.body + 8, stsd.end)[0] ?? null;
  let delay = 0;
  let start = 0;
  let editSeconds: number | null = null;
  const edts = child(reader, trak, 'edts');
  const elst = edts === null ? null : child(reader, edts, 'elst');
  if (elst !== null) {
    const fields = head(reader, elst, 8);
    const v1 = fields.getUint8(0) === 1;
    const count = fields.getUint32(4);
    const size = v1 ? 20 : 12;
    const table = entries(reader, elst, elst.body + 8, count, size);
    if (extended) {
      // The track is shown for as long as its edits last (an edit of no duration says nothing).
      let total = 0;
      let known = movieTimescale > 0 && count > 0;
      for (let i = 0; i < count; i++) {
        const duration = v1 ? Number(table.getBigUint64(i * size)) : table.getUint32(i * size);
        known &&= duration > 0;
        total += duration;
      }
      editSeconds = known && Number.isFinite(total) ? total / movieTimescale : null;
    }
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
  return {
    id,
    timescale,
    handler,
    name: extended ? trackName(reader, trak, hdlr) : null,
    stbl,
    entry,
    delay,
    start,
    editSeconds,
  };
}

/** The names programs give every track of a kind, which say nothing about the track. */
const DEFAULT_NAMES =
  /(?:sound|video|audio|data|text|sub(?:title)?|time ?code|alias data|media) ?(?:media )?handler$|^core media (?:audio|video)$|^iso media file produced by /i;

/** The text of `bytes` up to its first NUL, trimmed. */
function nameText(bytes: Uint8Array): string {
  return decodeUtf8(bytes).trim();
}

/**
 * The name of a track: the `name` atom of its `udta` (QuickTime), else the name in its `hdlr`
 * (a Pascal string in QuickTime files, a C string in the others), unless that is the default
 * of a program.
 */
function trackName(reader: VideoReader, trak: Box, hdlr: Box): string | null {
  // A name is only a label: a damaged one never fails the file.
  try {
    return readTrackName(reader, trak, hdlr);
  } catch (error) {
    if (error instanceof VideoProblem) return null;
    throw error;
  }
}

function readTrackName(reader: VideoReader, trak: Box, hdlr: Box): string | null {
  const udta = child(reader, trak, 'udta');
  const atom = udta === null ? null : child(reader, udta, 'name');
  const candidates: string[] = [];
  if (atom !== null && atom.end - atom.body > 0 && atom.end - atom.body <= 256) {
    const bytes = reader.slice(atom.body, atom.end - atom.body);
    candidates.push(
      nameText(
        bytes.length > 4 && bytes.subarray(0, 4).every((b) => b === 0) ? bytes.subarray(4) : bytes,
      ),
    );
  }
  const length = hdlr.end - (hdlr.body + 24);
  if (length > 0 && length <= 256) {
    const bytes = reader.slice(hdlr.body + 24, length);
    // A Pascal string says its own length first.
    candidates.push(nameText(bytes[0] === length - 1 ? bytes.subarray(1) : bytes));
  }
  return candidates.find((name) => name !== '' && !DEFAULT_NAMES.test(name)) ?? null;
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
  const inner = { ...entry, body: entry.body + 78 };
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
