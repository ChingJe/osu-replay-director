/**
 * The tracks of a Matroska or WebM file (`Tracks/TrackEntry`) and the codec of the video track:
 * its name, WebCodecs string and description.
 */

import { av1CodecString, vp9FrameProfile, vp9LevelOf, vp9PrivateCodecString } from '../codecs.ts';
import { damaged } from '../reader.ts';
import type { VideoReader } from '../reader.ts';
import { VideoProblem } from '../video-info.ts';
import type { VideoCodec } from '../video-info.ts';
import { ID, children, text, uint } from './elements.ts';
import type { Element } from './elements.ts';

/** The most bytes a track's codec settings (`CodecPrivate`) may hold. */
const MAX_PRIVATE_BYTES = 64 * 1024;

export interface Track {
  number: number;
  type: number;
  codecId: string;
  codecPrivate: Uint8Array | null;
  defaultDuration: number;
  width: number;
  height: number;
  encoded: boolean;
}

export function readTrack(reader: VideoReader, entry: Element): Track {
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

/** The codec of the video track: its name, WebCodecs string and description. */
export function videoCodec(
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
