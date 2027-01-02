import path from 'node:path';
import { LOCAL_SOURCES, formatLibraryId, isLocalSource, parseLibraryId } from '@ord/core';
import type {
  BeatmapSetInfo,
  BeatmapSetManifest,
  DeleteResult,
  ImportResult,
  LibraryItemKey,
  LibraryKind,
  LocalSource,
  LocalSourceStatus,
  ReplayInfo,
  SkinInfo,
  SkinManifest,
  SkinPresence,
  UnlistedSkin,
} from '@ord/core';
import { dataPaths } from '../data-dir.ts';
import type { DataPaths } from '../data-dir.ts';
import { OrdError, toIpcError } from '../errors.ts';
import { DEFAULT_IMPORT_LIMITS } from '../model/limits.ts';
import type { ImportLimits } from '../model/limits.ts';
import { mergeBeatmapSets, mergeReplays } from '../installs/merge.ts';
import type { LocalSources, SourceConfiguration } from '../installs/sources.ts';
import { deleteImportedItems } from './delete-items.ts';
import type { TrashItem } from '../fs/trash.ts';
import { folderOfImport } from '../import/importer.ts';
import type { ImportOptions } from '../import/importer.ts';
import { importedItemPath, openImportedItems, rereadImportedItems } from './imported.ts';
import { SkinRecord, skinRecordPath } from '../model/skin-record.ts';
import { BuiltinSkinLibrary } from '../model/skins.ts';

const GONE = 'That is not in the library any more.';
const BEATMAP_GONE = 'This beatmap is not in the library any more. Import it again to use it.';
const SKIN_GONE = 'This skin is not in the library any more. Import it again to use it.';

/**
 * Access to the library: the imported beatmap sets, skins and replays, the
 * built-in skins, and the items of the local osu! installations (when the
 * library has {@link LibraryOptions.local}). Items are named by library ids
 * (`imported:<folder>`, `builtin:<name>`, `stable:…`, `lazer:…`; see
 * `LibraryRef` in `@ord/core`). The same beatmap set or replay in several
 * sources is listed once (see `installs/merge.ts`). Methods reject with an
 * {@link OrdError} for expected failures such as an unknown id; any other
 * rejection is treated as an internal error.
 */
export interface LibraryService {
  listBeatmapSets(): Promise<BeatmapSetInfo[]>;
  /**
   * Built-in skins (`builtin: true`) first, then the imported ones, then
   * stable's and lazer's (`readOnly: true`); each group sorted by name.
   */
  listSkins(): Promise<SkinInfo[]>;
  /** Whether each of the skins `ids` can be read, is away or is gone, in the order of `ids`. */
  skinPresence(ids: readonly string[]): Promise<SkinPresence[]>;
  /** The skins listed once and not now, as far as is known; in each source the one listed last first. */
  unlistedSkins(): Promise<UnlistedSkin[]>;
  /**
   * Rejects with `NOT_FOUND` for an unknown id, and with `SOURCE_UNAVAILABLE`
   * for an item of a local installation that cannot be read right now.
   */
  beatmapSetManifest(id: string): Promise<BeatmapSetManifest>;
  /** Rejects like {@link beatmapSetManifest}. Works for built-in skins as well. */
  skinManifest(id: string): Promise<SkinManifest>;
  /**
   * The replays of every source, newest first; only those of the difficulty
   * whose `.osu` file has the MD5 `beatmapMd5` when it is given.
   */
  listReplays(beatmapMd5?: string): Promise<ReplayInfo[]>;
  /** The state of the local installations (none without {@link LibraryOptions.local}). */
  sources(): Promise<LocalSourceStatus[]>;
  /** See the `sources.configure` channel; `SOURCE_UNAVAILABLE` without local installations. */
  configureSource(configuration: SourceConfiguration): Promise<LocalSourceStatus>;
  /** See the `sources.rescan` channel. */
  rescan(sources?: readonly LocalSource[]): Promise<LocalSourceStatus[]>;
  /**
   * Reads the library folder's sets, skins and replays again, after the imports and deletes in
   * progress: items put back or removed from outside the application are listed or dropped.
   * Returns the kinds whose lists changed; nothing while the folder moves or after `halt`.
   */
  rereadImported(): Promise<LibraryKind[]>;
  /** See the `sources.check` channel. */
  checkSources(): Promise<LocalSourceStatus[]>;
  /** See the `sources.findSkins` channel. */
  findSkins(ids: readonly string[]): Promise<void>;
  /**
   * Imports `.osz` / `.osk` archives and `.osr` replays; one result per path, in order, with the
   * library id of each imported item. Never rejects for a single bad file.
   */
  importPaths(paths: readonly string[], options?: ImportOptions): Promise<ImportResult[]>;
  /**
   * What `library.listImportVideos` answers for `paths`: for each path, in order, the name of the
   * `.osz` set and the size of the videos its beatmaps name, or null when it holds none.
   */
  listImportVideos(paths: readonly string[]): Promise<({ name: string; bytes: number } | null)[]>;
  /**
   * Imports a replay downloaded from the osu! website for the score `apiScoreId` (listed with
   * `ReplayInfo.apiScoreId`), as importing it from a file named `fileName` would; the result's
   * `path` is `fileName`. Never rejects for a bad replay.
   */
  importDownloadedReplay(
    bytes: Uint8Array,
    options: { fileName: string; apiScoreId: number },
  ): Promise<ImportResult>;
  /**
   * Deletes imported items (see `library.delete`): `trash` moves each one's folder or file to
   * the system's trash, then the library forgets it. One result per item, in order.
   */
  deleteItems(items: readonly LibraryItemKey[], trash: TrashItem): Promise<DeleteResult[]>;
  /**
   * The folder or file of an item, to show in the system's file manager (see
   * `shell.showItem`): BAD_REQUEST for lazer items and built-in skins, NOT_FOUND for an item
   * that does not exist (or is not of `kind`), SOURCE_UNAVAILABLE as for manifests.
   */
  itemPath(item: LibraryItemKey): Promise<string>;
  /** The library folder in use. */
  dataDir(): string;
  /**
   * Runs `task` with the library to itself, for moving its folder: the imports and deletes in
   * progress end first, and new ones fail with LIBRARY_MOVING until it ends. Rejects with
   * LIBRARY_MOVING when such a task runs already.
   */
  exclusively<T>(task: () => Promise<T>): Promise<T>;
  /**
   * Opens the library folder `dataDir` and uses it from then on; only within {@link exclusively}.
   * With `move` it is a complete copy of the current one, which goes away; with `use` it is
   * another library. When it cannot be opened the library stays as it was and the error is thrown.
   */
  relocate(dataDir: string, kind: 'move' | 'use'): Promise<DataPaths>;
  /**
   * Refuses every change of the library (imports, deletes, moves) with RESTART_REQUIRED from
   * now on: a move left the library's folder unusable for this run.
   */
  halt(): void;
}

