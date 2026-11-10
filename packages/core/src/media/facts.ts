/**
 * What a media file says about the picture of a video track, whatever container holds it: the
 * codec, the size, the orientation, the colour, the bit depth and chroma format, the frame rate.
 * These are facts read from the file; whether the application can use them as they are is for
 * `judgeMedia` to say.
 */

import type { SoundCodec } from './sound-codecs.ts';

/** The colour description of a video (ITU-T H.273 code points); null where the file says nothing. */
export interface ColourFacts {
  /** 1 is BT.709, 9 is BT.2020. */
  primaries: number | null;
  /** 1 is BT.709, 16 is PQ (SMPTE ST 2084), 18 is HLG (ARIB STD-B67). */
  transfer: number | null;
  /** 1 is BT.709, 9 is BT.2020 (non-constant luminance). */
  matrix: number | null;
  fullRange: boolean | null;
}

/**
 * How a picture is turned for showing, as the orientation tag of photographs numbers it minus
 * one: 0 as stored, 1 mirrored horizontally, 2 turned 180 degrees, 3 mirrored vertically,
 * 4 transposed (mirrored along the main diagonal), 5 turned 90 degrees clockwise, 6 transverse
 * (mirrored along the other diagonal), 7 turned 90 degrees counter-clockwise. The pictures of
 * 4 to 7 are shown with width and height swapped. These are not the numbers of PixiJS's
 * `groupD8`: `groupD8Of` (orientation.ts) gives the value to draw with.
 */
export type Orientation = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface FrameRateFacts {
  /** Frames per second over the whole video. */
  average: number;
  min: number;
  max: number;
  /** Whether the time between frames varies by more than a rounding of the file's clock. */
  variable: boolean;
}

/** The codecs told apart; every other one is named `other`. */
export type VideoCodecId =
  'h264' | 'hevc' | 'vp8' | 'vp9' | 'av1' | 'prores' | 'dnxhd' | 'mpeg4' | 'mjpeg' | 'other';

export interface VideoFacts {
  codec: VideoCodecId;
  /** The sample entry type (`avc1`) or Matroska codec id (`V_VP9`). */
  codecId: string;
  /** The name shown to the user (`H.264`). */
  codecName: string;
  /** The codec's profile number (H.264 `profile_idc`, HEVC `general_profile_idc`, VP9 and AV1 profile); null when unknown. */
  profile: number | null;
  /** The profile as a name (`High`, `Main 10`); null when unknown. */
  profileName: string | null;
  /** The level as a name (`4.2`); null when unknown. */
  level: string | null;
  /** The size as stored, and the size shown after the orientation is applied. */
  storedWidth: number;
  storedHeight: number;
  width: number;
  height: number;
  orientation: Orientation;
  /** Whether the file asks for a turn the application cannot make (an angle that is not a multiple of 90 degrees, or a scaling). */
  unsupportedTurn: boolean;
  bitDepth: number | null;
  chroma: '4:0:0' | '4:2:0' | '4:2:2' | '4:4:4' | null;
  /** False when the pictures are interlaced; null when the file does not say. */
  progressive: boolean | null;
  colour: ColourFacts | null;
  /** Whether the video is Dolby Vision. */
  dolbyVision: boolean;
  /** Whether the video has transparency. */
  alpha: boolean;
  frameRate: FrameRateFacts | null;
  /** The number of frames; null when the file does not say and counting would read all of it. */
  frames: number | null;
  /** Whether the frames are encrypted. */
  encrypted: boolean;
  /** Whether the frames are packed inside the file (Matroska's content compression), which our reader does not unpack. */
  packed: boolean;
}

/** One sound track of a file. */
export interface SoundFacts {
  /** Which sound track it is, from 0. */
  index: number;
  codec: SoundCodec;
  /** The sample entry type (`mp4a`) or Matroska codec id (`A_AAC`). */
  codecId: string;
  /** The name shown to the user (`AAC LC`). */
  codecName: string;
  /** Whether the codec is read as it is. */
  direct: boolean;
  channels: number | null;
  sampleRate: number | null;
  bitDepth: number | null;
  /** The name the file gives the track; null when it gives none. */
  name: string | null;
  language: string | null;
  encrypted: boolean;
}

/** A still or animated picture. */
export interface ImageFacts {
  /** `png`, `jpeg`, `webp`, `gif`, `heif` or `avif`. */
  format: string;
  /** The size shown, after the orientation is applied. */
  width: number;
  height: number;
  /** Frames of an animation; 1 for a still picture. */
  frames: number;
  /** An image sequence (an animated AVIF or HEIF). */
  sequence: boolean;
  colour: ColourFacts | null;
}

/** What kind of file it is, whatever its name says. */
export type MediaKind = 'video' | 'audio' | 'image' | 'other' | 'unknown';

/** Everything read from the structure of a media file. */
export interface MediaFacts {
  kind: MediaKind;
  /**
   * The container or file format: `mp4`, `m4v`, `mov`, `m4a`, `webm`, `matroska`, `wav`,
   * `mp3`, `ogg`, `flac`, `png`, `jpeg`, `webp`, `gif`, `heif`, `avif`, or the name of
   * another format that is only recognized (`avi`, `flv`, `mpegts`, `asf`, `mxf`, `mpegps`); '' for none.
   */
  container: string;
  fragmented: boolean;
  /** How long it plays, ms; null when the file does not say. */
  durationMs: number | null;
  video: VideoFacts | null;
  sounds: SoundFacts[];
  image: ImageFacts | null;
  /** Why the file cannot be read (damaged, encrypted, cut), a sentence for the user; null when it can. */
  problem: string | null;
}
