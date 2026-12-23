/**
 * The local osu! installations as sources of the library: their settings,
 * finding them, reading them in the background, their state, and their
 * items and files.
 *
 * Each installation is a `SourceEntry`, which finds and scans it. At
 * start-up the cached index of the last run is listed at once, and the scan
 * that brings it up to date runs afterwards.
 *
 * The installations are only ever read; everything written goes to the
 * application's cache folder and settings file.
 */

import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { LOCAL_SOURCES } from '@ord/core';
import type {
  BeatmapSetInfo,
  BeatmapSetManifest,
  LibraryKind,
  LocalSource,
  LocalSourceMode,
  LocalSourceStatus,
  ReplayInfo,
  SkinInfo,
  SkinManifest,
  SkinPresence,
  UnlistedSkin,
} from '@ord/core';
import { DirectoryListings } from '../directory-listings.ts';
import { OrdError } from '../errors.ts';
import { fail } from '../file-resolution.ts';
import type { OrdResolution } from '../file-resolution.ts';
import type { HelperClient } from '../helper/client.ts';
import type { LocalFileResolver } from '../ord-url.ts';
import { SkinRecord, skinRecordPath } from '../model/skin-record.ts';
import { nodeDetectHost } from './detect.ts';
import type { DetectHost } from './detect.ts';
import { LazerAdapter } from './lazer/lazer-adapter.ts';
import { insideAny } from './folder-overlap.ts';
import { personalFolders, songsLeft, songsToRemember, withKnownSongs } from './known-songs.ts';
import type { SongsHolders } from './known-songs.ts';
import { libraryPlaces } from './library-places.ts';
import { OsuFolders } from './osu-folders.ts';
import type { KnownOsu } from './osu-folders.ts';
import { localSkinPresence } from './skin-presence.ts';
import type { ScanProgress } from './scan-progress.ts';
import {
  newerSources,
  readLocalSourceSettings,
  withoutLoss,
  writeLocalSourceSettings,
} from './settings.ts';
import type { LocalSourceSettings } from './settings.ts';
import { SourceEntry } from './source-entry.ts';
import type { EntryContext } from './source-entry.ts';
import type { AdapterContext, SourceItems, SourcesContext } from './source-adapter.ts';
import { EMPTY_LISTS, listsFingerprint } from './source-lists.ts';
import type { ListsFingerprint } from './source-lists.ts';
import { StableAdapter } from './stable/stable-adapter.ts';

export interface LocalSourcesOptions {
  /** `local-sources.json` in the application's settings folder. */
  settingsFile: string;
  /** The application's cache folder (see `resolveCacheDir`). */
  cacheDir: string;
  /** The helper that reads lazer's database; null when there is none for this platform. */
  helper: HelperClient | null;
  /** The machine, for finding the installations (default: this one). */
  host?: DetectHost;
  /** Hears problems; the messages may name files of this machine and are never sent to the page. */
  warn?: (message: string, error?: unknown) => void;
  /** Hears every change of state. */
  onStatus?: (statuses: LocalSourceStatus[]) => void;
  /** Hears the progress of scans (already throttled per phase). */
  onProgress?: (source: LocalSource, progress: ScanProgress) => void;
  openLibrary?: () => string;
  onFoldersChange?: () => Promise<void>;
  /** Hears which lists changed when a scan ends. */
  onChange?: (kinds: LibraryKind[]) => void;
  /**
   * How long a lazer index with replays that could not be read is kept
   * before the checks try them again (default ten minutes; a change of
   * lazer's database or a rescan tries them at once).
   */
  lazerRetryMs?: number;
}

const LAZER_RETRY_MS = 10 * 60_000;

/** A change of one installation's settings (see the `sources.configure` channel). */
export interface SourceConfiguration {
  source: LocalSource;
  mode: LocalSourceMode;
  path?: string;
  songsPath?: string | null;
}

