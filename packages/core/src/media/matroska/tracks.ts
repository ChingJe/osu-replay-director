/**
 * The tracks of a Matroska or WebM file (`Tracks/TrackEntry`) and the codec of the video track:
 * its name, WebCodecs string and description.
 */

import {
  av1CodecString,
  avcCodecString,
  vp9FrameProfile,
  vp9LevelOf,
  vp9PrivateCodecString,
} from '../codecs.ts';
import { damaged } from '../reader.ts';
import type { VideoReader } from '../reader.ts';
import { VideoProblem } from '../video-info.ts';
import { matroskaSoundCodec, parseAudioConfig } from '../sound-codecs.ts';
import type { SoundCodecInfo } from '../sound-codecs.ts';
import type { VideoCodec } from '../video-info.ts';
import { ID, children, float, name, text, uint } from './elements.ts';
import type { Element } from './elements.ts';

/** The most bytes a track's codec settings (`CodecPrivate`) may hold. */
const MAX_PRIVATE_BYTES = 64 * 1024;

export interface Track {
  number: number;
  /** 1 for video, 2 for sound. */
  type: number;
  codecId: string;
  codecPrivate: Uint8Array | null;
  /** The time between two frames, ns; 0 when not given. */
  defaultDuration: number;
  width: number;
  height: number;
  /** Whether its frames are compressed or encrypted (`ContentEncodings`). */
  encoded: boolean;
  /** Whether `ContentEncodings` encrypts them. */
  encrypted: boolean;
  /** The name the file gives the track; null for none. */
  name: string | null;
  language: string | null;
  /** Video: 1 when the file says the pictures are interlaced, 2 progressive, 0 nothing. */
  interlaced: number;
  /** Video: whether it has transparency (`AlphaMode`). */
  alpha: boolean;
  /** Video: the colour element's fields (0 or null for a field not given). */
  colour: {
    matrix: number | null;
    transfer: number | null;
    primaries: number | null;
    /** 1 for a limited range, 2 for the full range. */
    range: number | null;
    bitsPerChannel: number | null;
    chromaHorz: number | null;
    chromaVert: number | null;
  } | null;
  /** Video: whether the file maps Dolby Vision's configuration (`dvcC`, `dvvC`) to it. */
  dolbyVision: boolean;
  /** Video: the roll of the projection (degrees, counter-clockwise), the way a file turns its picture. */
  roll: number | null;
  /** How much sound the encoder put in front of the first sample, ns; 0 when not given. */
  codecDelay: number;
  /** How long before a point the decoder must be started to be right there, ns; 0 when not given. */
  seekPreRoll: number;
  /** Sound: the channels, the sample rate (the output rate of HE-AAC) and the bit depth; 0 when not given. */
  channels: number;
  sampleRate: number;
  bitDepth: number;
}

/** The `Colour` element of a video track. */
function readColour(reader: VideoReader, item: Element): NonNullable<Track['colour']> {
  const colour: NonNullable<Track['colour']> = {
    matrix: null,
    transfer: null,
    primaries: null,
    range: null,
    bitsPerChannel: null,
    chromaHorz: null,
    chromaVert: null,
  };
  children(reader, item, (field) => {
    switch (field.id) {
      case ID.matrixCoefficients:
        colour.matrix = uint(reader, field);
        break;
      case ID.transferCharacteristics:
        colour.transfer = uint(reader, field);
        break;
      case ID.primaries:
        colour.primaries = uint(reader, field);
        break;
      case ID.range:
        colour.range = uint(reader, field);
        break;
      case ID.bitsPerChannel:
        colour.bitsPerChannel = uint(reader, field);
        break;
      case ID.chromaSubsamplingHorz:
        colour.chromaHorz = uint(reader, field);
        break;
      case ID.chromaSubsamplingVert:
        colour.chromaVert = uint(reader, field);
        break;
    }
  });
  return colour;
}

/**
 * The track entry `entry`. What only the inspection of a file needs (names, the sound's numbers,
 * colour, projection, content encodings, Dolby Vision) is read when `extended` is set, and then
 * an odd one never fails the file; the reader behind Add file reads what it always did.
 */
