/** A local osu! stable installation as a source of the library (see `SourceAdapter`). */

import path from 'node:path';
import { isSafeSegment } from '@ord/core';
import { isFolder } from '../../fs/is-folder.ts';
import type { RecordedSkin } from '../../model/skin-record.ts';
import { detectStable } from '../detect.ts';
import type {
  AdapterContext,
  IndexRead,
  ScanOutcome,
  ScanRequest,
  SettingChange,
  SourceAdapter,
  SourceItems,
  StatusDetails,
} from '../source-adapter.ts';
import type { LocalSourceSettings } from '../settings.ts';
import { throttleProgress } from '../scan-progress.ts';
import { readBackgrounds } from './stable-backgrounds.ts';
import { resolveStableFile } from './stable-files.ts';
import { cachedStableSkins } from './stable-cache.ts';
import { cachedStableIndex, scanStable } from './stable-index.ts';
import type { StableIndex } from './stable-index.ts';

function stableItems(index: StableIndex): SourceItems {
  return {
    get counts() {
      return index.counts;
    },
    listBeatmapSets: () => index.listBeatmapSets(),
    listSkins: () => index.listSkins(),
    listReplays: (beatmapMd5) => index.listReplays(beatmapMd5),
    beatmapSetManifest: (id) => index.beatmapSetManifest(id),
    difficultyMd5s: (id) => index.difficultyMd5s(id),
    onlineOffsets: index.onlineOffsets,
    skinManifest: (id) => index.skinManifest(id),
    skinReachable: async (id) => {
      const folder = index.skinFolder(id);
      return folder !== null && (await isFolder(folder));
    },
    heldSkins: () => index.heldSkins,
    itemPath: (kind, id) =>
      kind === 'songs'
        ? index.beatmapSetFolder(id)
        : kind === 'skins'
          ? index.skinFolder(id)
          : index.replayFile(id),
    resolve: (kind, segments, listings) => resolveStableFile(index, kind, segments, listings),
  };
}

export class StableAdapter implements SourceAdapter {
  readonly source = 'stable';
  #items: SourceItems | null = null;
  readonly #context: AdapterContext;

  constructor(context: AdapterContext) {
    this.#context = context;
  }

  get items(): SourceItems | null {
    return this.#items;
  }

  configured(settings: LocalSourceSettings, change: SettingChange): LocalSourceSettings {
    const { mode, path: folder, songsPath } = change;
    const stable =
      mode !== 'manual'
        ? { ...settings.stable, mode }
        : songsPath
          ? { mode, path: folder, songsPath }
          : { mode, path: folder };
    return { ...settings, stable };
  }

  statusDetails(): StatusDetails {
    return { songsPath: this.songsPath() };
  }

  /** The Songs folder the user picked; null when it is `Songs` in the stable folder. */
  private songsPath(): string | null {
    const { stable } = this.#context.settings();
    return stable.mode === 'manual' ? (stable.songsPath ?? null) : null;
  }

  detect(): Promise<string | null> {
    return detectStable(this.#context.settings().stable, this.#context.host);
  }

  readFolders(root: string): string[] {
    return [root, this.songsPath() ?? path.join(root, 'Songs')];
  }

  async readCached(root: string): Promise<IndexRead> {
    const cached = await cachedStableIndex({
      root,
      songsPath: this.songsPath(),
      cacheDir: this.#context.cacheDir,
    });
    return {
      scannedAt: cached?.scannedAt ?? null,
      apply: () => {
        this.#items = cached ? stableItems(cached.index) : null;
      },
    };
  }

  cachedSkins(): Promise<Map<string, RecordedSkin>> {
    return cachedStableSkins(this.#context.cacheDir);
  }

  async skinThere(root: string, id: string): Promise<boolean> {
    return isSafeSegment(id) && (await isFolder(path.join(root, 'Skins', id)));
  }

  async scan(request: ScanRequest): Promise<ScanOutcome> {
    const result = await scanStable({
      ...request,
      warn: this.#context.warn,
      songsPath: this.songsPath(),
      cacheDir: this.#context.cacheDir,
      onPartial: (index) =>
        request.partial?.(() => {
          this.#items = stableItems(index);
        }),
    });
    const tasks = result.index.backgroundTasks(result.backgrounds);
    const cacheDir = this.#context.cacheDir;
    const warn = this.#context.warn;
    return {
      problem: result.problem,
      scannedAt: Date.now(),
      // A locked osu!.db means the sets are the cached ones.
      state: result.problem === 'busy' ? 'stale' : 'ready',
      apply: () => {
        this.#items = stableItems(result.index);
        const { counts, songsPath } = result.index;
        if (counts.beatmapSets > 0) this.#context.songsFound(request.root, songsPath);
      },
      ...(tasks.length === 0
        ? {}
        : {
            refine: ({ signal, onProgress, changed }) =>
              readBackgrounds({
                tasks,
                known: result.backgrounds,
                cacheDir,
                signal,
                onProgress: throttleProgress(onProgress),
                warn,
                onFound: (found) => {
                  // Only while this scan's index is the one listed (cancelled otherwise).
                  if (signal.aborted) return;
                  result.index.addBackgrounds(found);
                  changed();
                },
              }),
          }),
    };
  }

  prepareRescan(): void {}

  forget(): void {
    this.#items = null;
  }
}
