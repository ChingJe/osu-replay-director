/**
 * The facts about the video track of an MP4 family file: its codec and the settings that tell
 * what it needs (profile, bit depth, chroma format, interlacing), its colour (`colr`, or the
 * codec's own), whether it is Dolby Vision (`dvcC`, `dvvC`), how it is turned (the matrices of
 * `tkhd` and `mvhd`), its size and its frame rate.
 */

import { av1Details, avcDetails, hevcDetails, vpcDetails } from '../codec-facts.ts';
import type { CodecDetails } from '../codec-facts.ts';
import type { ColourFacts, Orientation, VideoCodecId, VideoFacts } from '../facts.ts';
import { multiplyMatrices, orientationOfMatrix, swapsSides } from '../orientation.ts';
import type { VideoReader } from '../reader.ts';
import { child } from './boxes.ts';
import type { Box } from './boxes.ts';
import type { Mp4Movie } from './movie.ts';
import type { TrackTiming } from './timing.ts';

/** The codec a visual sample entry type names, and the name shown. */
function codecOfEntry(type: string): { codec: VideoCodecId; name: string } {
  switch (type) {
    case 'avc1':
    case 'avc3':
    case 'dvav':
    case 'dva1':
      return { codec: 'h264', name: 'H.264' };
    case 'hvc1':
    case 'hev1':
    case 'dvh1':
    case 'dvhe':
      return { codec: 'hevc', name: 'HEVC' };
    case 'vp08':
      return { codec: 'vp8', name: 'VP8' };
    case 'vp09':
      return { codec: 'vp9', name: 'VP9' };
    case 'av01':
    case 'dav1':
      return { codec: 'av1', name: 'AV1' };
    case 'apcn':
    case 'apch':
    case 'apcs':
    case 'apco':
    case 'ap4h':
    case 'ap4x':
      return { codec: 'prores', name: 'ProRes' };
    case 'AVdn':
    case 'AVdh':
      return { codec: 'dnxhd', name: 'DNxHD' };
    case 'mp4v':
      return { codec: 'mpeg4', name: 'MPEG-4 Part 2' };
    case 'mjpa':
    case 'mjpb':
    case 'jpeg':
      return { codec: 'mjpeg', name: 'Motion JPEG' };
    default:
      return { codec: 'other', name: type.trim() || 'unknown' };
  }
}

/** The Dolby Vision sample entry types. */
const DOLBY_ENTRIES: ReadonlySet<string> = new Set(['dvav', 'dva1', 'dvh1', 'dvhe', 'dav1']);

/** The matrix of the box `box` whose matrix starts `at` bytes into its contents: `[a, b, c, d]`. */
function matrixAt(reader: VideoReader, at: number): [number, number, number, number] {
  const fixed = (offset: number) => reader.i32(at + offset) / 65536;
  return [fixed(0), fixed(4), fixed(12), fixed(16)];
}

/** The offset of the matrix in `mvhd` and `tkhd` (versions 0 and 1). */
const MATRIX_AT = { mvhd: [36, 48], tkhd: [40, 52] } as const;

/** The orientation the matrices of `movie` and the track box `trak` ask for; null for a turn that is not supported. */
export function orientationOf(reader: VideoReader, movie: Mp4Movie, trak: Box): Orientation | null {
  const tkhd = child(reader, trak, 'tkhd');
  const mvhd = child(reader, movie.moov, 'mvhd');
  const read = (box: Box | null, offsets: readonly [number, number]) => {
    if (box === null) return [1, 0, 0, 1] as [number, number, number, number];
    const at = offsets[reader.u8(box.body) === 1 ? 1 : 0];
    return box.end - box.body < at + 36
      ? ([1, 0, 0, 1] as [number, number, number, number])
      : matrixAt(reader, box.body + at);
  };
  const product = multiplyMatrices(read(tkhd, MATRIX_AT.tkhd), read(mvhd, MATRIX_AT.mvhd));
  return orientationOfMatrix(product);
}

