/**
 * Reads the `.osu` of the selected difficulty for the detail panel (its object counts, BPM
 * range, max combo, and the Auto tab's settings under mods). Only the selected difficulty is
 * read, through `ord://` like a playback does; the last few are kept parsed.
 */

import { parseBeatmap } from '@ord/core';
import type { Beatmap, BeatmapSetManifest } from '@ord/core';
import { beatmapSetFileUrlByName } from '../library/files.ts';
import { call } from '../library/ipc.ts';
import { LruCache } from './thumbnails.ts';

export class DifficultyLoader {
  private readonly parsed = new LruCache<string, Promise<Beatmap | null>>(16);
  private readonly manifests = new LruCache<string, Promise<BeatmapSetManifest>>(8);
  private controller = new AbortController();

  /**
   * The parsed difficulty, or null when its file is missing or unreadable. Rejects only when
   * `stop` was called meanwhile.
   */
  load(setId: string, filename: string): Promise<Beatmap | null> {
    const key = `${setId}\n${filename}`;
    const known = this.parsed.get(key);
    if (known !== undefined) return known;
    const signal = this.controller.signal;
    const loading = this.read(setId, filename, signal).catch((error: unknown) => {
      // Stopped: the cache was cleared meanwhile, and the next load reads the file again.
      if (signal.aborted) throw error;
      console.error(error);
      return null;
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
    return parseBeatmap(await response.text());
  }
}
