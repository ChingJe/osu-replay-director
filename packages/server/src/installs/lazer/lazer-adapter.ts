/** A local osu!lazer installation as a source of the library (see `SourceAdapter`). */

import path from 'node:path';
import { defaultSkinIni, parseSkinIni } from '@ord/core';
import type { SkinManifest } from '@ord/core';
import { isFolder } from '../../fs/is-folder.ts';
import type { HelperClient } from '../../helper/client.ts';
import { readSkinIni } from '../../model/skin-ini-file.ts';
import type { RecordedSkin } from '../../model/skin-record.ts';
import { detectLazer } from '../detect.ts';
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
import { resolveLazerFile } from './lazer-files.ts';
import { lazerFilePath } from './lazer-index.ts';
import type { LazerIndex } from './lazer-index.ts';
import { cachedLazerIndex, cachedLazerSkins, lazerCacheDir, scanLazer } from './lazer-scan.ts';
import type { LazerScanResult } from './lazer-scan.ts';

export interface LazerAdapterOptions {
  /** The helper that reads lazer's database; null when there is none for this platform. */
  helper: HelperClient | null;
  /** How long an index with unreadable replays is kept before they are tried again. */
  retryMs: number;
}

/** lazer's index as a scan made it, and when its unreadable replays are tried again. */
interface KeptIndex {
  index: LazerIndex;
  readAt: number;
  retryAt: number;
}

const SKIN_INI_KEY = 'skin.ini';

async function skinManifest(
  index: LazerIndex,
  id: string,
  warn: AdapterContext['warn'],
): Promise<SkinManifest | null> {
  const files = index.skinFiles(id);
  if (files === null) return null;
  const iniHash = index.fileHash('skins', id, SKIN_INI_KEY);
  let ini = defaultSkinIni();
  if (iniHash !== null) {
    try {
      const text = await readSkinIni(lazerFilePath(index.root, iniHash), (message) =>
        warn(`${message} (lazer skin "${id}")`),
      );
      if (text !== null) ini = parseSkinIni(text);
    } catch (error) {
      warn(`The skin.ini of the lazer skin "${id}" could not be read.`, error);
    }
  }
  return { id: `lazer:${id.toLowerCase()}`, files, ini };
}

function lazerItems(index: LazerIndex, warn: AdapterContext['warn']): SourceItems {
  return {
    get counts() {
      return index.counts;
    },
    listBeatmapSets: () => index.listBeatmapSets(),
    listSkins: () => index.listSkins(),
    listReplays: (beatmapMd5) => index.listReplays(beatmapMd5),
    beatmapSetManifest: (id) => {
      const files = index.beatmapSetFiles(id);
      return Promise.resolve(files && { id: `lazer:${id.toLowerCase()}`, files });
    },
    skinManifest: (id) => skinManifest(index, id, warn),
    skinReachable: async (id) =>
      index.skinFiles(id) !== null && (await isFolder(path.join(index.root, 'files'))),
    heldSkins: () => index.heldSkins,
    // lazer keeps every file under its hash: there is no folder of an item to show.
    itemPath: () => null,
    resolve: (kind, segments, listings) => resolveLazerFile(index, kind, segments, listings),
  };
}

export class LazerAdapter implements SourceAdapter {
  readonly source = 'lazer';
  #items: SourceItems | null = null;
  /**
   * The index as the last scan without a problem made it; kept while
   * nothing changes, until `retryAt` when some replay headers could not be
   * read (they are tried again then, or at any earlier change or rescan).
   * `retryAt` is on the monotonic clock (`performance.now()`), so a change of
   * the system time neither delays nor hastens it.
   */
  #kept: KeptIndex | null = null;
  /** The replays already reported as unreadable (see `LazerReplaysOptions.reported`). */
  #reported = new Set<string>();
  readonly #context: AdapterContext;
  readonly #options: LazerAdapterOptions;

  constructor(context: AdapterContext, options: LazerAdapterOptions) {
    this.#context = context;
    this.#options = options;
  }

  get items(): SourceItems | null {
    return this.#items;
  }

  configured(settings: LocalSourceSettings, change: SettingChange): LocalSourceSettings {
    const { mode, path: folder } = change;
    return {
      ...settings,
      lazer: mode === 'manual' ? { mode, path: folder } : { ...settings.lazer, mode },
    };
  }

  statusDetails(): StatusDetails {
    return {};
  }

  detect(): Promise<string | null> {
    return detectLazer(this.#context.settings().lazer, this.#context.host);
  }

  readFolders(root: string): string[] {
    return [root];
  }

  async readCached(root: string): Promise<IndexRead> {
    const { warn } = this.#context;
    const cached = await cachedLazerIndex({ root, cacheDir: this.cacheDir(), warn });
    return {
      scannedAt: cached?.readAt ?? null,
      apply: () => {
        this.#items = cached ? lazerItems(cached.index, warn) : null;
      },
    };
  }

  cachedSkins(): Promise<Map<string, RecordedSkin>> {
    return cachedLazerSkins(this.cacheDir());
  }

  /** Only reading lazer's database tells. */
  async skinThere(): Promise<boolean> {
    return false;
  }

  async scan(request: ScanRequest): Promise<ScanOutcome> {
    const { warn } = this.#context;
    // A rescan reports every replay that cannot be read again. The scan
    // works on its own copy, which replaces the list only when it is
    // applied: a cancelled scan leaves the list as it was.
    const reported = new Set<string>(request.force ? [] : this.#reported);
    const kept = this.#kept;
    const previous = kept !== null && performance.now() < kept.retryAt ? kept : null;
    const result = await scanLazer({
      ...request,
      warn,
      cacheDir: this.cacheDir(),
      client: this.#options.helper,
      previous,
      reported,
      onPartial: (index) =>
        request.partial?.(() => {
          this.#items = lazerItems(index, warn);
        }),
    });
    return {
      problem: result.problem,
      scannedAt: result.readAt,
      state: result.problem === null ? 'ready' : result.index === null ? 'error' : 'stale',
      apply: () => {
        this.keep(result, previous);
        this.#reported = reported;
        this.#items = result.index && lazerItems(result.index, warn);
      },
    };
  }

  /** Keeps the index for the next checks (see `#kept`). */
  private keep(result: LazerScanResult, previous: KeptIndex | null): void {
    if (result.problem !== null || result.index === null || result.readAt === null) {
      this.#kept = null;
    } else if (previous !== null && result.index === previous.index) {
      // Kept as it was: so is the time its unreadable replays are tried again.
    } else {
      const retryAt = result.complete ? Infinity : performance.now() + this.#options.retryMs;
      this.#kept = { index: result.index, readAt: result.readAt, retryAt };
    }
  }

  prepareRescan(): void {
    this.#options.helper?.resetAvailability();
  }

  forget(): void {
    this.#items = null;
    this.#kept = null;
    this.#reported = new Set();
  }

  private cacheDir(): string {
    return lazerCacheDir(this.#context.cacheDir);
  }
}