/** The colour of a `colr` box (`nclx` or `nclc`), or null. */
function colrColour(reader: VideoReader, colr: Box): ColourFacts | null {
  if (colr.end - colr.body < 10) return null;
  const type = reader.fourCC(colr.body);
  if (type !== 'nclx' && type !== 'nclc') return null;
  return {
    primaries: reader.u16(colr.body + 4),
    transfer: reader.u16(colr.body + 6),
    matrix: reader.u16(colr.body + 8),
    fullRange:
      type === 'nclx' && colr.end - colr.body >= 11
        ? (reader.u8(colr.body + 10) & 0x80) !== 0
        : null,
  };
}

/** The most bytes of a codec record read to tell its details. */
const MAX_RECORD_BYTES = 64 * 1024;

/** The details a codec record in the sample entry gives. */
function entryDetails(reader: VideoReader, codec: VideoCodecId, entry: Box): CodecDetails | null {
  const read = (type: string): Uint8Array | null => {
    const box = child(reader, entry, type);
    return box === null || box.end - box.body > MAX_RECORD_BYTES
      ? null
      : reader.slice(box.body, box.end - box.body);
  };
  switch (codec) {
    case 'h264': {
      const record = read('avcC');
      return record === null ? null : avcDetails(record);
    }
    case 'hevc': {
      const record = read('hvcC');
      return record === null ? null : hevcDetails(record);
    }
    case 'vp9': {
      const record = read('vpcC');
      return record === null ? null : vpcDetails(record);
    }
    case 'av1': {
      const record = read('av1C');
      return record === null ? null : av1Details(record);
    }
    default:
      return null;
  }
}

/** The facts about the video track of `movie` (`timing` is its timing); null when it has none. */
export function mp4VideoFacts(
  reader: VideoReader,
  movie: Mp4Movie,
  timing: TrackTiming,
): VideoFacts | null {
  if (movie.video === null) return null;
  const { head, trak } = movie.video;
  // Reached only with a first sample entry: a track without one is passed over.
  const entry = { ...head.entry! };
  // A visual sample entry: 78 bytes of fields, then its boxes.
  const inner = { ...entry, body: entry.body + 78 };
  reader.need(entry.body, 78);
  const storedWidth = reader.u16(entry.body + 24);
  const storedHeight = reader.u16(entry.body + 26);
  const depth = reader.u16(entry.body + 74);
  const { codec, name } = codecOfEntry(entry.type);
  const details = entryDetails(reader, codec, inner);
  const colr = child(reader, inner, 'colr');
  const fiel = child(reader, inner, 'fiel');
  const dolby =
    DOLBY_ENTRIES.has(entry.type) ||
    child(reader, inner, 'dvcC') !== null ||
    child(reader, inner, 'dvvC') !== null;
  const turned = orientationOf(reader, movie, trak);
  const orientation = turned ?? 0;
  const interlacedByBox =
    fiel !== null &&
    fiel.end - fiel.body >= 2 &&
    reader.u8(fiel.body) === 2 &&
    reader.u8(fiel.body + 1) !== 0;
  return {
    codec,
    codecId: entry.type,
    codecName: name,
    profile: details?.profile ?? null,
    profileName: details?.profileName ?? null,
    level: details?.level ?? null,
    storedWidth,
    storedHeight,
    width: swapsSides(orientation) ? storedHeight : storedWidth,
    height: swapsSides(orientation) ? storedWidth : storedHeight,
    orientation,
    unsupportedTurn: turned === null,
    bitDepth: details?.bitDepth ?? null,
    chroma: details?.chroma ?? null,
    progressive: interlacedByBox ? false : (details?.progressive ?? null),
    colour: (colr === null ? null : colrColour(reader, colr)) ?? details?.colour ?? null,
    dolbyVision: dolby,
    alpha: (entry.type === 'ap4h' || entry.type === 'ap4x') && depth === 32,
    frameRate: timing.frameRate,
    frames: timing.frames,
    encrypted: entry.type === 'encv',
    packed: false,
  };
}
