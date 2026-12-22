/**
 * The waveform peaks of the sound tracks of media files, kept in the cache folder
 * (`<cache>/media-peaks/<key>-<track>.peaks`, see core's `media/index-file/peaks-file.ts`): the
 * page decodes a window of a track, reduces it to peaks and has them saved here, so that opening
 * a project again shows the waveform at once. The page reads the file back by `ord://media-peaks/`.
 * Peaks are a cache: deleting the folder only means they are made again.
 */

import { mkdir, open, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import {
  MAX_PEAK_WINDOWS,
  MEDIA_LIMITS,
  ASSET_KEY,
  PEAKS_PER_WINDOW,
  emptyPeaksFile,
  flagAt,
  headerLength,
  parseHeader,
  peaksAt,
  peaksBytes,
  peaksHead,
  soundWindowCount,
} from '@ord/core';
import type { MediaIndexHeader } from '@ord/core';
import { OrdError } from '../errors.ts';

/** The folder of the peaks inside the cache folder. */
export function mediaPeaksDir(cacheDir: string): string {
  return path.join(cacheDir, 'media-peaks');
}

export interface PeaksStoreOptions {
  /** The cache folder's `media-peaks` folder (`mediaPeaksDir`). */
  folder: string;
  /** The index of a file of the library (it makes it when it is not made yet): `ord://media-index/` serves the same files. */
  indexFile(key: string): Promise<string>;
}

export class PeaksStore {
  private readonly options: PeaksStoreOptions;
  /** Saves are one after another, so that a file is created once. */
  private queue: Promise<unknown> = Promise.resolve();
  /** Moves on each time the peaks of a key are forgotten: a save asked for before is of the file as it was. */
  private readonly generations = new Map<string, number>();

  constructor(options: PeaksStoreOptions) {
    this.options = options;
  }

  /** Where the peaks of track `stream` of `key` are. */
  fileOf(key: string, stream: number): string {
    return path.join(this.options.folder, `${key}-${stream}.peaks`);
  }

  /** Removes the peaks kept for the file `key` (it is another file now, or no longer in the library). */
  async forget(key: string): Promise<void> {
    this.generations.set(key, (this.generations.get(key) ?? 0) + 1);
    // A save under way ends first, so that it does not write after the peaks are removed.
    await this.queue;
    const names = await readdir(this.options.folder).catch(() => [] as string[]);
    await Promise.all(
      names
        .filter((name) => name.startsWith(`${key}-`) && name.endsWith('.peaks'))
        .map((name) => rm(path.join(this.options.folder, name), { force: true })),
    );
  }

  /** The header of the index of `key`, read alone: the pages after it are most of a large file. */
  private async headerOf(key: string): Promise<MediaIndexHeader> {
    const handle = await open(await this.options.indexFile(key), 'r');
    try {
      const first = Buffer.alloc(4);
      await handle.read(first, 0, 4, 0);
      const length = headerLength(first);
      const json = Buffer.alloc(length);
      const { bytesRead } = await handle.read(json, 0, length, 4);
      if (bytesRead !== length) throw new OrdError('INTERNAL', 'The media index is cut.');
      return parseHeader(json);
    } finally {
      await handle.close();
    }
  }

  /** Writes the peaks of window `window` of sound track `stream` of the file `key`. */
  save(key: string, stream: number, window: number, peaks: Float32Array): Promise<void> {
    const generation = this.generations.get(key) ?? 0;
    const run = this.queue.then(() =>
      // Peaks of a file that was forgotten since they were asked to be saved are of the old file.
      (this.generations.get(key) ?? 0) === generation
        ? this.write(key, stream, window, peaks)
        : undefined,
    );
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async write(key: string, stream: number, window: number, peaks: Float32Array) {
    if (
      !ASSET_KEY.test(key) ||
      !Number.isInteger(stream) ||
      stream < 0 ||
      stream >= MEDIA_LIMITS.soundTracks
    ) {
      throw new OrdError('BAD_REQUEST', 'That is not a sound track of a library file.');
    }
    if (peaks.length !== PEAKS_PER_WINDOW) {
      throw new OrdError('BAD_REQUEST', 'These are not the peaks of a window.');
    }
    // The track's length and rate are in the index of the file.
    const track = (await this.headerOf(key)).sounds[stream];
    if (track === undefined) throw new OrdError('NOT_FOUND', 'The file has no such sound track.');
    const windows = soundWindowCount(track);
    if (
      windows > MAX_PEAK_WINDOWS ||
      !Number.isInteger(window) ||
      window < 0 ||
      window >= windows
    ) {
      throw new OrdError('BAD_REQUEST', 'The track has no such window.');
    }
    const file = this.fileOf(key, stream);
    await mkdir(this.options.folder, { recursive: true });
    const kept = await startsWith(file, peaksHead(windows, track.sampleRate));
    const handle = await open(file, kept ? 'r+' : 'w+');
    try {
      if (!kept) await handle.write(emptyPeaksFile(windows, track.sampleRate));
      await handle.write(peaksBytes(peaks), 0, PEAKS_PER_WINDOW * 4, peaksAt(windows, window));
      await handle.write(Uint8Array.of(1), 0, 1, flagAt(window));
    } finally {
      await handle.close();
    }
  }
}

/** Whether `file` is there and its first bytes are `head`. */
async function startsWith(file: string, head: Uint8Array): Promise<boolean> {
  const handle = await open(file, 'r').catch(() => null);
  if (handle === null) return false;
  try {
    const bytes = Buffer.alloc(head.length);
    await handle.read(bytes, 0, head.length, 0);
    return bytes.equals(head);
  } finally {
    await handle.close();
  }
}