export class LocalSources implements LocalFileResolver {
  readonly osuFolders: OsuFolders;
  private readonly options: LocalSourcesOptions;
  private readonly host: DetectHost;
  private readonly warn: (message: string, error?: unknown) => void;
  private readonly entries: Record<LocalSource, SourceEntry>;
  /** What each installation's lists looked like when last told to the listeners. */
  private readonly lists: Record<LocalSource, ListsFingerprint> = {
    stable: EMPTY_LISTS,
    lazer: EMPTY_LISTS,
  };
  private readonly skins: Record<LocalSource, SkinRecord>;
  /** The folder of each installation that {@link findSkins} did not find where it was. */
  private readonly lost: Record<LocalSource, string | null> = { stable: null, lazer: null };
  /** See {@link unlistedAppeared}. */
  private readonly unlisted: Record<LocalSource, ReadonlySet<string>> = {
    stable: new Set(),
    lazer: new Set(),
  };
  private settings: LocalSourceSettings = { stable: { mode: 'auto' }, lazer: { mode: 'auto' } };
  /** Listings for serving files, dropped whenever an index changes. */
  private readonly listings = new DirectoryListings();
  private closed = false;
  /** Reading the settings file, once. */
  private settingsRead: Promise<void> | null = null;
  private settingsUnread = false;
  /** Saving the settings, one change after the other. */
  private settingsSaved: Promise<void> = Promise.resolve();
  /** The start (reading the settings and the cached indexes), once it was asked for. */
  private started: Promise<void> | null = null;
  /** The operations in progress (start, configure, rescan, check), for `close` and `idle`. */
  private readonly pending = new Set<Promise<void>>();

  constructor(options: LocalSourcesOptions) {
    this.options = options;
    this.host = options.host ?? nodeDetectHost();
    this.osuFolders = new OsuFolders(this.host, () => this.knownFolders());
    const warn = options.warn ?? (() => {});
    this.warn = (message, error) => {
      try {
        warn(message, error);
      } catch {}
    };
    const shared: SourcesContext = {
      cacheDir: options.cacheDir,
      warn: this.warn,
      settings: () => this.settings,
    };
    const adapterContext: AdapterContext = {
      ...shared,
      host: this.host,
      songsFound: (root, songs) => this.rememberSongs(root, songs),
    };
    const context: EntryContext = {
      ...shared,
      closed: () => this.closed,
      indexChanged: () => {
        this.listings.clear();
        return this.updateLists();
      },
      folderChanged: () => this.tellFolders(),
      emitStatus: () => this.emitStatus(),
      emitChange: (kinds) => this.emitChange(kinds),
      emitProgress: (source, progress) => this.emitProgress(source, progress),
    };
    this.entries = {
      stable: new SourceEntry(new StableAdapter(adapterContext), context),
      lazer: new SourceEntry(
        new LazerAdapter(adapterContext, {
          helper: options.helper,
          retryMs: options.lazerRetryMs ?? LAZER_RETRY_MS,
        }),
        context,
      ),
    };
    const recordOf = (source: LocalSource): SkinRecord =>
      new SkinRecord({
        file: skinRecordPath(options.cacheDir, source),
        // A version without the record left the index of the installation it read last.
        otherwise: () => this.entries[source].adapter.cachedSkins(),
        warn: this.warn,
      });
    this.skins = { stable: recordOf('stable'), lazer: recordOf('lazer') };
  }

  /**
   * Reads the settings, finds the installations and lists their cached
   * indexes; then starts the scans that bring them up to date, without
   * waiting for them. Calling it again returns the same start.
   */
  start(): Promise<void> {
    this.started ??= this.track(async () => {
      await Promise.all([
        this.readSettings(),
        ...LOCAL_SOURCES.map((source) => this.skins[source].load()),
      ]);
      // A configuration during the start (while another installation is
      // still being found, say) takes over its installation: it finds and
      // scans the new folder itself, and the old one must not be scanned.
      const generations = LOCAL_SOURCES.map((source) => this.entries[source].generation);
      await Promise.all(LOCAL_SOURCES.map((source) => this.entries[source].loadCached()));
      if (this.closed) return;
      LOCAL_SOURCES.forEach((source, i) => {
        const entry = this.entries[source];
        if (entry.generation === generations[i] && entry.readable()) entry.schedule(false);
      });
      const kinds = this.updateLists();
      this.emitStatus();
      this.emitChange(kinds);
    });
    return this.started;
  }

  private readSettings(): Promise<void> {
    this.settingsRead ??= this.loadSettings().catch((error: unknown) => {
      this.settingsUnread = true;
      this.warn(
        'The settings of the osu! installations cannot be read; both are looked for.',
        error,
      );
    });
    return this.settingsRead;
  }