export function readTrack(reader: VideoReader, entry: Element, extended: boolean): Track {
  const optional = (read: () => void): void => {
    if (!extended) return;
    try {
      read();
    } catch (error) {
      if (!(error instanceof VideoProblem)) throw error;
    }
  };
  const track: Track = {
    number: 0,
    type: 0,
    codecId: '',
    codecPrivate: null,
    defaultDuration: 0,
    width: 0,
    height: 0,
    encoded: false,
    encrypted: false,
    interlaced: 0,
    alpha: false,
    colour: null,
    roll: null,
    dolbyVision: false,
    name: null,
    language: null,
    codecDelay: 0,
    seekPreRoll: 0,
    channels: 0,
    sampleRate: 0,
    bitDepth: 0,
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
      case ID.codecDelay:
        optional(() => {
          track.codecDelay = uint(reader, item);
        });
        break;
      case ID.seekPreRoll:
        optional(() => {
          track.seekPreRoll = uint(reader, item);
        });
        break;
      case ID.contentEncodings:
        track.encoded = true;
        optional(() =>
          children(reader, item, (encoding) => {
            if (encoding.id !== ID.contentEncoding) return;
            children(reader, encoding, (field) => {
              if (field.id === ID.contentEncryption) track.encrypted = true;
              else if (field.id === ID.contentEncodingType && uint(reader, field) === 1) {
                track.encrypted = true;
              }
            });
          }),
        );
        break;
      case ID.blockAdditionMapping:
        optional(() =>
          children(reader, item, (field) => {
            // The type is a four-character code: dvcC or dvvC.
            if (field.id === ID.blockAddIdType) {
              const type = uint(reader, field);
              if (type === 0x64766343 || type === 0x64767643) track.dolbyVision = true;
            }
          }),
        );
        break;
      case ID.trackName:
        optional(() => {
          track.name = name(reader, item) || null;
        });
        break;
      case ID.language:
        optional(() => {
          track.language = text(reader, item) || null;
        });
        break;
      case ID.audio:
        // Each number on its own: an odd one costs only itself.
        if (extended) {
          children(reader, item, (field) => {
            optional(() => {
              if (field.id === ID.channels) track.channels = uint(reader, field);
              else if (field.id === ID.bitDepth) track.bitDepth = uint(reader, field);
              else if (field.id === ID.samplingFrequency && track.sampleRate === 0) {
                track.sampleRate = float(reader, field);
              } else if (field.id === ID.outputSamplingFrequency) {
                track.sampleRate = float(reader, field);
              }
            });
          });
        }
        break;
      case ID.video:
        children(reader, item, (field) => {
          if (field.id === ID.pixelWidth) track.width = uint(reader, field);
          else if (field.id === ID.pixelHeight) track.height = uint(reader, field);
          else {
            optional(() => {
              if (field.id === ID.flagInterlaced) track.interlaced = uint(reader, field);
              else if (field.id === ID.alphaMode) track.alpha = uint(reader, field) === 1;
              else if (field.id === ID.colour) track.colour = readColour(reader, field);
              else if (field.id === ID.projection) {
                children(reader, field, (part) => {
                  if (part.id === ID.projectionPoseRoll) track.roll = float(reader, part);
                });
              }
            });
          }
        });
        break;
    }
  });
  return track;
}

/** The codec of the video track: its name, WebCodecs string and description. */
export function videoCodec(
  track: Track,
  firstFrame: Uint8Array | null,
  extended: boolean,
): { codec: VideoCodec; codecString: string; description: Uint8Array | null } {
  switch (track.codecId) {
    case 'V_MPEG4/ISO/AVC': {
      if (!extended) break;
      if (track.codecPrivate === null) throw damaged('its H.264 settings are missing');
      return {
        codec: 'h264',
        codecString: avcCodecString(track.codecPrivate),
        description: track.codecPrivate,
      };
    }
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
      break;
  }
  throw new VideoProblem(
    `The video's codec (${track.codecId || 'unknown'}) is not supported: use VP8, VP9 or AV1 in WebM.`,
  );
}

export interface MatroskaSound {
  number: number;
  info: SoundCodecInfo;
  codecId: string;
  channels: number | null;
  sampleRate: number | null;
  bitDepth: number | null;
  name: string | null;
  language: string | null;
  encrypted: boolean;
}

/** The description of the sound track `track`. */
export function describeSound(track: Track): MatroskaSound {
  const info = matroskaSoundCodec(track.codecId, track.codecPrivate);
  const config =
    info.codec === 'aac' && track.codecPrivate !== null
      ? parseAudioConfig(track.codecPrivate)
      : null;
  return {
    number: track.number,
    info,
    codecId: track.codecId,
    channels: track.channels > 0 ? track.channels : (config?.channels ?? null),
    sampleRate: track.sampleRate > 0 ? track.sampleRate : (config?.sampleRate ?? null),
    bitDepth: info.codec === 'pcm' && track.bitDepth > 0 ? track.bitDepth : null,
    name: track.name,
    language: track.language,
    encrypted: track.encrypted,
  };
}
