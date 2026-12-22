/**
 * The pages of a media index (see `format.ts`): cutting a track's records into pages, writing
 * them, and parsing a page back, for video (with the order the frames are shown in) and for
 * sound.
 */

import { FLAG_START, PAGE_FRAMES, RECORD_BYTES } from './format.ts';
import type { PageEntry } from './format.ts';

/** The records of a track in decode order, as a container reader finds them. */
export interface RecordTable {
  offsets: ArrayLike<number>;
  sizes: ArrayLike<number>;
  /** Presentation times, µs. */
  times: ArrayLike<number>;
  /** Sound packets only: the samples each decodes to (not given for PCM, whose size says it). */
  samples?: ArrayLike<number>;
  /** `FLAG_KEY` and `FLAG_START` for each record. */
  flags: Uint8Array;
}

/** The most samples a record can say. */
const MAX_SAMPLES = 2 ** 24 - 1;

/** The records of `table` from `first` to `end` as the bytes of a page. */
function writePage(table: RecordTable, first: number, end: number): Uint8Array {
  const bytes = new Uint8Array((end - first) * RECORD_BYTES);
  const view = new DataView(bytes.buffer);
  for (let i = first; i < end; i++) {
    const at = (i - first) * RECORD_BYTES;
    view.setFloat64(at, table.offsets[i]!, true);
    view.setUint32(at + 8, table.sizes[i]!, true);
    view.setFloat64(at + 12, table.times[i]!, true);
    // The flags in the low 8 bits, the samples in the 24 above them.
    const samples = Math.min(table.samples?.[i] ?? 0, MAX_SAMPLES);
    view.setUint32(at + 20, samples * 256 + table.flags[i]!, true);
  }
  return bytes;
}

/**
 * Where the pages of a video begin: every frame before a cut is shown before every frame after
 * it (a page boundary elsewhere would make the pages overlap in presentation time). Pages hold up
 * to `PAGE_FRAMES` frames, so a boundary is the last such cut within that many frames of the
 * page's start, or when there is none the first one after.
 */
function videoBreaks(times: ArrayLike<number>): number[] {
  const count = times.length;
  // The latest time before each frame, and the earliest from it on.
  const before = new Float64Array(count);
  let latest = -Infinity;
  for (let i = 0; i < count; i++) {
    before[i] = latest;
    latest = Math.max(latest, times[i]!);
  }
  const after = new Float64Array(count);
  let earliest = Infinity;
  for (let i = count - 1; i >= 0; i--) {
    earliest = Math.min(earliest, times[i]!);
    after[i] = earliest;
  }
  const breaks = [0];
  let first = 0;
  while (first < count) {
    let cut = -1;
    const far = Math.min(count, first + PAGE_FRAMES);
    for (let i = far; i > first; i--) {
      if (i === count || before[i]! < after[i]!) {
        cut = i;
        break;
      }
    }
    if (cut < 0) {
      cut = far;
      while (cut < count && !(before[cut]! < after[cut]!)) cut++;
    }
    breaks.push(cut);
    first = cut;
  }
  return breaks;
}

/** Where the pages of `count` packets begin: every `PAGE_FRAMES`. */
function evenBreaks(count: number): number[] {
  const breaks = [];
  for (let at = 0; at < count; at += PAGE_FRAMES) breaks.push(at);
  breaks.push(count);
  return breaks;
}

/** The pages of one track: their directory (`at` counted from the first page) and bytes. */
export interface Paged {
  entries: PageEntry[];
  data: Uint8Array[];
}

/** Cuts `table` into pages; a video's records are cut where the pages stay apart in time. */
export function pageRecords(table: RecordTable, video: boolean): Paged {
  const count = table.sizes.length;
  const breaks = video ? videoBreaks(table.times) : evenBreaks(count);
  // For a video: the frames a decoder can start from, before and after each page.
  const lastStart = new Int32Array(video ? count : 0);
  const nextStart = new Int32Array(video ? count + 1 : 0);
  if (video) {
    let last = 0;
    for (let i = 0; i < count; i++) {
      if (table.flags[i]! & FLAG_START) last = i;
      lastStart[i] = last;
    }
    nextStart[count] = count;
    for (let i = count - 1; i >= 0; i--) {
      nextStart[i] = table.flags[i]! & FLAG_START ? i : nextStart[i + 1]!;
    }
  }
  const entries: PageEntry[] = [];
  const data: Uint8Array[] = [];
  let at = 0;
  for (let p = 0; p + 1 < breaks.length; p++) {
    const first = breaks[p]!;
    const end = breaks[p + 1]!;
    // The cuts only move forward; an empty page would be a fault in them, not something to skip.
    if (end <= first) throw new Error('A page of the media index would be empty.');
    let minUs = Infinity;
    let maxUs = -Infinity;
    for (let i = first; i < end; i++) {
      minUs = Math.min(minUs, table.times[i]!);
      maxUs = Math.max(maxUs, table.times[i]!);
    }
    const bytes = writePage(table, first, end);
    entries.push({
      first,
      count: end - first,
      minUs,
      maxUs,
      at,
      ...(video ? { startBefore: lastStart[first]!, startAfter: nextStart[end]! } : {}),
    });
    data.push(bytes);
    at += bytes.length;
  }
  return { entries, data };
}

/** The records of a page. */
export interface RecordPage {
  /** The decode index of the first record. */
  first: number;
  count: number;
  offsets: Float64Array;
  sizes: Uint32Array;
  times: Float64Array;
  /** The samples a sound packet decodes to, 0 where the table did not say. */
  samples: Uint32Array;
  flags: Uint8Array;
}

/**
 * Parses the bytes of the page `entry`; throws when they are not the page's.
 */
export function parseRecords(bytes: Uint8Array, entry: PageEntry): RecordPage {
  if (bytes.length !== entry.count * RECORD_BYTES) throw new Error('A media index page is cut.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const page: RecordPage = {
    first: entry.first,
    count: entry.count,
    offsets: new Float64Array(entry.count),
    sizes: new Uint32Array(entry.count),
    times: new Float64Array(entry.count),
    samples: new Uint32Array(entry.count),
    flags: new Uint8Array(entry.count),
  };
  for (let i = 0; i < entry.count; i++) {
    const at = i * RECORD_BYTES;
    page.offsets[i] = view.getFloat64(at, true);
    page.sizes[i] = view.getUint32(at + 8, true);
    page.times[i] = view.getFloat64(at + 12, true);
    const packed = view.getUint32(at + 20, true);
    page.flags[i] = packed & 0xff;
    page.samples[i] = packed >>> 8;
  }
  return page;
}

/** A page of a video with the order its frames are shown in. */
export interface VideoPage extends RecordPage {
  /** By place in presentation order within the page: the frame's place in decode order within the page. */
  order: Uint32Array;
  /** By place in decode order within the page: the frame's place in presentation order. */
  rank: Uint32Array;
  /** The presentation times in presentation order, µs. */
  presented: Float64Array;
}

/**
 * `page` with its frames put in presentation order (equal times stay in decode order).
 */
export function videoPageOf(page: RecordPage): VideoPage {
  const { count, times } = page;
  const order = Uint32Array.from({ length: count }, (_, index) => index).sort(
    (a, b) => times[a]! - times[b]! || a - b,
  );
  const rank = new Uint32Array(count);
  order.forEach((sample, place) => {
    rank[sample] = place;
  });
  return { ...page, order, rank, presented: Float64Array.from(order, (index) => times[index]!) };
}