  private async loadSettings(): Promise<void> {
    const read = await readLocalSourceSettings(this.options.settingsFile, () =>
      this.warn('The settings of the osu! installations are damaged; both are looked for.'),
    );
    this.settings = withKnownSongs(read, this.settings.knownSongs);
    this.settingsUnread = false;
    if (this.settings.newerFile) {
      this.warn(
        'A newer version wrote the settings of the osu! installations; both are looked for.',
      );
    }
  }

  /** Runs `task`, known to `close` and `idle` until it ends. */
  private track<T>(task: () => Promise<T>): Promise<T> {
    const result = task();
    const settled = result.then(
      () => {},
      () => {},
    );
    this.pending.add(settled);
    void settled.then(() => this.pending.delete(settled));
    return result;
  }

  /** {@link statuses} once the start has read the settings and the cached indexes. */
  async currentStatuses(): Promise<LocalSourceStatus[]> {
    await this.start();
    return this.statuses();
  }

  /** The state of both installations, stable first. */
  statuses(): LocalSourceStatus[] {
    return LOCAL_SOURCES.map((source) => this.statusOf(this.entries[source]));
  }

  /**
   * Saves new settings for one installation, then finds and scans it again
   * (cancelling a scan in progress). Rejects with `BAD_REQUEST` for a manual
   * mode without an absolute path, and `SOURCE_UNAVAILABLE` once closed
   * (also when closed while it waits: then nothing is saved, unless the
   * settings file was being written already). Rejects with `WRITE_FAILED`, and saves nothing, when
   * the library that is open would write among osu!'s own files in the folders named.
   *
   * It waits only for the settings file, never for a detection or a scan in
   * progress (which may hang on a slow disk): those are made stale instead.
   * It also starts the installations when they were not yet.
   */
  configure(configuration: SourceConfiguration): Promise<LocalSourceStatus> {
    return this.track(() => this.applyConfiguration(configuration));
  }

  private async applyConfiguration(configuration: SourceConfiguration): Promise<LocalSourceStatus> {
    this.refuseWhenClosed();
    this.start().catch((error: unknown) => this.warn('Reading osu! failed.', error));
    const { source, mode, songsPath } = configuration;
    const folder = configuration.path ?? '';
    const absolute = (value: string | null | undefined): boolean =>
      typeof value === 'string' && path.isAbsolute(value);
    if (mode === 'manual' && (!absolute(folder) || (songsPath && !absolute(songsPath)))) {
      throw new OrdError('BAD_REQUEST', 'The folder must be an absolute path.');
    }
    await this.readSettings();
    const entry = this.entries[source];
    await this.saveSettings(source, (settings) =>
      entry.adapter.configured(settings, { mode, path: folder, songsPath }),
    );
    // Also where nothing is found: a Songs folder named by hand counts all the same.
    this.tellFolders();
    const found = entry.reconfigure();
    // Shown as scanning until the new folder is found, which may take a while.
    this.emitStatus();
    // A scan tells the listeners itself when it starts.
    if ((await found) && entry.readable()) entry.schedule(false);
    else this.emitStatus();
    return this.statusOf(entry);
  }

  private refuseWhenClosed(): void {
    if (this.closed) {
      throw new OrdError('SOURCE_UNAVAILABLE', 'The local osu! installations are closed.');
    }
  }

  /** Saves the settings `change` makes of the current ones, after any earlier change. */
  private saveSettings(
    changed: LocalSource,
    change: (settings: LocalSourceSettings) => LocalSourceSettings,
  ): Promise<void> {
    const saved = this.settingsSaved.then(async () => {
      // Closed while waiting (for an earlier change, say): nothing is saved.
      this.refuseWhenClosed();
      // What the file says of the other installation must not be written over: it may not have been
      // read, or have been mended since.
      const { newerFile } = this.settings;
      if (this.settingsUnread || newerFile || this.settings[changed].chooseAgain) {
        await this.loadSettings();
      }
      if (this.settings.newerFile) throw newerSources();
      const changedTo = change(withoutLoss(this.settings, changed));
      const next = withKnownSongs(changedTo, await this.songsLeft(changedTo));
      if (next[changed].mode === 'manual') await this.refuseOwnFolders(next);
      await mkdir(path.dirname(this.options.settingsFile), { recursive: true });
      this.refuseWhenClosed();
      await writeLocalSourceSettings(this.options.settingsFile, next);
      // Closed while writing: the file keeps the setting for the next run,
      // but it is not taken up now.
      this.refuseWhenClosed();
      this.settings = next;
    });
    this.settingsSaved = saved.catch(() => {});
    return saved;
  }

