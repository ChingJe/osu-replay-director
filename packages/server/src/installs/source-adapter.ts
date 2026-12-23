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
import type { RecordedSkin } from '../model/skin-record.ts';
import type { DetectHost } from './detect.ts';
import type { ProgressListener } from './scan-progress.ts';
import type { LocalSourceSettings } from './settings.ts';

/** What both an adapter and its `SourceEntry` need from the `LocalSources` that holds them. */
export interface SourcesContext {
  /** The application's cache folder. */
  readonly cacheDir: string;
  readonly warn: (message: string, error?: unknown) => void;
  /** The current settings (they change with every configuration). */
  settings(): LocalSourceSettings;
}

/** What an adapter needs from the `LocalSources` that holds it. */
export interface AdapterContext extends SourcesContext {
  readonly host: DetectHost;
  /** Told of the Songs folder that beatmap sets of the installation at `root` were just listed from. */
  songsFound(root: string, songs: string): void;
}

/**
 * A change of one installation's settings, as the `sources.configure`
 * channel asks for it (checked already).
 */
export interface SettingChange {
  mode: LocalSourceSettings[LocalSource]['mode'];
  /** The folder; set (and absolute) for a manual mode. */
  path: string;
  /** stable only: the Songs folder the user picked, for a manual mode; ignored by other sources. */
  songsPath?: string | null | undefined;
}

/** What an installation adds to its status: only fields that belong to one kind of source. */
export type StatusDetails = Partial<Pick<LocalSourceStatus, 'songsPath'>>;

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
  /** Whether the skin `id` is listed and its files can be reached now. */
  skinReachable(id: string): Promise<boolean>;
  /**
   * The ids, folded, of all the skins the installation holds, those that cannot be read among
   * them; null when that is not certain.
   */
  heldSkins(): ReadonlySet<string> | null;
  /**
   * The file or folder of an item, to show in the system's file manager: a set's or skin's
   * folder, a replay's file. Null when there is no such item, and for every item of an
   * installation whose files cannot be shown (lazer keeps them under hashed names).
   */
  itemPath(kind: LibraryKind, id: string): string | null;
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
  /**
   * Work that completes the index after it is applied and listed (stable's background names):
   * the entry runs it as the rest of the scan, which it is cancelled with. It calls `changed`
   * whenever the lists it completes have changed.
   */
  refine?(context: RefineContext): Promise<void>;
}

/** What {@link ScanOutcome.refine} gets from the entry that runs it. */
export interface RefineContext {
  signal: AbortSignal;
  onProgress: ProgressListener;
  /** The index's lists changed. */
  changed(): void;
}

/** One scan of the installation at `root`. */
export interface ScanRequest {
  root: string;
  /** A full read (a rescan) rather than a check for changes. */
  force: boolean;
  /**
   * Cancels the scan. A scan cancelled early rejects; one cancelled late may
   * still resolve, and the entry then drops its outcome without applying it.
   */
  signal: AbortSignal;
  onProgress: ProgressListener;
  /**
   * Offers an index (`apply` makes it the one listed) that is only part of the scan's result (the beatmap sets found so far, which
   * come well before the replays), to list while the scan goes on. The entry takes it only when
   * the installation has no index yet, so a scan that has something to show keeps it until its
   * own result replaces it. Called at a bounded rate; the scan's outcome still carries the whole
   * index.
   */
  partial?(apply: () => void): void;
}

export interface SourceAdapter {
  readonly source: LocalSource;
  /** The index taken up last; null when there is none. */
  readonly items: SourceItems | null;
  configured(settings: LocalSourceSettings, change: SettingChange): LocalSourceSettings;
  /** What this installation adds to its status. */
  statusDetails(): StatusDetails;
  /** The folder to read (see `detect.ts`); null when there is none or the setting is off. */
  detect(): Promise<string | null>;
  /** The folders read from the installation at `root`, which the cache folder must keep clear of. */
  readFolders(root: string): string[];
  /** The index of the last run's scan of `root`, from the cache alone. */
  readCached(root: string): Promise<IndexRead>;
  /** The skins of the last index cached, by id, whatever folder it was made of; none without one. */
  cachedSkins(): Promise<Map<string, RecordedSkin>>;
  /** Whether the skin `id` can be seen in `root` with a look at its files, listed or not. */
  skinThere(root: string, id: string): Promise<boolean>;
  /** Brings the index of `root` up to date (cancelling rejects). */
  scan(request: ScanRequest): Promise<ScanOutcome>;
  /** Before a rescan the user asked for. */
  prepareRescan(): void;
  /** The folder was dropped: forgets its index and everything else kept about it. */
  forget(): void;
}
