/**
 * What a file is and what it holds, read from its structure alone (never from its name): the
 * kind and container by its first bytes, then the facts the container gives (tracks, codecs,
 * size, colour, length). Nothing is decoded, and only the parts that describe the file are read
 * (see `inspectMp4` and `inspectMatroska`), so a file of any size is inspected in the time of a
 * few reads. A file that cannot be read gives facts with a `problem`, not an exception.
 *
 * Plain sound files (WAV, MP3, Ogg, FLAC) and pictures (PNG, JPEG, WebP, GIF) are read by the
 * readers of the application's sound and picture elements, without their limits; pictures of
 * the HEIF family by their boxes. Formats that are only recognized (AVI, FLV, MPEG-TS, ASF, MXF,
 * MPEG program streams) are named and nothing more.
 */

import { assetTypeOfBytes } from '../asset-magic.ts';
import { readGif } from '../images/gif.ts';
import { ImageProblem } from '../images/image-info.ts';
import type { ImageInfo } from '../images/image-info.ts';
import { readJpeg } from '../images/jpeg.ts';
import { readPng } from '../images/png.ts';
import { readWebp } from '../images/webp.ts';
import { AudioProblem, audioBytes } from '../sound/audio-info.ts';
import type { AudioInfo } from '../sound/audio-info.ts';
import { readFlac } from '../sound/flac.ts';
import { readMp3 } from '../sound/mp3.ts';
import { readOgg } from '../sound/ogg.ts';
import { readWav } from '../sound/wav.ts';
import type { ImageFacts, MediaFacts, MediaKind } from './facts.ts';
import { readHeif } from './heif.ts';
import { MEDIA_LIMITS } from './limits.ts';
import { inspectMatroska } from './matroska/inspect.ts';
import { inspectMp4 } from './mp4/inspect.ts';
import { isMp4Family, pictureBrandOf } from './mp4/movie.ts';
import { VideoReader } from './reader.ts';
import type { VideoBytes } from './reader.ts';
import { VideoProblem } from './video-info.ts';

/** The largest picture file read whole to be inspected, bytes. */
const MAX_PICTURE_BYTES = 256 * 1024 * 1024;

/** Bytes at the start of a file that tell what it is (an MPEG transport stream needs three packets). */
const SNIFF_BYTES = 400;

const startsWith = (bytes: Uint8Array, at: number, text: readonly number[]): boolean =>
  text.every((byte, index) => bytes[at + index] === byte);

const ascii = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));

/** The format of a file that is recognized but not read: its name, or null. */
function otherFormat(head: Uint8Array): string | null {
  if (startsWith(head, 0, ascii('RIFF')) && startsWith(head, 8, ascii('AVI '))) return 'avi';
  if (startsWith(head, 0, ascii('FLV')) && head[3] === 1) return 'flv';
  if (startsWith(head, 0, [0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11])) return 'asf';
  if (startsWith(head, 0, [0x06, 0x0e, 0x2b, 0x34, 0x02, 0x05, 0x01, 0x01])) return 'mxf';
  if (startsWith(head, 0, [0x00, 0x00, 0x01, 0xba])) return 'mpegps';
  if (head.length >= 377 && head[0] === 0x47 && head[188] === 0x47 && head[376] === 0x47)
    return 'mpegts';
  if (head.length >= 389 && head[4] === 0x47 && head[196] === 0x47 && head[388] === 0x47) {
    return 'mpegts';
  }
  return null;
}

function facts(kind: MediaKind, container: string, problem: string | null): MediaFacts {
  return {
    kind,
    container,
    fragmented: false,
    durationMs: null,
    video: null,
    sounds: [],
    image: null,
    problem,
  };
}