/**
 * Receives problems worth logging. These messages stay on this machine and
 * may name files; they are never sent to the renderer.
 */
interface LibraryLogger {
  warn(message: string, error?: unknown): void;
  error(message: string, error?: unknown): void;
}

export interface LibraryOptions {
  paths: DataPaths;
  /** The application's cache folder, for the record of the imported skins (kept nowhere without it). */
  cacheDir?: string;
  /**
   * Folder holding the built-in skins, one sub-folder per skin. It is only
   * read, and may be missing (then there are no built-in skins).
   */
  builtinSkins: string;
  /** Defaults to {@link DEFAULT_IMPORT_LIMITS}. */
  limits?: Partial<ImportLimits>;
  /** Defaults to the console. */
  logger?: LibraryLogger;
  /**
   * Called after each import that changed the stored files, for example to
   * drop cached directory listings of the folders being served.
   */
  onChange?: () => void;
  /** Rejects while the folder of one of `kinds` must not, or cannot, be written. */
  refuseWrites?: (kinds: readonly LibraryKind[]) => Promise<void>;
  /** The local osu! installations to list along with the imported items (started by the caller). */
  local?: LocalSources | null;
}

const consoleLogger: LibraryLogger = {
  warn: (message, error) => console.warn(message, ...(error === undefined ? [] : [error])),
  error: (message, error) => console.error(message, ...(error === undefined ? [] : [error])),
};

/**
 * Opens the library: creates missing folders, recovers from imports
 * interrupted by a crash (leaving alone the work of imports still running in
 * another process) and loads everything into memory. A single unreadable
 * beatmap set or skin is left out (and logged) instead of failing the whole
 * library.
 *
 * Only one process should use a library at a time; the application makes
 * sure of that for its own instances. A second process does not damage
 * imports in progress, but its in-memory view does not see the other's
 * changes.
 */
