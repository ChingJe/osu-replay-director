/**
 * The video track of a WebM file (Matroska, RFC 9559, with WebM's codecs), read from its EBML
 * elements: the header's `DocType` (`webm` or `matroska`), the segment's `Info`
 * (`TimestampScale`, `Duration`), `Tracks` (the first video track and the first sound track) and
 * every `Cluster`'s blocks (`SimpleBlock`, or `Block` in a `BlockGroup`, which is a key frame
 * when it has no `ReferenceBlock`). Elements of unknown size are taken where files written as
 * they are recorded have them (the segment and its clusters): a cluster of unknown size ends at
 * the next element that belongs to the segment.
 *
 * Only VP8, VP9 and AV1 are taken. A track whose frames are compressed or encrypted
 * (`ContentEncodings`), and laced video blocks, are refused. Every element must fit in the one
 * holding it, the elements visited are counted, and the frames against the frame limit as they
 * are found, so that no file makes the reader run long or keep much.
 */

import { av1CodecString, vp9FrameProfile, vp9LevelOf, vp9PrivateCodecString } from './codecs.ts';
import { damaged } from './reader.ts';
import type { VideoReader } from './reader.ts';
import { VIDEO_LIMITS, VideoProblem } from './video-info.ts';
import type { VideoCodec } from './video-info.ts';
import type { DemuxedVideo } from './track.ts';

const ID = {
  ebml: 0x1a45dfa3,
  docType: 0x4282,
  segment: 0x18538067,
  seekHead: 0x114d9b74,
  info: 0x1549a966,
  timestampScale: 0x2ad7b1,
  duration: 0x4489,
  tracks: 0x1654ae6b,
  trackEntry: 0xae,
  trackNumber: 0xd7,
  trackType: 0x83,
  codecId: 0x86,
  codecPrivate: 0x63a2,
  defaultDuration: 0x23e383,
  video: 0xe0,
  pixelWidth: 0xb0,
  pixelHeight: 0xba,
  contentEncodings: 0x6d80,
  cluster: 0x1f43b675,
  timestamp: 0xe7,
  simpleBlock: 0xa3,
  blockGroup: 0xa0,
  block: 0xa1,
  blockDuration: 0x9b,
  referenceBlock: 0xfb,
  cues: 0x1c53bb6b,
  chapters: 0x1043a770,
  tags: 0x1254c367,
  attachments: 0x1941a469,
} as const;

/** The elements a segment holds: one of them ends a cluster of unknown size. */
const SEGMENT_LEVEL: ReadonlySet<number> = new Set([
  ID.cluster,
  ID.cues,
  ID.tags,
  ID.chapters,
  ID.attachments,
  ID.seekHead,
  ID.info,
  ID.tracks,
  ID.ebml,
  ID.segment,
]);

interface Element {
  id: number;
  /** Where its data starts. */
  data: number;
  /** Where it ends; null for an element of unknown size. */
  end: number | null;
}

/** A variable-length number at `at`: its length, and its value without the length marker. */
function vint(
  reader: VideoReader,
  at: number,
  most: number,
): { length: number; value: number; allOnes: boolean } {
  const first = reader.u8(at);
  let length = 1;
  while (length <= most && (first & (0x80 >> (length - 1))) === 0) length++;
  if (length > most) throw damaged('an element cannot be read');
  let value = first & (0xff >> length);
  let allOnes = value === 0xff >> length;
  for (let i = 1; i < length; i++) {
    const byte = reader.u8(at + i);
    value = value * 256 + byte;
    allOnes &&= byte === 0xff;
  }
  if (!allOnes && value > Number.MAX_SAFE_INTEGER) throw damaged('an element is too large');
  return { length, value, allOnes };
}

/** The element at `at`, which must end by `limit`. */
function element(reader: VideoReader, at: number, limit: number): Element & { next: number } {
  reader.part();
  const first = reader.u8(at);
  const idLength = Math.clz32(first) - 23;
  if (first === 0 || idLength > 4) throw damaged('an element has no valid id');
  let id = 0;
  for (let i = 0; i < idLength; i++) id = id * 256 + reader.u8(at + i);
  const size = vint(reader, at + idLength, 8);
  const data = at + idLength + size.length;
  if (size.allOnes) return { id, data, end: null, next: data };
  const end = data + size.value;
  if (end > limit) throw damaged('an element does not fit');
  return { id, data, end, next: end };
}

/** The children of the element of known size `parent`, each with its reader. */
function children(reader: VideoReader, parent: Element, visit: (child: Element) => void): void {
  const end = parent.end!;
  for (let at = parent.data; at < end;) {
    const child = element(reader, at, end);
    if (child.end === null) throw damaged('an element of unknown size is where none may be');
    visit(child);
    at = child.end;
  }
}

function uint(reader: VideoReader, item: Element): number {
  const length = item.end! - item.data;
  if (length > 8) throw damaged('a number is too long');
  let value = 0;
  for (let i = 0; i < length; i++) value = value * 256 + reader.u8(item.data + i);
  if (value > Number.MAX_SAFE_INTEGER) throw damaged('a number is too large');
  return value;
}

