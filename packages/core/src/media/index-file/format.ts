/**
 * The media index: what a container reader finds in a media file once (where each video frame and
 * each sound packet is, and when it plays), kept in a file of the cache so that a window reads
 * only the part of it, and of the media file, that it uses. A file of hours would otherwise need
 * a table of every frame in memory.
 *
 * An index file is little-endian: a 32-bit length, a JSON header of that many bytes (the facts of
 * the tracks and, for each, the directory of its pages), then the pages. A page holds the
 * records of up to {@link PAGE_FRAMES} consecutive frames (or packets) in decode order, 24 bytes
 * each: the offset in the media file (f64), the size (u32), the presentation time in
 * microseconds (f64), flags (u8) and, for a sound packet, how many samples it decodes to (24 bits).
 *
 * A video's pages are cut only where every frame before the cut is shown before every frame
 * after it, so the pages are in presentation order too: the frame shown at a time is found in
 * the directory first and then within one page, and a frame's place in presentation order is
 * its page's `first` plus its place within the page.
 */

import type { PcmLayout } from '../sound-codecs.ts';

/** The format name a header carries. */
export const MEDIA_INDEX_FORMAT = 'osu-replay-director/media-index';
export const MEDIA_INDEX_VERSION = 4;

/** The most frames or packets in a page. */
export const PAGE_FRAMES = 4096;

/** The bytes of a record. */
export const RECORD_BYTES = 24;

/** The most bytes of a header (a 12 hour recording at 240 frames a second has 2,500 pages). */
export const MAX_HEADER_BYTES = 1024 * 1024;

/** Flags of a record: a key frame; a frame a decoder can start from (for H.264 an IDR picture). */
export const FLAG_KEY = 1;
export const FLAG_START = 2;

/** One page of a track in its directory. */
export interface PageEntry {
  /** The decode index of its first frame. */
  first: number;
  count: number;
  /**
   * The earliest and latest time field in it: for a video the presentation time, µs; for a sound
   * the number of the first decoded sample of its first and its last packet.
   */
  minUs: number;
  maxUs: number;
  /** Where it is, bytes after the end of the header. */
  at: number;
  /**
   * Video only: the decode index of the last frame at or before `first` that a decoder can start
   * from, and of the first one after the page's last frame (the number of frames when there is
   * none). They tell where the decoding of a frame starts and ends when that is not in the page.
   */
  startBefore?: number;
  startAfter?: number;
}

export interface VideoIndexTrack {
  codec: 'h264' | 'vp8' | 'vp9' | 'av1';
  /** WebCodecs' name of the codec. */
  codecString: string;
  /** The codec's configuration record (`avcC`, `av1C`) in base64; null for none. */
  description: string | null;
  /** How many frames an H.264 decoder must hold back (`declareReorderFor`), 0 for none. */
  reorderDepth: number;
  /** The size as coded, and the size shown once the file's turn is applied. */
  codedWidth: number;
  codedHeight: number;
  width: number;
  height: number;
  /** How the file turns the picture (`Orientation` of the media facts). */
  orientation: number;
  /** How long it plays, µs. */
  durationUs: number;
  frames: number;
  pages: PageEntry[];
}

export interface SoundIndexTrack {
  codec: 'aac' | 'mp3' | 'opus' | 'vorbis' | 'flac' | 'pcm';
  /** WebCodecs' name of the codec (`mp4a.40.2`, `opus`, `vorbis`, `flac`, `mp3`); `pcm` for PCM. */
  codecString: string;
  /** The codec's configuration (AAC's `AudioSpecificConfig`, `OpusHead`, Vorbis' headers, FLAC's header) in base64; null for none. */
  description: string | null;
  sampleRate: number;
  channels: number;
  /** The samples the codec's delay puts in front of the sound (AAC's priming by the edit list, Opus' pre-skip): the decoder's first samples, dropped. */
  primingFrames: number;
  /**
   * Where the first sample that is kept (after those) plays on the file's clock, µs: a negative
   * time when the file puts it before the start (the samples before the start are dropped too),
   * a positive one when the sound starts late (silence before it).
   */
  startUs: number;
  /** Where the sound of the last packet ends, in the numbers of the packets' time field. */
  outputFrames: number;
  /** Opus: the time before a window the decoder is started at, µs, as the file asks (0: the codec's default). */
  prerollUs: number;
  /** PCM only. */
  pcm: PcmLayout | null;
  /** Which sound track of the file it is, from 0. */
  index: number;
  /**
   * The packets (for PCM, the chunks) of the track. Their time field is the number of the sample
   * each starts at, counted from the first packet: where the one before it ends, but for a hole
   * (nothing is heard in it) or an overlap (the later packet is heard).
   */
  packets: number;
  pages: PageEntry[];
}

export interface MediaIndexHeader {
  format: typeof MEDIA_INDEX_FORMAT;
  version: typeof MEDIA_INDEX_VERSION;
  /** The library key of the file the index is of. */
  key: string;
  fileBytes: number;
  /** What tells the file apart from another of the same size (a hash of its size and of its start, middle and end). */
  fingerprint: string;
  video: VideoIndexTrack | null;
  sounds: SoundIndexTrack[];
}
