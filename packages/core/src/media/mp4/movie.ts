/**
 * The structure of an MP4 family file (MP4, M4V, M4A, QuickTime MOV) before any sample table is
 * read: how it starts, which brand it is, whether it is fragmented, and its tracks. The video
 * track is the first one of the `vide` handler and the sound tracks are all those of the `soun`
 * handler; every other track (timecode, subtitles, chapters) is passed over.
 *
 * A QuickTime file may have no `ftyp` box and start with `moov`, `mdat`, `wide`, `free` or
 * `skip`. The last box of a file cut short (a recording that was interrupted) is taken as far as
 * the file goes.
 */

import { damaged } from '../reader.ts';
import type { VideoReader } from '../reader.ts';
import { VideoProblem } from '../video-info.ts';
import { boxes, child } from './boxes.ts';
import type { Box } from './boxes.ts';
import { trackHead } from './describe.ts';
import type { TrackHead } from './describe.ts';
import { soundEntry } from './sound.ts';
import type { Mp4Sound } from './sound.ts';

/** Which kind of file the brand and tracks say: the family decides the type the library keeps. */
export type Mp4Family = 'mp4' | 'm4v' | 'mov' | 'm4a';

/** What a file starting with one of these boxes may be (QuickTime wrote no `ftyp` before 2001). */
const QUICKTIME_START: ReadonlySet<string> = new Set(['moov', 'mdat', 'wide', 'free', 'skip']);

/** The major brands of still pictures (HEIF, AVIF), which are not movies. */
const PICTURE_BRANDS: ReadonlySet<string> = new Set([
  'heic',
  'heix',
  'heim',
  'heis',
  'hevc',
  'hevx',
  'hevm',
  'hevs',
  'mif1',
  'msf1',
  'avif',
  'avis',
]);

export interface Mp4Track {
  head: TrackHead;
  trak: Box;
}

export interface Mp4Movie {
  /** The family by the file's brand; `m4a` is only decided once the tracks are known. */
  family: Mp4Family;
  /** The major brand, `''` when the file has no `ftyp`. */
  brand: string;
  fragmented: boolean;
  /** The top-level boxes. */
  top: readonly Box[];
  moov: Box;
  /** The movie's timescale (`mvhd`). */
  timescale: number;
  video: Mp4Track | null;
  sounds: readonly Mp4Track[];
}

/** The family a major brand names. */
function familyOf(brand: string): Mp4Family {
  if (brand === 'qt  ') return 'mov';
  if (brand === 'M4V ' || brand === 'M4VH' || brand === 'M4VP') return 'm4v';
  if (brand === 'M4A ' || brand === 'M4B ' || brand === 'M4P ') return 'm4a';
  return 'mp4';
}

/** The major brand of a still picture (HEIF, AVIF) that a file starting with `head` has; null for any other file. */
export function pictureBrandOf(head: Uint8Array): string | null {
  if (head.length < 12 || String.fromCharCode(...head.subarray(4, 8)) !== 'ftyp') return null;
  const brand = String.fromCharCode(...head.subarray(8, 12));
  return PICTURE_BRANDS.has(brand) ? brand : null;
}

/** @internal Used by the media inspection, which the server runs next. */
/** Whether the file starting with `head` (at least its first 12 bytes) is an MP4 family file. */
export function isMp4Family(head: Uint8Array): boolean {
  if (head.length < 8) return false;
  const type = String.fromCharCode(...head.subarray(4, 8));
  if (type === 'ftyp') return pictureBrandOf(head) === null;
  return QUICKTIME_START.has(type);
}

/**
 * Opens the MP4 family file of `reader`. `extended` takes what the application's video elements
 * do not yet: QuickTime files without `ftyp`, fragmented files and files cut short.
 */
export function openMp4(reader: VideoReader, extended: boolean): Mp4Movie {
  const top = boxes(reader, 0, reader.length, extended);
  const first = top[0]?.type;
  if (first !== 'ftyp' && !(extended && first !== undefined && QUICKTIME_START.has(first))) {
    throw damaged('it does not start with ftyp');
  }
  const ftyp = first === 'ftyp' ? top[0]! : null;
  const brand = ftyp !== null && ftyp.end - ftyp.body >= 4 ? reader.fourCC(ftyp.body) : '';
  if (extended && PICTURE_BRANDS.has(brand))
    throw new VideoProblem('The file is a picture, not a movie.');
  const moofs = top.some((box) => box.type === 'moof');
  if (!extended && moofs) throw fragmentedFile();
  const moovs = top.filter((box) => box.type === 'moov');
  if (moovs.length !== 1) {
    throw damaged(moovs.length === 0 ? 'it has no moov box' : 'it has two moov boxes');
  }
  const moov = moovs[0]!;
  const inMoov = boxes(reader, moov.body, moov.end);
  const fragmented = inMoov.some((box) => box.type === 'mvex') || moofs;
  if (!extended && fragmented) throw fragmentedFile();
  const mvhd = inMoov.find((box) => box.type === 'mvhd');
  const timescale =
    mvhd === undefined ? 0 : reader.u32(mvhd.body + (reader.u8(mvhd.body) === 1 ? 20 : 12));
  let video: Mp4Track | null = null;
  const sounds: Mp4Track[] = [];
  for (const trak of inMoov.filter((box) => box.type === 'trak')) {
    const handler = trackHandler(reader, trak);
    // The application's own readers parse every track, as they always did.
    if (!extended || handler === 'vide' || handler === 'soun') {
      const head = trackHead(reader, trak, timescale);
      if (head.entry === null) continue;
      if (head.handler === 'vide') video ??= { head, trak };
      else if (head.handler === 'soun') sounds.push({ head, trak });
    }
  }
  let family = familyOf(brand);
  if (ftyp === null) family = 'mov';
  if (video === null && sounds.length > 0) family = 'm4a';
  return { family, brand, fragmented, top, moov, timescale, video, sounds };
}

/** The refusal of the application's video elements for a fragmented file. */
function fragmentedFile(): VideoProblem {
  return new VideoProblem('Fragmented MP4 files are not supported: save the video as a plain MP4.');
}

/** The handler type of `trak` (`vide`, `soun`, `tmcd`, `text`…) from its `mdia/hdlr`. */
function trackHandler(reader: VideoReader, trak: Box): string | null {
  const mdia = child(reader, trak, 'mdia');
  const hdlr = mdia === null ? null : child(reader, mdia, 'hdlr');
  return hdlr === null || hdlr.end - hdlr.body < 12 ? null : reader.fourCC(hdlr.body + 8);
}

/** @internal Used by the media inspection, which the server runs next. */
/** The sound tracks of `movie`, described. */
export function mp4Sounds(reader: VideoReader, movie: Mp4Movie): Mp4Sound[] {
  return movie.sounds.map((track) => soundEntry(reader, track.head.entry!, track.head.name));
}