function float(reader: VideoReader, item: Element): number {
  const length = item.end! - item.data;
  if (length === 0) return 0;
  if (length === 4) return reader.f32(item.data);
  if (length === 8) return reader.f64(item.data);
  throw damaged('a number cannot be read');
}

function text(reader: VideoReader, item: Element): string {
  const bytes = reader.slice(item.data, Math.min(item.end! - item.data, 64));
  return String.fromCharCode(...bytes).replace(/\0+$/, '');
}

/** The most bytes a track's codec settings (`CodecPrivate`) may hold. */
const MAX_PRIVATE_BYTES = 64 * 1024;

/** The bytes of a VP9 frame its header is read from. */
const FRAME_HEADER_BYTES = 16;

interface Track {
  number: number;
  type: number;
  codecId: string;
  codecPrivate: Uint8Array | null;
  defaultDuration: number;
  width: number;
  height: number;
  encoded: boolean;
}

function readTrack(reader: VideoReader, entry: Element): Track {
  const track: Track = {
    number: 0,
    type: 0,
    codecId: '',
    codecPrivate: null,
    defaultDuration: 0,
    width: 0,
    height: 0,
    encoded: false,
  };
  children(reader, entry, (item) => {
    switch (item.id) {
      case ID.trackNumber:
        track.number = uint(reader, item);
        break;
      case ID.trackType:
        track.type = uint(reader, item);
        break;
      case ID.codecId:
        track.codecId = text(reader, item);
        break;
      case ID.codecPrivate:
        if (item.end! - item.data > MAX_PRIVATE_BYTES)
          throw damaged('its codec settings are too large');
        track.codecPrivate = reader.slice(item.data, item.end! - item.data);
        break;
      case ID.defaultDuration:
        track.defaultDuration = uint(reader, item);
        break;
      case ID.contentEncodings:
        track.encoded = true;
        break;
      case ID.video:
        children(reader, item, (field) => {
          if (field.id === ID.pixelWidth) track.width = uint(reader, field);
          else if (field.id === ID.pixelHeight) track.height = uint(reader, field);
        });
        break;
    }
  });
  return track;
}

/** The video frames found so far, in the file's (decode) order. */
interface Frames {
  offsets: number[];
  sizes: number[];
  /** In the segment's timestamp units. */
  times: number[];
  keys: number[];
  /** Block durations given (timestamp units), 0 for none. */
  durations: number[];
}

/** Adds the block at `block` (a `SimpleBlock` or a `Block`) when it is of the video track. */
function addBlock(
  reader: VideoReader,
  block: Element,
  cluster: number,
  video: number,
  frames: Frames,
  key: boolean | null,
  duration: number,
): void {
  const track = vint(reader, block.data, 8);
  if (track.value !== video) return;
  const head = block.data + track.length;
  const relative = (reader.u16(head) << 16) >> 16;
  const flags = reader.u8(head + 2);
  if ((flags & 0x06) !== 0)
    throw new VideoProblem('The video uses laced frames, which are not supported.');
  const data = head + 3;
  if (frames.sizes.length >= VIDEO_LIMITS.frames) {
    throw new VideoProblem(`The video has more than ${VIDEO_LIMITS.frames} frames.`);
  }
  frames.offsets.push(data);
  frames.sizes.push(block.end! - data);
  frames.times.push(cluster + relative);
  frames.keys.push((key ?? (flags & 0x80) !== 0) ? 1 : 0);
  frames.durations.push(duration);
}

/**
 * Reads the cluster `cluster` (of known or unknown size, ending by `limit`) and returns where
 * the next element of the segment starts.
 */
function readCluster(
  reader: VideoReader,
  cluster: Element,
  limit: number,
  video: number,
  frames: Frames,
): number {
  let timestamp = 0;
  const end = cluster.end ?? limit;
  let at = cluster.data;
  while (at < end) {
    const item = element(reader, at, end);
    if (cluster.end === null && SEGMENT_LEVEL.has(item.id)) return at;
    if (item.end === null) throw damaged('an element of unknown size is where none may be');
    switch (item.id) {
      case ID.timestamp:
        timestamp = uint(reader, item);
        break;
      case ID.simpleBlock:
        addBlock(reader, item, timestamp, video, frames, null, 0);
        break;
      case ID.blockGroup: {
        let block: Element | null = null;
        let referenced = false;
        let duration = 0;
        children(reader, item, (part) => {
          if (part.id === ID.block) block = part;
          else if (part.id === ID.referenceBlock) referenced = true;
          else if (part.id === ID.blockDuration) duration = uint(reader, part);
        });
        if (block !== null)
          addBlock(reader, block, timestamp, video, frames, !referenced, duration);
        break;
      }
    }
    at = item.end;
  }
  return end;
}

