/**
 * A media file of the library as a window reads it: its index (`ord://media-index/<key>`, made
 * by the main process; see core's `media/index-file/format.ts`) for where every frame and sound
 * packet is and when it plays, and its bytes (`ord://asset/<key>`) a block at a time. Both are
 * fetched by byte range, so a window holds only the index pages and the blocks it uses, however
 * long the file is.
 *
 * The index pages are kept (the least recently used go past {@link INDEX_PAGES} for each file).
 * A frame's page is found in the directory first, so `frameAt` answers at once when the page is
 * kept, and `warm` fetches it when it is not.
 */

import {
  FLAG_START,
  RECORD_BYTES,
  frameInPage,
  frameLocation,
  headerLength,
  parseHeader,
  parseRecords,
  videoPageOf,
} from '@ord/core';
import type { MediaIndexHeader, PageEntry, RecordPage, VideoPage } from '@ord/core';
import { ByteBlocks } from './byte-blocks.ts';
import type { FedSample, FrameSource } from './track-decoder.ts';

/** The most index pages kept for a file. */
export const INDEX_PAGES = 64;

/** The bytes of the index asked for first, which holds the header of almost every file. */
const FIRST_READ_BYTES = 64 * 1024;

/** Reads parts of one file; resolves to fewer bytes at its end, and to null when there is no such file. */
export type FileReader = (at: number, count: number) => Promise<Uint8Array | null>;

/** Where a window reads files from: the index and the bytes of the file `key`. */
export interface MediaSource {
  index(key: string): FileReader;
  bytes(key: string): FileReader;
}

/** A `FileReader` of `url` by `Range` requests. */
function rangeReader(url: string): FileReader {
  return async (at, count) => {
    const response = await fetch(url, { headers: { Range: `bytes=${at}-${at + count - 1}` } });
    if (response.status === 404) return null;
    // A file the library has that cannot be indexed: the answer says why.
    if (response.status === 422) throw new Error(await response.text());
    if (response.status === 416) return new Uint8Array(0);
    if (!response.ok) throw new Error(`HTTP ${response.status} for a file of the library`);
    return new Uint8Array(await response.arrayBuffer());
  };
}

/** The browser's: `ord://` URLs. */
export const BROWSER_MEDIA_SOURCE: MediaSource = {
  index: (key) => rangeReader(`ord://media-index/${key}`),
  bytes: (key) => rangeReader(`ord://asset/${key}`),
};

/** Index pages of a track, by their place in the directory. */
class PageCache<T> {
  private readonly pages = new Map<number, T>();
  private readonly loading = new Map<number, Promise<T>>();

  peek(index: number): T | undefined {
    const page = this.pages.get(index);
    if (page === undefined) return undefined;
    this.pages.delete(index);
    this.pages.set(index, page);
    return page;
  }

  async get(index: number, load: () => Promise<T>): Promise<T> {
    const kept = this.peek(index);
    if (kept !== undefined) return kept;
    let pending = this.loading.get(index);
    if (pending === undefined) {
      pending = load()
        .then((page) => {
          this.pages.set(index, page);
          for (const [key] of this.pages) {
            if (this.pages.size <= INDEX_PAGES) break;
            if (key !== index) this.pages.delete(key);
          }
          return page;
        })
        .finally(() => this.loading.delete(index));
      this.loading.set(index, pending);
    }
    return pending;
  }
}

export class MediaFile {
  readonly key: string;
  readonly header: MediaIndexHeader;
  private readonly base: number;
  private readonly readIndex: FileReader;
  private readonly blocks: ByteBlocks;
  private readonly videoPages = new PageCache<VideoPage>();
  private readonly soundPages: PageCache<RecordPage>[];

  private constructor(
    key: string,
    header: MediaIndexHeader,
    base: number,
    readIndex: FileReader,
    blocks: ByteBlocks,
  ) {
    this.key = key;
    this.header = header;
    this.base = base;
    this.readIndex = readIndex;
    this.blocks = blocks;
    this.soundPages = header.sounds.map(() => new PageCache<RecordPage>());
  }

  /** Opens the file `key`; null when the library has none. Rejects when its index cannot be read. */
  static async open(
    key: string,
    source: MediaSource = BROWSER_MEDIA_SOURCE,
  ): Promise<MediaFile | null> {
    const readIndex = source.index(key);
    const first = await readIndex(0, FIRST_READ_BYTES);
    if (first === null) return null;
    const length = headerLength(first);
    let head = first;
    if (4 + length > first.length) {
      const rest = await readIndex(first.length, 4 + length - first.length);
      if (rest === null || first.length + rest.length < 4 + length)
        throw new Error('The media index is cut.');
      head = new Uint8Array(4 + length);
      head.set(first);
      head.set(rest, first.length);
    }
    const header = parseHeader(head.subarray(4, 4 + length));
    if (header.key !== key) throw new Error('The media index is of another file.');
    const bytes = source.bytes(key);
    const blocks = new ByteBlocks(header.fileBytes, async (at, count) => {
      const got = await bytes(at, count);
      if (got === null) throw new Error('The file is not in the library any more.');
      return got;
    });
    return new MediaFile(key, header, 4 + length, readIndex, blocks);
  }