export async function openLibrary(options: LibraryOptions): Promise<LibraryService> {
  const logger = options.logger ?? consoleLogger;
  const limits: ImportLimits = { ...DEFAULT_IMPORT_LIMITS, ...options.limits };
  const warn = (message: string, error?: unknown) => logger.warn(message, error);

  const { cacheDir } = options;
  const skinRecord = new SkinRecord({
    file: cacheDir === undefined ? null : skinRecordPath(cacheDir, 'imported'),
    warn,
  });
  const builtinSkins = new BuiltinSkinLibrary(options.builtinSkins);
  const [opened, builtinProblems] = await Promise.all([
    openImportedItems(options.paths, limits, skinRecord, warn),
    builtinSkins.load(),
  ]);
  for (const problem of builtinProblems) {
    logger.warn(`Skin "${problem.skinId}" could not be read and was left out.`, problem.error);
  }
  /** The imported items of the library folder in use (replaced when the folder moves). */
  let imported = opened;
  /** A task has the library to itself (see `exclusively`). */
  let exclusive = false;
  /** A move left the folder unusable: nothing changes the library until the next start. */
  let halted = false;
  const restartRequired = () =>
    new OrdError(
      'RESTART_REQUIRED',
      'The library folder could not be switched; restart the application to use the library.',
    );
  const refuseWhileExclusive = (): void => {
    if (halted) throw restartRequired();
    if (exclusive) {
      throw new OrdError('LIBRARY_MOVING', 'The library is being moved; try again afterwards.');
    }
  };
  /** The changes (imports, deletes) running, and who waits for there to be none. */
  let changing = 0;
  const unchanged: (() => void)[] = [];
  /** Runs a change of the library's files, refused while a task has the library to itself. */
  const change = async <T>(kinds: readonly LibraryKind[], task: () => Promise<T>): Promise<T> => {
    refuseWhileExclusive();
    changing++;
    try {
      await options.refuseWrites?.(kinds);
      return await task();
    } finally {
      changing--;
      if (changing === 0) for (const resolve of unchanged.splice(0)) resolve();
    }
  };

  const local = options.local ?? null;
  /**
   * The local items, one list per installation (none without them), once they have read
   * their settings and cached indexes (a request that comes before must not see defaults).
   */
  const localList = async <T>(
    list: (sources: LocalSources, source: LocalSource) => T[],
  ): Promise<T[][]> => {
    if (local === null) return [];
    await local.start();
    return LOCAL_SOURCES.map((source) => list(local, source));
  };
  /** The local installations; without them, their items are simply not found. */
  const withLocal = (notFound = GONE): LocalSources => {
    if (local === null) throw new OrdError('NOT_FOUND', notFound);
    return local;
  };

  const library: LibraryService = {
    listBeatmapSets: async () =>
      mergeBeatmapSets([
        imported.songs.list().map((set) => ({ ...set, id: importedId(set.id) })),
        ...(await localList((sources, source) => sources.listBeatmapSets(source))),
      ]),
    listSkins: async () => [
      ...builtinSkins.list(),
      ...imported.skins.list().map((skin) => ({ ...skin, id: importedId(skin.id) })),
      ...(await localList((sources, source) => sources.listSkins(source))).flat(),
    ],
    skinPresence: (ids) =>
      Promise.all(
        ids.map((id) => {
          const ref = parseLibraryId(id);
          if (ref?.source === 'builtin') return builtinSkins.presence(ref.id);
          if (ref?.source === 'imported') return imported.skins.presence(ref.id);
          const unknown: SkinPresence = { state: 'away', name: null, reason: 'unreadable' };
          return ref && local ? local.skinPresence(ref.source, ref.id) : unknown;
        }),
      ),
    unlistedSkins: async () => [
      ...imported.skins.unlisted().map((skin) => ({ ...skin, id: importedId(skin.id) })),
      ...(await localList((sources, source) => sources.unlistedSkins(source))).flat(),
    ],
    beatmapSetManifest: async (id) => {
      const ref = parseLibraryId(id);
      if (ref && isLocalSource(ref.source)) {
        return withLocal(BEATMAP_GONE).beatmapSetManifest(ref.source, ref.id);
      }
      const stored = ref?.source === 'imported' ? imported.songs.get(ref.id) : undefined;
      if (!stored) throw new OrdError('NOT_FOUND', BEATMAP_GONE);
      await local?.start();
      return {
        id: importedId(stored.id),
        files: stored.value.files,
        ...local?.songOffset(stored.value.meta.difficulties.map(({ md5 }) => md5)),
      };
    },
    skinManifest: async (id) => {
      const ref = parseLibraryId(id);
      if (ref && isLocalSource(ref.source)) {
        return withLocal(SKIN_GONE).skinManifest(ref.source, ref.id);
      }
      let manifest: SkinManifest | undefined;
      if (ref?.source === 'builtin') {
        manifest = builtinSkins.manifest(id);
      } else if (ref?.source === 'imported') {
        const stored = imported.skins.manifest(ref.id);
        manifest = stored && { ...stored, id: importedId(stored.id) };
      }
      if (!manifest) throw new OrdError('NOT_FOUND', SKIN_GONE);
      return manifest;
    },
    listReplays: async (beatmapMd5) =>
      mergeReplays([
        imported.replays
          .list(beatmapMd5)
          .map(({ id, stored }) => ({ id: importedId(id), ...stored })),
        ...(await localList((sources, source) => sources.listReplays(source, beatmapMd5))),
      ]),
    sources: async () => (local === null ? [] : local.currentStatuses()),
    configureSource: async (configuration) => {
      if (local === null) {
        throw new OrdError('SOURCE_UNAVAILABLE', 'Local osu! installations are not read.');
      }
      return local.configure(configuration);
    },
    rescan: async (sources) => (local === null ? [] : local.rescan(sources)),
    rereadImported: async () => {
      if (halted || exclusive) return [];
      const kinds = await change(['songs', 'skins', 'replays'], () =>
        imported.importer.exclusive(() => rereadImportedItems(imported, warn)),
      );
      if (kinds.length > 0) options.onChange?.();
      return kinds;
    },
    checkSources: async () => (local === null ? [] : local.check()),
    findSkins: async (ids) => {
      const refs = ids.flatMap((id) => parseLibraryId(id) ?? []);
      await Promise.all(
        LOCAL_SOURCES.map((source) => {
          const own = refs.filter((ref) => ref.source === source).map((ref) => ref.id);
          return own.length === 0 ? undefined : local?.findSkins(source, own);
        }),
      );
    },
    listImportVideos: async (filePaths) => {
      const offers: ({ name: string; bytes: number } | null)[] = [];
      for (const filePath of filePaths) {
        const found = await imported.importer.beatmapVideos(filePath);
        const bytes = found === null ? 0 : [...found.files.values()].reduce((a, b) => a + b, 0);
        const name = found?.name ?? path.basename(filePath.replaceAll('\\', '/'), '.osz');
        offers.push(found === null || found.files.size === 0 ? null : { name, bytes });
      }
      return offers;
    },
    importPaths: async (filePaths, importOptions) => {
      const results: ImportResult[] = [];
      for (const filePath of filePaths) {
        try {
          const {
            type,
            id,
            change: result,
          } = await change([folderOfImport(filePath)], () =>
            imported.importer.importFile(filePath, importOptions),
          );
          options.onChange?.();
          results.push({ path: filePath, ok: true, type, id: importedId(id), change: result });
        } catch (error) {
          const ipcError = toIpcError(error);
          if (ipcError.code === 'INTERNAL') logger.error(`Importing "${filePath}" failed.`, error);
          results.push({ path: filePath, ok: false, error: ipcError });
        }
      }
      return results;
    },
    importDownloadedReplay: async (bytes, { fileName, apiScoreId }) => {
      try {
        const {
          type,
          id,
          change: result,
        } = await change(['replays'], () =>
          imported.importer.importReplayBytes(bytes, fileName, apiScoreId),
        );
        options.onChange?.();
        return { path: fileName, ok: true, type, id: importedId(id), change: result };
      } catch (error) {
        const ipcError = toIpcError(error);
        if (ipcError.code === 'INTERNAL') logger.error(`Importing "${fileName}" failed.`, error);
        return { path: fileName, ok: false, error: ipcError };
      }
    },
    deleteItems: async (items, trash) => {
      if (halted || exclusive) {
        const error = toIpcError(
          halted
            ? restartRequired()
            : new OrdError('LIBRARY_MOVING', 'The library is being moved.'),
        );
        return items.map((item) => ({ kind: item.kind, id: item.id, ok: false, error }));
      }
      const results = await change([...new Set(items.map(({ kind }) => kind))], () =>
        deleteImportedItems(imported, items, trash, warn),
      );
      if (results.some((result) => result.ok)) options.onChange?.();
      return results;
    },
    itemPath: async (item) => {
      const ref = parseLibraryId(item.id);
      if (ref?.source === 'lazer' || ref?.source === 'builtin') {
        throw new OrdError('BAD_REQUEST', 'This item has no folder to show.');
      }
      if (ref?.source === 'stable') return withLocal().itemPath('stable', item.kind, ref.id);
      const found =
        ref?.source === 'imported' ? importedItemPath(imported, item.kind, ref.id) : null;
      if (found === null) throw new OrdError('NOT_FOUND', GONE);
      return found;
    },
    dataDir: () => imported.paths.root,
    exclusively: async (task) => {
      refuseWhileExclusive();
      exclusive = true;
      try {
        // The imports and deletes under way end first.
        if (changing > 0) await new Promise<void>((resolve) => unchanged.push(resolve));
        return await task();
      } finally {
        exclusive = false;
      }
    },
    halt: () => {
      halted = true;
    },
    relocate: async (dataDir, kind) => {
      if (!exclusive) throw new Error('The library can only be relocated while it is exclusive.');
      const from = imported.paths.root;
      imported = await openImportedItems(dataPaths(dataDir), limits, skinRecord, warn);
      if (kind === 'move') skinRecord.moved(from, imported.paths.root);
      options.onChange?.();
      return imported.paths;
    },
  };
  return library;
}

/** The library id of the imported item stored under `name` (its folder, or a replay's id). */
function importedId(name: string): string {
  return formatLibraryId({ source: 'imported', id: name });
}