/** The codec of the video track: its name, WebCodecs string and description. */
function videoCodec(
  track: Track,
  firstFrame: Uint8Array | null,
): { codec: VideoCodec; codecString: string; description: Uint8Array | null } {
  switch (track.codecId) {
    case 'V_VP8':
      return { codec: 'vp8', codecString: 'vp8', description: null };
    case 'V_VP9': {
      const header = firstFrame === null ? null : vp9FrameProfile(firstFrame);
      const fallback = {
        profile: header?.profile ?? 0,
        level: vp9LevelOf(track.width, track.height),
        bitDepth: header?.bitDepth ?? 8,
      };
      return {
        codec: 'vp9',
        codecString: vp9PrivateCodecString(track.codecPrivate ?? new Uint8Array(0), fallback),
        description: null,
      };
    }
    case 'V_AV1': {
      if (track.codecPrivate === null) throw damaged('its AV1 settings are missing');
      return {
        codec: 'av1',
        codecString: av1CodecString(track.codecPrivate),
        description: track.codecPrivate,
      };
    }
    default:
      throw new VideoProblem(
        `The video's codec (${track.codecId || 'unknown'}) is not supported: use VP8, VP9 or AV1 in WebM.`,
      );
  }
}

/** The video track of the WebM file of `reader` (see the module's notes). */
export function readWebm(reader: VideoReader): DemuxedVideo {
  const length = reader.length;
  const header = element(reader, 0, length);
  if (header.id !== ID.ebml || header.end === null) throw damaged('it has no EBML header');
  let docType = '';
  children(reader, header, (item) => {
    if (item.id === ID.docType) docType = text(reader, item);
  });
  if (docType !== 'webm' && docType !== 'matroska') {
    throw new VideoProblem('The file is not a WebM video.');
  }
  let at = header.end;
  let segment: (Element & { next: number }) | null = null;
  while (at < length) {
    const item = element(reader, at, length);
    if (item.id === ID.segment) {
      segment = item;
      break;
    }
    if (item.end === null) throw damaged('an element of unknown size is where none may be');
    at = item.end;
  }
  if (segment === null) throw damaged('it has no segment');
  const end = segment.end ?? length;

  let scale = 1_000_000;
  let declared = 0;
  let video: Track | null = null;
  let audio: Track | null = null;
  let tracksRead = false;
  const frames: Frames = { offsets: [], sizes: [], times: [], keys: [], durations: [] };
  for (at = segment.data; at < end;) {
    const item = element(reader, at, end);
    if (item.id === ID.cluster) {
      if (!tracksRead) throw damaged('its frames come before its tracks');
      at = readCluster(reader, item, end, video!.number, frames);
      continue;
    }
    if (item.end === null) throw damaged('an element of unknown size is where none may be');
    if (item.id === ID.info) {
      children(reader, item, (field) => {
        if (field.id === ID.timestampScale) scale = uint(reader, field);
        else if (field.id === ID.duration) declared = float(reader, field);
      });
    } else if (item.id === ID.tracks && !tracksRead) {
      children(reader, item, (entry) => {
        if (entry.id !== ID.trackEntry) return;
        const track = readTrack(reader, entry);
        if (track.type === 1) video ??= track;
        else if (track.type === 2) audio ??= track;
      });
      if (video === null) throw new VideoProblem('The file has no video track.');
      if ((video as Track).encoded) {
        throw new VideoProblem(
          'The video is compressed or encrypted inside its file, which is not supported.',
        );
      }
      tracksRead = true;
    }
    at = item.end;
  }
  if (video === null) throw new VideoProblem('The file has no video track.');
  if (scale <= 0) throw damaged('it has no timestamp scale');
  const track: Track = video;
  const count = frames.sizes.length;
  const first =
    count > 0
      ? reader.slice(frames.offsets[0]!, Math.min(frames.sizes[0]!, FRAME_HEADER_BYTES))
      : null;
  const toUs = scale / 1000;
  const times = Float64Array.from(frames.times, (time) => Math.round(time * toUs));
  // Where the last frame ends: its own duration, the track's, or the step before it.
  let endUs = 0;
  if (count > 0) {
    const sorted = [...times].sort((a, b) => a - b);
    const last = sorted[count - 1]!;
    const step = count > 1 ? last - sorted[count - 2]! : 0;
    const lastIndex = times.indexOf(last);
    const own = frames.durations[lastIndex]! * toUs;
    endUs =
      last +
      (own > 0
        ? Math.round(own)
        : track.defaultDuration > 0
          ? Math.round(track.defaultDuration / 1000)
          : step);
  }
  const declaredUs = Number.isFinite(declared) && declared > 0 ? Math.round(declared * toUs) : 0;
  return {
    type: 'webm',
    ...videoCodec(track, first),
    width: track.width,
    height: track.height,
    audio: audio === null ? null : (audio as Track).codecId || 'unknown',
    offsets: Float64Array.from(frames.offsets),
    sizes: Uint32Array.from(frames.sizes),
    times,
    keys: Uint8Array.from(frames.keys),
    durationUs: Math.max(endUs, declaredUs),
  };
}