  /** The Songs folder chosen until now, when `next` has another. */
  private async songsLeft(next: LocalSourceSettings): Promise<string[]> {
    const songsOf = ({ stable }: LocalSourceSettings): string | undefined =>
      stable.songsPath ?? (stable.path && path.join(stable.path, 'Songs'));
    const left = songsOf(this.settings);
    return left === undefined || left === songsOf(next) ? [] : songsLeft(left, this.songsHolders());
  }

  private songsHolders(): SongsHolders {
    return { library: this.options.openLibrary?.(), personal: personalFolders(this.host) };
  }

  /** One in the osu! folder itself is remembered when another osu! is chosen: see `songsLeft`. */
  private rememberSongs(root: string, songs: string): void {
    this.track(async () => {
      if (await insideAny([root], songs)) return;
      const found = await songsToRemember(songs, this.songsHolders());
      const saved = this.settingsSaved.then(async () => {
        const next = withKnownSongs(this.settings, found);
        if (next === this.settings) return;
        this.settings = next;
        // A file whose choices are not known is left as it is until the user chooses again.
        const { stable, lazer, newerFile } = next;
        const unknown = newerFile || stable.chooseAgain || lazer.chooseAgain;
        if (this.closed || this.settingsUnread || unknown) return;
        await mkdir(path.dirname(this.options.settingsFile), { recursive: true });
        await writeLocalSourceSettings(this.options.settingsFile, next);
      });
      this.settingsSaved = saved.catch(() => {});
      await saved;
    }).catch((error: unknown) =>
      this.warn('The Songs folder of osu! could not be remembered.', error),
    );
  }

  private async refuseOwnFolders(next: LocalSourceSettings): Promise<void> {
    const library = this.options.openLibrary?.();
    if (library === undefined) return;
    // The Songs folders of other osu! are no reason against this one.
    const settings = { ...next, knownSongs: [] };
    const { own } = await new OsuFolders(this.host, async () => ({ settings })).look(
      await libraryPlaces(library),
    );
    if (own === null) return;
    throw new OrdError(
      'WRITE_FAILED',
      `Your library writes into ${own.folder}, which is, or leads to, a folder of this osu!. osu! folders are never written to, so this one was not taken. Give the library a folder of its own there, or use another library, then choose osu! again.`,
    );
  }

  private tellFolders(): void {
    this.track(async () => this.options.onFoldersChange?.()).catch((error: unknown) =>
      this.warn('The library could not be compared with the osu! folders.', error),
    );
  }

  /** Reads the given installations (both by default) fully again; see the `sources.rescan` channel. */
  rescan(sources: readonly LocalSource[] = LOCAL_SOURCES): Promise<LocalSourceStatus[]> {
    return this.track(async () => {
      await this.start();
      for (const source of new Set(sources)) this.entries[source].adapter.prepareRescan();
      await Promise.all(
        sources.map(async (source) => {
          const entry = this.entries[source];
          // The user asked: do not wait for a detection that may hang. A
          // rescan already under way is joined.
          if ((await entry.redetect({ fresh: true })) && entry.readable()) entry.schedule(true);
        }),
      );
      if (!this.closed) this.emitStatus();
      return this.statuses();
    });
  }

  /** Looks for changes in both installations (cheap); see the `sources.check` channel. */
  check(): Promise<LocalSourceStatus[]> {
    return this.track(async () => {
      await this.start();
      await Promise.all(
        LOCAL_SOURCES.map(async (source) => {
          const entry = this.entries[source];
          // Answered by a detection made after it, even during a scan (which it joins).
          if ((await entry.redetect()) && entry.readable()) entry.schedule(false);
        }),
      );
      if (!this.closed) this.emitStatus();
      return this.statuses();
    });
  }

