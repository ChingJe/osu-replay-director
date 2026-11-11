/**
 * The facts about a video track of a Matroska or WebM file: the codec and the settings in its
 * `CodecPrivate`, the `Colour` element, interlacing, transparency, and how the file turns the
 * picture (the roll of the projection). The frame rate and the number of frames come from the
 * clusters, which the caller has read.
 */

import { av1Details, avcDetails, hevcDetails, vp9Details } from '../codec-facts.ts';
import type { CodecDetails } from '../codec-facts.ts';
import { vp9FrameProfile, vp9PrivateCodecString } from '../codecs.ts';
import type { FrameRateFacts, Orientation, VideoCodecId, VideoFacts } from '../facts.ts';
import { swapsSides } from '../orientation.ts';
import type { Track } from './tracks.ts';

/** The codec a Matroska codec id names, and the name shown. */
function codecOfId(id: string): { codec: VideoCodecId; name: string } {
  switch (id) {
    case 'V_MPEG4/ISO/AVC':
      return { codec: 'h264', name: 'H.264' };
    case 'V_MPEGH/ISO/HEVC':
      return { codec: 'hevc', name: 'HEVC' };
    case 'V_VP8':
      return { codec: 'vp8', name: 'VP8' };
    case 'V_VP9':
      return { codec: 'vp9', name: 'VP9' };
    case 'V_AV1':
      return { codec: 'av1', name: 'AV1' };
    case 'V_PRORES':
      return { codec: 'prores', name: 'ProRes' };
    default:
      if (id.startsWith('V_MPEG4/ISO/') || id.startsWith('V_MPEG4/MS/')) {
        return { codec: 'mpeg4', name: 'MPEG-4 Part 2' };
      }
      return { codec: 'other', name: id.replace(/^V_/, '') || 'unknown' };
  }
}

/** The orientation a roll of the projection (degrees counter-clockwise) asks for; null for another angle. */
export function orientationOfRoll(roll: number | null): Orientation | null {
  if (roll === null) return 0;
  const turn = (((Math.round(roll * 100) / 100) % 360) + 360) % 360;
  if (turn === 0) return 0;
  // Turned counter-clockwise by `turn` degrees.
  if (turn === 90) return 7;
  if (turn === 180) return 2;
  if (turn === 270) return 5;
  return null;
}

/** The chroma format that `ChromaSubsampling` gives, or null. */
function chromaOfSubsampling(
  horz: number | null,
  vert: number | null,
): NonNullable<VideoFacts['chroma']> | null {
  if (horz === 1 && vert === 1) return '4:2:0';
  if (horz === 1 && vert === 0) return '4:2:2';
  if (horz === 0 && vert === 0) return '4:4:4';
  return null;
}

/** The details of the codec record of `track`; null when it has none that tells more. */
function recordDetails(
  track: Track,
  codec: VideoCodecId,
  firstFrame: Uint8Array | null,
): CodecDetails | null {
  const record = track.codecPrivate;
  switch (codec) {
    case 'h264':
      return record === null ? null : avcDetails(record);
    case 'hevc':
      return record === null ? null : hevcDetails(record);
    case 'av1':
      return record === null ? null : av1Details(record);
    case 'vp9': {
      const frame = firstFrame === null ? null : vp9FrameProfile(firstFrame);
      const text = vp9PrivateCodecString(record ?? new Uint8Array(0), {
        profile: frame?.profile ?? 0,
        level: 31,
        bitDepth: frame?.bitDepth ?? 8,
      });
      const [profile, level, bitDepth] = text.slice(5).split('.').map(Number) as [
        number,
        number,
        number,
      ];
      // The private data seldom gives a level: none is shown.
      return {
        ...vp9Details({ profile, level, bitDepth, chroma: null, colour: null }),
        level: null,
      };
    }
    case 'vp8':
      return {
        profile: null,
        profileName: null,
        level: null,
        bitDepth: 8,
        chroma: '4:2:0',
        progressive: null,
        colour: null,
      };
    default:
      return null;
  }
}

/** The facts about the video `track`; `firstFrame` is the start of its first frame, `frames` and `frameRate` what the clusters gave. */
export function matroskaVideoFacts(
  track: Track,
  firstFrame: Uint8Array | null,
  frames: number | null,
  frameRate: FrameRateFacts | null,
): VideoFacts {
  const { codec, name } = codecOfId(track.codecId);
  const details = recordDetails(track, codec, firstFrame);
  const colour = track.colour;
  const turned = orientationOfRoll(track.roll);
  const orientation = turned ?? 0;
  const fromElement =
    colour === null ||
    (colour.primaries === null && colour.transfer === null && colour.matrix === null)
      ? null
      : {
          primaries: colour.primaries,
          transfer: colour.transfer,
          matrix: colour.matrix,
          fullRange: colour.range === 2 ? true : colour.range === 1 ? false : null,
        };
  return {
    codec,
    codecId: track.codecId,
    codecName: name,
    profile: details?.profile ?? null,
    profileName: details?.profileName ?? null,
    level: details?.level ?? null,
    storedWidth: track.width,
    storedHeight: track.height,
    width: swapsSides(orientation) ? track.height : track.width,
    height: swapsSides(orientation) ? track.width : track.height,
    orientation,
    unsupportedTurn: turned === null,
    // What the colour element states outranks what a codec record implies.
    bitDepth: (colour?.bitsPerChannel ? colour.bitsPerChannel : null) ?? details?.bitDepth ?? null,
    chroma:
      chromaOfSubsampling(colour?.chromaHorz ?? null, colour?.chromaVert ?? null) ??
      details?.chroma ??
      null,
    progressive:
      track.interlaced === 1
        ? false
        : track.interlaced === 2
          ? true
          : (details?.progressive ?? null),
    colour: fromElement ?? details?.colour ?? null,
    dolbyVision: track.dolbyVision,
    alpha: track.alpha,
    frameRate,
    frames,
    encrypted: track.encrypted,
    packed: track.encoded && !track.encrypted,
  };
}
