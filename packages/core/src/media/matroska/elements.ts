/**
 * The elements of a Matroska or WebM file (RFC 9559, EBML, RFC 8794): element ids, the
 * variable-length sizes, elements of unknown size (as files written while they are recorded have
 * them), and the readers of a child's number, float or text. Every element must fit in the one
 * holding it, and the elements visited are counted, so that no file makes the reader run long.
 */

import { damaged } from '../reader.ts';
import { decodeUtf8 } from '../utf8.ts';
import type { VideoReader } from '../reader.ts';

export const ID = {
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
  codecDelay: 0x56aa,
  seekPreRoll: 0x56bb,
  trackName: 0x536e,
  language: 0x22b59c,
  audio: 0xe1,
  samplingFrequency: 0xb5,
  outputSamplingFrequency: 0x78b5,
  channels: 0x9f,
  bitDepth: 0x6264,
  contentEncoding: 0x6240,
  contentEncodingType: 0x5033,
  contentEncryption: 0x5035,
  video: 0xe0,
  pixelWidth: 0xb0,
  pixelHeight: 0xba,
  flagInterlaced: 0x9a,
  alphaMode: 0x53c0,
  colour: 0x55b0,
  matrixCoefficients: 0x55b1,
  bitsPerChannel: 0x55b2,
  chromaSubsamplingHorz: 0x55b3,
  chromaSubsamplingVert: 0x55b4,
  range: 0x55b9,
  transferCharacteristics: 0x55ba,
  primaries: 0x55bb,
  projection: 0x7670,
  projectionType: 0x7671,
  projectionPoseRoll: 0x7675,
  blockAdditionMapping: 0x41e4,
  blockAddIdType: 0x41e7,
  seek: 0x4dbb,
  seekId: 0x53ab,
  seekPosition: 0x53ac,
  cuePoint: 0xbb,
  cueTrackPositions: 0xb7,
  cueClusterPosition: 0xf1,
  contentEncodings: 0x6d80,
  cluster: 0x1f43b675,
  timestamp: 0xe7,
  simpleBlock: 0xa3,
  blockGroup: 0xa0,
  block: 0xa1,
  blockDuration: 0x9b,
  discardPadding: 0x75a2,
  referenceBlock: 0xfb,
  cues: 0x1c53bb6b,
  chapters: 0x1043a770,
  tags: 0x1254c367,
  attachments: 0x1941a469,
} as const;

/** The elements a segment holds: one of them ends a cluster of unknown size. */
export const SEGMENT_LEVEL: ReadonlySet<number> = new Set([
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

export interface Element {
  id: number;
  /** Where its data starts. */
  data: number;
  /** Where it ends; null for an element of unknown size. */
  end: number | null;
  /** Set when it was cut short by the end of what holds it (only when asked to take that). */
  cut?: true;
}

/** A variable-length number at `at`: its length, and its value without the length marker. */
export function vint(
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

/**
 * The element at `at`, which must end by `limit`; with `clamp`, one that runs past `limit` is
 * taken as far as it goes and marked `cut`.
 */
export function element(
  reader: VideoReader,
  at: number,
  limit: number,
  clamp = false,
): Element & { next: number } {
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
  if (end > limit) {
    if (!clamp) throw damaged('an element does not fit');
    return { id, data, end: limit, next: limit, cut: true };
  }
  return { id, data, end, next: end };
}

/** The children of the element of known size `parent`, each with its reader. */
export function children(
  reader: VideoReader,
  parent: Element,
  visit: (child: Element) => void,
): void {
  const end = parent.end!;
  for (let at = parent.data; at < end;) {
    const child = element(reader, at, end);
    if (child.end === null) throw damaged('an element of unknown size is where none may be');
    visit(child);
    at = child.end;
  }
}

export function uint(reader: VideoReader, item: Element): number {
  const length = item.end! - item.data;
  if (length > 8) throw damaged('a number is too long');
  let value = 0;
  for (let i = 0; i < length; i++) value = value * 256 + reader.u8(item.data + i);
  if (value > Number.MAX_SAFE_INTEGER) throw damaged('a number is too large');
  return value;
}

/** A signed integer element (two's complement, as long as the element is). */
export function sint(reader: VideoReader, item: Element): number {
  const length = item.end! - item.data;
  if (length > 8) throw damaged('a number is too long');
  if (length === 0) return 0;
  let value = reader.u8(item.data) & 0x80 ? -1 : 0;
  for (let i = 0; i < length; i++) value = value * 256 + reader.u8(item.data + i);
  if (Math.abs(value) > Number.MAX_SAFE_INTEGER) throw damaged('a number is too large');
  return value;
}

export function float(reader: VideoReader, item: Element): number {
  const length = item.end! - item.data;
  if (length === 0) return 0;
  if (length === 4) return reader.f32(item.data);
  if (length === 8) return reader.f64(item.data);
  throw damaged('a number cannot be read');
}

/** The UTF-8 text of an element (a name), at most 256 bytes of it. */
export function name(reader: VideoReader, item: Element): string {
  return decodeUtf8(reader.slice(item.data, Math.min(item.end! - item.data, 256))).trim();
}

export function text(reader: VideoReader, item: Element): string {
  const bytes = reader.slice(item.data, Math.min(item.end! - item.data, 64));
  return String.fromCharCode(...bytes).replace(/\0+$/, '');
}
