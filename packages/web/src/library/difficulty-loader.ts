/**
 * Reads the `.osu` of the selected difficulty for the detail panel (its object counts, BPM
 * range, max combo, and the Auto tab's settings under mods). Only the selected difficulty is
 * read, through `ord://` like a playback does; the last few are kept parsed.
 */

import { parseBeatmap } from '@ord/core';
import type { Beatmap, BeatmapSetManifest } from '@ord/core';
import { beatmapSetFileUrlByName } from './files.ts';
import { call } from '../ipc.ts';
import { LruCache } from './lru-cache.ts';

/**
 * How many parsed difficulties are kept: a parsed beatmap holds about 320 KB on average (250 KB
 * for a small one, 1.5 MB for 2,400 objects) and a miss costs a fetch and about 1-5 ms of
 * parsing, so 32 are about 10 MB and let a walk through 30 beatmaps and back read nothing again.
 */
const PARSED_ENTRIES = 32;

/** How many set manifests (file name lists, about 3 KB each) are kept. */
const MANIFEST_ENTRIES = 16;

export class DifficultyLoader {
  private readonly parsed = new LruCache<string, Promise<Beatmap | null>>(PARSED_ENTRIES);
  private readonly manifests = new LruCache<string, Promise<BeatmapSetManifest>>(MANIFEST_ENTRIES);
  private controller = new AbortController();

  /**
   * The parsed difficulty, or null when its file is missing or unreadable. Rejects only when
   * `stop` was called meanwhile.
   */
  load(setId: string, filename: string, md5: string): Promise<Beatmap | null> {
    const key = `${setId}\n${filename}\n${md5}`;
    const known = this.parsed.get(key);
    if (known !== undefined) return known;
    const signal = this.controller.signal;
    const loading: Promise<Beatmap | null> = this.read(setId, filename, signal)
      .catch((error: unknown) => {
        // Stopped: the cache was cleared meanwhile, and the next load reads the file again.
        if (signal.aborted) throw error;
        console.error(error);
        return null;
      })
      .then((beatmap) => {
        if (beatmap === null && this.parsed.get(key) === loading) this.parsed.delete(key);
        return beatmap;
      });
    this.parsed.set(key, loading);
    return loading;
  }

  /** Forgets everything and cancels what is being read (the library is about to change). */
  stop(): void {
    this.controller.abort();
    this.controller = new AbortController();
    this.parsed.clear();
    this.manifests.clear();
  }

  private async read(
    setId: string,
    filename: string,
    signal: AbortSignal,
  ): Promise<Beatmap | null> {
    const listedBefore = this.manifests.get(setId) !== undefined;
    const beatmap = await this.readListed(setId, filename, signal);
    if (beatmap !== null || !listedBefore) return beatmap;
    // The set's files may have changed since they were listed.
    this.manifests.delete(setId);
    return this.readListed(setId, filename, signal);
  }

  private async readListed(
    setId: string,
    filename: string,
    signal: AbortSignal,
  ): Promise<Beatmap | null> {
    let manifest = this.manifests.get(setId);
    if (manifest === undefined) {
      manifest = call('library.beatmapSetManifest', { id: setId });
      this.manifests.set(setId, manifest);
      manifest.catch(() => this.manifests.clear());
    }
    const url = beatmapSetFileUrlByName(await manifest, filename);
    if (url === null) return null;
    const response = await fetch(url, { signal });
    if (!response.ok) return null;
    return parseBeatmap(await response.text(), 'stable');
  }
}