  /** See the `sources.findSkins` channel; `ids` are those of `source`, without it. */
  findSkins(source: LocalSource, ids: readonly string[]): Promise<void> {
    return this.track(async () => {
      await this.start();
      if (this.settings[source].mode === 'off') return;
      const entry = this.entries[source];
      const records = ids.map((id) => this.skins[source].get(id));
      const folders = [...new Set(records.flatMap((skin) => skin?.folders ?? []))];
      // A skin that is not on record may be wherever the installation is found now.
      const anywhere = records.includes(null);
      const mayHold = (folder: string): boolean => anywhere || folders.includes(folder);
      const kinds = await Promise.all(folders.map((folder) => this.host.kind(folder)));
      const found =
        anywhere || kinds.includes('directory')
          ? await entry.adapter.detect().catch(() => null)
          : null;
      if (found !== entry.path && entry.path !== null && mayHold(entry.path)) {
        this.lost[source] = entry.path;
      }
      if (found === null || !mayHold(found)) return;
      if (found === entry.path && entry.readable()) {
        const appeared = await this.unlistedAppeared(entry, found, ids);
        if (!appeared && this.lost[source] !== found) return;
      }
      this.lost[source] = null;
      if ((await entry.redetect()) && entry.readable()) entry.schedule(false);
      if (!this.closed) this.emitStatus();
    });
  }

  /**
   * Whether one of the skins `ids` came to be in `folder` since the last look, without being in the
   * index: each is told of once, as reading the folder may leave it out again.
   */
  private async unlistedAppeared(
    entry: SourceEntry,
    folder: string,
    ids: readonly string[],
  ): Promise<boolean> {
    const before = this.unlisted[entry.source];
    const now = new Set<string>();
    for (const id of ids) {
      if (await entry.items?.skinReachable(id)) continue;
      if (await entry.adapter.skinThere(folder, id)) now.add(path.join(folder, id));
    }
    this.unlisted[entry.source] = now;
    return [...now].some((skin) => !before.has(skin));
  }

  /**
   * Waits until no operation runs and no scan is queued or running (a quiet
   * check included, which `statuses` does not show). A detection that no
   * operation waits for (one that will be dropped) may still run.
   * @internal For tests.
   */
  async idle(): Promise<void> {
    for (;;) {
      const pending = [...this.pending];
      const queues = LOCAL_SOURCES.map((source) => this.entries[source].scans);
      await Promise.all([...pending, ...queues]);
      const same = LOCAL_SOURCES.every((source, i) => this.entries[source].scans === queues[i]);
      if (same && this.pending.size === 0) return;
    }
  }

  /**
   * Cancels the scans and waits for them and the operations in progress to
   * end; afterwards nothing is found, scanned or saved any more.
   */
  async close(): Promise<void> {
    this.closed = true;
    const abort = (): void => {
      for (const source of LOCAL_SOURCES) this.entries[source].close();
    };
    abort();
    await Promise.all([...this.pending]);
    abort();
    await Promise.all(LOCAL_SOURCES.map((source) => this.entries[source].scans));
    await Promise.all(LOCAL_SOURCES.map((source) => this.skins[source].saved()));
  }

  // ---- Items ---------------------------------------------------------------------

  listBeatmapSets(source: LocalSource): BeatmapSetInfo[] {
    return this.entries[source].items?.listBeatmapSets() ?? [];
  }

  listSkins(source: LocalSource): SkinInfo[] {
    return this.entries[source].items?.listSkins() ?? [];
  }

  listReplays(source: LocalSource, beatmapMd5?: string): ReplayInfo[] {
    return this.entries[source].items?.listReplays(beatmapMd5) ?? [];
  }

  /** Rejects with `SOURCE_UNAVAILABLE` while the installation has no index, `NOT_FOUND` for an unknown id. */
  async beatmapSetManifest(source: LocalSource, id: string): Promise<BeatmapSetManifest> {
    await this.start();
    const manifest = await this.available(source).beatmapSetManifest(id);
    if (manifest === null)
      throw new OrdError('NOT_FOUND', 'This beatmap is not in your osu! folder any more.');
    return manifest;
  }

  /** Rejects like {@link beatmapSetManifest}. */
  async skinManifest(source: LocalSource, id: string): Promise<SkinManifest> {
    await this.start();
    const manifest = await this.available(source).skinManifest(id);
    if (manifest === null)
      throw new OrdError('NOT_FOUND', 'This skin is not in your osu! folder any more.');
    return manifest;
  }

  /** Where the skin `id` of `source` stands (see `SkinPresence`). */
  async skinPresence(source: LocalSource, id: string): Promise<SkinPresence> {
    await this.start();
    const off = this.settings[source].mode === 'off';
    return localSkinPresence(this.entries[source], this.skins[source].get(id), id, off);
  }

  unlistedSkins(source: LocalSource): UnlistedSkin[] {
    const idOf = (id: string): string => id.slice(source.length + 1);
    return this.skins[source]
      .unlisted(this.listSkins(source).map(({ id }) => idOf(id)))
      .map((skin) => ({ ...skin, id: `${source}:${skin.id}` }));
  }