  private async fetchPage(entry: PageEntry): Promise<RecordPage> {
    const count = entry.count * RECORD_BYTES;
    const bytes = await this.readIndex(this.base + entry.at, count);
    if (bytes === null || bytes.length < count) throw new Error('The media index is cut.');
    return parseRecords(bytes, entry);
  }

  /** The video track's page `index`. */
  videoPage(index: number): Promise<VideoPage> {
    const entry = this.header.video!.pages[index]!;
    return this.videoPages.get(index, async () => videoPageOf(await this.fetchPage(entry)));
  }

  /** The sound track `track`'s page `index`. */
  soundPage(track: number, index: number): Promise<RecordPage> {
    const entry = this.header.sounds[track]!.pages[index]!;
    return this.soundPages[track]!.get(index, () => this.fetchPage(entry));
  }

  /**
   * The frame (place in presentation order) the video shows `time` ms after it began, as
   * `videoFrameAt` finds it on the whole table; -1 when its page is not kept (`warm` fetches it).
   */
  frameAt(time: number, loop: boolean): number {
    const video = this.header.video!;
    const { page, atUs } = frameLocation(video, loop, time);
    const kept = this.videoPages.peek(page);
    return kept === undefined ? -1 : video.pages[page]!.first + frameInPage(kept, atUs);
  }

  /** Fetches the page `frameAt(time, loop)` needs. */
  async warm(time: number, loop: boolean): Promise<void> {
    await this.videoPage(frameLocation(this.header.video!, loop, time).page);
  }

  /** The bytes `count` from `at` of the media file. */
  read(at: number, count: number): Promise<Uint8Array> {
    return this.blocks.read(at, count);
  }

  /** Has the blocks of `count` bytes from `at` kept, in as few requests as can be. */
  prepare(at: number, count: number): Promise<void> {
    return this.blocks.prepare(at, count);
  }

  /** What the video's decoder is fed from. */
  frameSource(): FrameSource {
    const video = this.header.video!;
    const pageOf = (decode: number): number => {
      let low = 0;
      let high = video.pages.length - 1;
      while (low < high) {
        const middle = (low + high + 1) >> 1;
        if (video.pages[middle]!.first <= decode) low = middle;
        else high = middle - 1;
      }
      return low;
    };
    return {
      frames: video.frames,
      decodeIndexOf: async (presentation) => {
        const p = pageOf(presentation);
        const page = await this.videoPage(p);
        return page.first + page.order[presentation - page.first]!;
      },
      startsAround: async (decode) => {
        const p = pageOf(decode);
        const entry = video.pages[p]!;
        const page = await this.videoPage(p);
        let before = entry.startBefore ?? 0;
        for (let i = decode - page.first; i >= 0; i--) {
          if (page.flags[i]! & FLAG_START) {
            before = page.first + i;
            break;
          }
        }
        let after = entry.startAfter ?? video.frames;
        for (let i = decode - page.first + 1; i < page.count; i++) {
          if (page.flags[i]! & FLAG_START) {
            after = page.first + i;
            break;
          }
        }
        return { before, after };
      },
      samples: async (from, to) => {
        const out: FedSample[] = [];
        let first = from;
        while (first < to) {
          const p = pageOf(first);
          const page = await this.videoPage(p);
          const end = Math.min(to, page.first + page.count);
          // The bytes of the run in as few requests as can be.
          let low = Infinity;
          let high = 0;
          for (let d = first; d < end; d++) {
            low = Math.min(low, page.offsets[d - page.first]!);
            high = Math.max(high, page.offsets[d - page.first]! + page.sizes[d - page.first]!);
          }
          if (high - low <= 16 * 1024 * 1024) await this.blocks.prepare(low, high - low);
          for (let d = first; d < end; d++) {
            const i = d - page.first;
            out.push({
              start: (page.flags[i]! & FLAG_START) !== 0,
              presentation: page.first + page.rank[i]!,
              data: await this.blocks.read(page.offsets[i]!, page.sizes[i]!),
            });
          }
          first = end;
        }
        return out;
      },
    };
  }

  close(): void {
    this.blocks.close();
  }
}
