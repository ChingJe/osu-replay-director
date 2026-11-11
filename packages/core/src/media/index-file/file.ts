/**
 * Writing a media index file (see `format.ts`) and reading its header, and finding the frame a
 * video shows at a time from the directory of a track's pages and one page.
 */

import { decodeUtf8, encodeUtf8 } from '../utf8.ts';
import { TIME_SLACK_US } from '../video-info.ts';
import { MAX_HEADER_BYTES, MEDIA_INDEX_FORMAT, MEDIA_INDEX_VERSION } from './format.ts';
import type { MediaIndexHeader, PageEntry, SoundIndexTrack, VideoIndexTrack } from './format.ts';
import { pageRecords } from './pages.ts';
import type { Paged, RecordTable, VideoPage } from './pages.ts';

/** What describes a track besides its pages: the pages are cut from `table` when it is written. */
type Described<T extends { pages: PageEntry[] }, Counted extends string> = Omit<
  T,
  'pages' | Counted
> & { table: RecordTable };

export interface IndexSource {
  key: string;
  fileBytes: number;
  fingerprint: string;
  video: Described<VideoIndexTrack, 'frames'> | null;
  sounds: Described<SoundIndexTrack, 'packets'>[];
}

/** The bytes of the index file of `source`, in parts to be written one after the other. */
export function writeMediaIndex(source: IndexSource): Uint8Array[] {
  const pagedVideo = source.video === null ? null : pageRecords(source.video.table, true);
  const pagedSounds = source.sounds.map((sound) => pageRecords(sound.table, false));
  // The pages follow one another in the order of the tracks: each track's entries count from its
  // own first page, so they are moved on by the pages before.
  let before = 0;
  const all: Paged[] = pagedVideo === null ? pagedSounds : [pagedVideo, ...pagedSounds];
  for (const paged of all) {
    for (const entry of paged.entries) entry.at += before;
    before += paged.data.reduce((sum, part) => sum + part.length, 0);
  }
  let video: VideoIndexTrack | null = null;
  if (source.video !== null && pagedVideo !== null) {
    const { table, ...facts } = source.video;
    video = { ...facts, frames: table.sizes.length, pages: pagedVideo.entries };
  }
  const sounds: SoundIndexTrack[] = source.sounds.map((sound, index) => {
    const { table, ...facts } = sound;
    return { ...facts, packets: table.sizes.length, pages: pagedSounds[index]!.entries };
  });
  const header: MediaIndexHeader = {
    format: MEDIA_INDEX_FORMAT,
    version: MEDIA_INDEX_VERSION,
    key: source.key,
    fileBytes: source.fileBytes,
    fingerprint: source.fingerprint,
    video,
    sounds,
  };
  const json = encodeUtf8(JSON.stringify(header));
  if (json.length > MAX_HEADER_BYTES) throw new Error('The media index header is too large.');
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, json.length, true);
  return [length, json, ...all.flatMap((paged) => paged.data)];
}

/**
 * The bytes of a header, from the first four bytes of an index file; throws when they are not one's.
 * @internal Used by the page, which reads media indexes by range, in the next change.
 */
export function headerLength(first: Uint8Array): number {
  if (first.length < 4) throw new Error('The media index is cut.');
  const length = new DataView(first.buffer, first.byteOffset, 4).getUint32(0, true);
  if (length < 2 || length > MAX_HEADER_BYTES) throw new Error('This is not a media index.');
  return length;
}

const isPage = (value: unknown): value is PageEntry => {
  const page = value as PageEntry;
  return (
    typeof page === 'object' &&
    page !== null &&
    Number.isSafeInteger(page.first) &&
    Number.isSafeInteger(page.count) &&
    page.count > 0 &&
    Number.isSafeInteger(page.at) &&
    page.at >= 0 &&
    Number.isFinite(page.minUs) &&
    Number.isFinite(page.maxUs)
  );
};

/**
 * The header in `json`; throws when it is not a header of this version.
 * @internal Used by the page, which reads media indexes by range, in the next change.
 */
export function parseHeader(json: Uint8Array): MediaIndexHeader {
  const header = JSON.parse(decodeUtf8(json)) as MediaIndexHeader;
  if (header.format !== MEDIA_INDEX_FORMAT) throw new Error('This is not a media index.');
  if (header.version !== MEDIA_INDEX_VERSION)
    throw new Error('This media index is of another version.');
  const tracks = [...(header.video === null ? [] : [header.video]), ...header.sounds];
  for (const track of tracks) {
    if (!Array.isArray(track.pages) || !track.pages.every(isPage)) {
      throw new Error('The media index has a damaged page directory.');
    }
  }
  return header;
}

/** Where, and for what time, a video shows its frame: see {@link frameLocation}. */
export interface FrameLocation {
  /** The page whose frames the frame is among. */
  page: number;
  /** The time looked for, µs, with the slack that makes a time at a frame's start show it. */
  atUs: number;
}

/**
 * Where the frame a video shows `time` ms after it began is: the page that holds it and the time
 * to look for in it (`frameInPage`). The page is the last whose earliest frame is at or before
 * the time; the first page when none is. Looping, the time wraps by the video's duration, as
 * `videoFrameAt` does.
 * @internal Used by the page, which reads media indexes by range, in the next change.
 */
export function frameLocation(
  track: Pick<VideoIndexTrack, 'pages' | 'durationUs'>,
  loop: boolean,
  time: number,
): FrameLocation {
  let atUs = time > 0 ? time * 1000 : 0;
  if (loop && track.durationUs > 0 && atUs >= track.durationUs) atUs %= track.durationUs;
  atUs += TIME_SLACK_US;
  const { pages } = track;
  let low = 0;
  let high = pages.length - 1;
  if (pages[0]!.minUs > atUs) return { page: 0, atUs };
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (pages[middle]!.minUs <= atUs) low = middle;
    else high = middle - 1;
  }
  return { page: low, atUs };
}

/**
 * The place in presentation order, within `page`, of the frame shown at `atUs` (see
 * `frameLocation`): the last frame at or before it; the first when it is before them all.
 * @internal Used by the page, which reads media indexes by range, in the next change.
 */
export function frameInPage(page: Pick<VideoPage, 'presented'>, atUs: number): number {
  const { presented } = page;
  let low = 0;
  let high = presented.length - 1;
  if (presented[0]! > atUs) return 0;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (presented[middle]! <= atUs) low = middle;
    else high = middle - 1;
  }
  return low;
}