  /**
   * The file or folder of an item of `source` (see `SourceItems.itemPath`). Rejects with
   * `SOURCE_UNAVAILABLE` while the installation has no index, `NOT_FOUND` for an unknown item.
   */
  async itemPath(source: LocalSource, kind: LibraryKind, id: string): Promise<string> {
    await this.start();
    const found = this.available(source).itemPath(kind, id);
    if (found === null)
      throw new OrdError('NOT_FOUND', 'That is not in your osu! folder any more.');
    return found;
  }

  /**
   * What the settings say, and the folders read now. Throws while the settings, which may name
   * another folder, cannot be read.
   */
  private async knownFolders(): Promise<KnownOsu> {
    await this.readSettings();
    const settings = this.settingsUnread
      ? withKnownSongs(
          await readLocalSourceSettings(this.options.settingsFile),
          this.settings.knownSongs,
        )
      : this.settings;
    const read = LOCAL_SOURCES.flatMap((source) => {
      const entry = this.entries[source];
      return entry.path === null ? [] : entry.adapter.readFolders(entry.path);
    });
    return { settings, read };
  }

  /** Serves `ord://stable/...` and `ord://lazer/...` (see `LocalFileResolver`). */
  async resolve(
    source: LocalSource,
    kind: LibraryKind,
    segments: readonly string[],
  ): Promise<OrdResolution> {
    await this.start();
    const items = this.entries[source].items;
    if (items === null) return fail(404, 'installation not available');
    return items.resolve(kind, segments, this.listings);
  }

  // ---- Scans ---------------------------------------------------------------------

  /** The items of `source`'s index; rejects with `SOURCE_UNAVAILABLE` when it has none. */
  private available(source: LocalSource): SourceItems {
    const { items } = this.entries[source];
    if (items === null) {
      throw new OrdError(
        'SOURCE_UNAVAILABLE',
        `The osu! ${source} folder cannot be read right now.`,
      );
    }
    return items;
  }

  /** Recomputes what the lists look like; returns the kinds that changed. */
  private updateLists(): LibraryKind[] {
    const changed = new Set<LibraryKind>();
    for (const source of LOCAL_SOURCES) {
      const skins = this.listSkins(source);
      const entry = this.entries[source];
      if (entry.path !== null) {
        const listed = skins.map(({ id, name }) => ({ id: id.slice(source.length + 1), name }));
        this.skins[source].read(entry.path, listed, entry.heldSkins());
      }
      const next = listsFingerprint(this.listBeatmapSets(source), skins, this.listReplays(source));
      for (const kind of ['songs', 'skins', 'replays'] as const) {
        if (this.lists[source][kind] !== next[kind]) changed.add(kind);
      }
      this.lists[source] = next;
    }
    return [...changed];
  }

  private statusOf(entry: SourceEntry): LocalSourceStatus {
    const setting = this.settings[entry.source];
    const counts = entry.items?.counts;
    const status: LocalSourceStatus = {
      source: entry.source,
      mode: setting.mode,
      path: entry.path,
      state: entry.shownState(),
      scannedAt: entry.scannedAt,
      counts: {
        beatmapSets: counts?.beatmapSets ?? 0,
        skins: counts?.skins ?? 0,
        replays: counts?.replays ?? 0,
      },
      ...entry.adapter.statusDetails(),
      ...(setting.chooseAgain ? { chooseAgain: true } : {}),
      ...(this.settings.newerFile ? { newerFile: true } : {}),
    };
    if (entry.problem !== null) status.problem = entry.problem;
    return status;
  }

  /** Tells the listener; a listener that throws must not break a start or a scan. */
  private emitStatus(): void {
    try {
      this.options.onStatus?.(this.statuses());
    } catch (error) {
      this.warn('A listener of the osu! source states failed.', error);
    }
  }

  private emitProgress(source: LocalSource, progress: ScanProgress): void {
    try {
      this.options.onProgress?.(source, progress);
    } catch (error) {
      this.warn('A listener of the scan progress failed.', error);
    }
  }

  /** Tells the listener which kinds of lists changed, if any (see {@link emitStatus}). */
  private emitChange(kinds: LibraryKind[]): void {
    if (kinds.length === 0) return;
    try {
      this.options.onChange?.(kinds);
    } catch (error) {
      this.warn('A listener of the library changes failed.', error);
    }
  }
}
