/**
 * What sets one kind of local osu! installation apart from another: how it
 * is found, read and cached, and how its items and files are looked up.
 * `SourceEntry` does what every kind shares (finding the folder again,
 * scheduling the scans, the state), through a `SourceAdapter`; each kind
 * keeps its own index and whatever else it remembers between scans.
 */

import type {
  BeatmapSetInfo,
  BeatmapSetManifest,
  LibraryKind,
  LocalSource,
  LocalSourceProblem,
  LocalSourceStatus,
  ReplayInfo,
  SkinInfo,
  SkinManifest,
} from '@ord/core';
import type { DirectoryListings } from '../directory-listings.ts';
import type { OrdResolution } from '../file-resolution.ts';
import type { DetectHost } from './detect.ts';
import type { ProgressListener } from './scan-progress.ts';
import type { LocalSourceSettings } from './settings.ts';

/** What an adapter needs from the `LocalSources` that holds it. */
export interface AdapterContext {
  readonly host: DetectHost;
  /** The application's cache folder. */
  readonly cacheDir: string;
  readonly warn: (message: string, error?: unknown) => void;
  /** The current settings (they change with every configuration). */
  settings(): LocalSourceSettings;
}

/** A change of one installation's settings (see the `sources.configure` channel). */
export interface SettingChange {
  mode: LocalSourceSettings[LocalSource]['mode'];
  /** The folder; set (and absolute) for a manual mode. */
  path: string;
  songsPath?: string | null | undefined;
}

/** The items of an installation's index, as the library lists and serves them. */
export interface SourceItems {
  readonly counts: { beatmapSets: number; skins: number; replays: number };
  listBeatmapSets(): BeatmapSetInfo[];
  listSkins(): SkinInfo[];
  /** Newest first; only those of the difficulty with MD5 `beatmapMd5` when it is given. */
  listReplays(beatmapMd5?: string): ReplayInfo[];
  /** `id` is the part of the library id after the source; null when there is no such set. */
  beatmapSetManifest(id: string): Promise<BeatmapSetManifest | null>;
  /** Like {@link beatmapSetManifest}, for a skin. */
  skinManifest(id: string): Promise<SkinManifest | null>;
  /** Serves `ord://<source>/<kind>/<segments>` (see `LocalFileResolver`). */
  resolve(
    kind: LibraryKind,
    segments: readonly string[],
    listings: DirectoryListings,
  ): Promise<OrdResolution>;
}

/** An index read, not taken up yet: the entry applies it only while it is still current. */
export interface IndexRead {
  /** When the index was made (ms since 1970-01-01 UTC); null when there is none. */
  scannedAt: number | null;
  /** Makes the index read the adapter's {@link SourceAdapter.items}. */
  apply(): void;
}

/** What a scan found: an index read, and how the installation stands. */
export interface ScanOutcome extends IndexRead {
  problem: LocalSourceProblem | null;
  state: Extract<LocalSourceStatus['state'], 'ready' | 'stale' | 'error'>;
}

/** One scan of the installation at `root`. */
export interface ScanRequest {
  root: string;
  /** A full read (a rescan) rather than a check for changes. */
  force: boolean;
  /** Cancelling it rejects the scan. */
  signal: AbortSignal;
  onProgress: ProgressListener;
}

export interface SourceAdapter {
  readonly source: LocalSource;
  /** The index taken up last; null when there is none. */
  readonly items: SourceItems | null;
  /** The settings with this installation's changed. */
  configured(settings: LocalSourceSettings, change: SettingChange): LocalSourceSettings;
  /** What this installation adds to its status. */
  statusDetails(): Partial<LocalSourceStatus>;
  /** The folder to read (see `detect.ts`); null when there is none or the setting is off. */
  detect(): Promise<string | null>;
  /** The folders read from the installation at `root`, which the cache folder must keep clear of. */
  readFolders(root: string): string[];
  /** The index of the last run's scan of `root`, from the cache alone. */
  readCached(root: string): Promise<IndexRead>;
  /** Brings the index of `root` up to date (cancelling rejects). */
  scan(request: ScanRequest): Promise<ScanOutcome>;
  /** Before a rescan the user asked for. */
  prepareRescan(): void;
  /** The folder was dropped: forgets its index and everything else kept about it. */
  forget(): void;
}