function soundFile(type: AudioInfo['type'], info: AudioInfo): MediaFacts {
  return {
    ...facts('audio', type, null),
    durationMs: info.durationMs,
    sounds: [
      {
        index: 0,
        // An Ogg file holds Vorbis or Opus, which its reader does not tell.
        codec: type === 'wav' ? 'pcm' : type === 'ogg' ? 'other' : type,
        codecId: type,
        codecName: type === 'ogg' ? 'Ogg' : type.toUpperCase(),
        direct: true,
        channels: info.channels,
        sampleRate: info.sampleRate,
        bitDepth: null,
        name: null,
        language: null,
        encrypted: false,
      },
    ],
  };
}

function pictureFile(format: string, info: ImageInfo): MediaFacts {
  const image: ImageFacts = {
    format,
    width: info.width,
    height: info.height,
    frames: info.frames,
    sequence: false,
    colour: null,
  };
  return { ...facts('image', format, null), image };
}

/** Reads the sound file of `type` with the reader of its kind. */
function readSound(type: AudioInfo['type'], file: VideoBytes): AudioInfo {
  const source = audioBytes(file);
  switch (type) {
    case 'mp3':
      return readMp3(source);
    case 'ogg':
      return readOgg(source);
    case 'wav':
      return readWav(source);
    case 'flac':
      return readFlac(source);
  }
}

/** Reads the picture of `type` (the whole file is read). */
function readPicture(type: 'png' | 'jpeg' | 'webp' | 'gif', file: VideoBytes): ImageInfo {
  if (file.length > MAX_PICTURE_BYTES) {
    throw new ImageProblem(`The picture is larger than ${MAX_PICTURE_BYTES / 1024 / 1024} MB.`);
  }
  const bytes = file.read(0, file.length);
  switch (type) {
    case 'png':
      return readPng(bytes).info;
    case 'jpeg':
      return readJpeg(bytes);
    case 'webp':
      return readWebp(bytes);
    case 'gif':
      return readGif(bytes);
  }
}

/**
 * The facts about the file `source` (its bytes, or a source of them read a part at a time).
 * Bounded in time and memory by the size of the file, whatever it claims.
 */
export function inspectMedia(source: Uint8Array | VideoBytes): MediaFacts {
  const reader = new VideoReader(source, MEDIA_LIMITS.parts);
  const file: VideoBytes =
    source instanceof Uint8Array
      ? { length: source.length, read: (at, count) => source.subarray(at, at + count) }
      : source;
  const head =
    reader.length === 0 ? new Uint8Array(0) : reader.slice(0, Math.min(SNIFF_BYTES, reader.length));
  let kind: MediaKind = 'unknown';
  let container = '';
  try {
    const brand = pictureBrandOf(head);
    if (brand !== null) {
      kind = 'image';
      container = brand === 'avif' || brand === 'avis' ? 'avif' : 'heif';
      const image = readHeif(reader, brand);
      return { ...facts('image', container, null), image };
    }
    if (isMp4Family(head)) {
      kind = 'video';
      container = 'mp4';
      return inspectMp4(reader);
    }
    if (startsWith(head, 0, [0x1a, 0x45, 0xdf, 0xa3])) {
      kind = 'video';
      container = 'matroska';
      return inspectMatroska(reader);
    }
    const type = assetTypeOfBytes(head);
    switch (type) {
      case 'png':
      case 'jpeg':
      case 'webp':
      case 'gif':
        kind = 'image';
        container = type;
        return pictureFile(type, readPicture(type, file));
      case 'mp3':
      case 'ogg':
      case 'wav':
      case 'flac':
        kind = 'audio';
        container = type;
        return soundFile(type, readSound(type, file));
      default:
        break;
    }
    const other = otherFormat(head);
    if (other !== null) return facts('other', other, null);
    return facts('unknown', '', 'This is not a video, sound or picture file that can be read.');
  } catch (error) {
    if (
      error instanceof VideoProblem ||
      error instanceof AudioProblem ||
      error instanceof ImageProblem
    ) {
      return facts(kind, container, error.message);
    }
    throw error;
  }
}
