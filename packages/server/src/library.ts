import { mkdir } from 'node:fs/promises';
import { LOCAL_SOURCES, formatLibraryId, isLocalSource, parseLibraryId } from '@ord/core';
import type {
  BeatmapSetInfo,
  BeatmapSetManifest,
  ImportResult,
  LocalSource,
  LocalSourceStatus,
  ReplayInfo,
  SkinInfo,
  SkinManifest,
} from '@ord/core';
import type { DataPaths } from './data-dir.ts';
import { OrdError, toIpcError } from './errors.ts';
import { Importer } from './import/importer.ts';
import { DEFAULT_IMPORT_LIMITS } from './import/limits.ts';
import type { ImportLimits } from './import/limits.ts';
import { recoverScratch } from './import/scratch.ts';
import { mergeBeatmapSets, mergeReplays } from './installs/merge.ts';
import type { LocalSources, SourceConfiguration } from './installs/sources.ts';
import { ReplayLibrary } from './library/replays.ts';
import { BuiltinSkinLibrary, SkinLibrary } from './library/skins.ts';
import { SongLibrary } from './library/songs.ts';
import { withPerformance } from './performance/library-hook.ts';
import type { PerformanceService } from './performance/service.ts';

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
  /** See the `sources.check` channel. */
  checkSources(): Promise<LocalSourceStatus[]>;
  /**
   * Imports `.osz` / `.osk` archives and `.osr` replays; one result per path, in order, with the
   * library id of each imported item. Never rejects for a single bad file.
   */
  importPaths(paths: readonly string[]): Promise<ImportResult[]>;
  /**
   * Imports a replay downloaded from the osu! website for the score `apiScoreId` (listed with
   * `ReplayInfo.apiScoreId`), as importing it from a file named `fileName` would; the result's
   * `path` is `fileName`. Never rejects for a bad replay.
   */
  importDownloadedReplay(
    bytes: Uint8Array,
    options: { fileName: string; apiScoreId: number },
  ): Promise<ImportResult>;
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
  /** The local osu! installations to list along with the imported items (started by the caller). */
  local?: LocalSources | null;
  /** Adds the computed star ratings and pp to the lists (see `performance/library-hook.ts`). */
  performance?: PerformanceService | null;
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
  const { paths } = options;
  const logger = options.logger ?? consoleLogger;
  const limits: ImportLimits = { ...DEFAULT_IMPORT_LIMITS, ...options.limits };

  await Promise.all([
    mkdir(paths.songs, { recursive: true }),
    mkdir(paths.skins, { recursive: true }),
    mkdir(paths.replays, { recursive: true }),
    mkdir(paths.scratch, { recursive: true }),
  ]);
  await recoverScratch(paths);

  const songs = new SongLibrary(paths.songs);
  const skins = new SkinLibrary(paths.skins);
  const builtinSkins = new BuiltinSkinLibrary(options.builtinSkins);
  const replays = new ReplayLibrary(paths.replays, limits.maxReplayBytes);
  const [songProblems, skinProblems, builtinProblems, replayProblems] = await Promise.all([
    songs.load(),
    skins.load(),
    builtinSkins.load(),
    replays.load(),
  ]);
  for (const problem of songProblems) {
    logger.warn(
      problem.kind === 'skipped'
        ? `Beatmap set "${problem.setId}" could not be read and was left out.`
        : `Beatmap set "${problem.setId}" was rescanned but its meta.json could not be saved.`,
      problem.error,
    );
  }
  for (const problem of [...skinProblems, ...builtinProblems]) {
    logger.warn(`Skin "${problem.skinId}" could not be read and was left out.`, problem.error);
  }

  for (const problem of replayProblems) {
    logger.warn(
      problem.kind === 'skipped'
        ? `Replay "${problem.fileName}" could not be read and was left out.`
        : 'The replay index was rebuilt but could not be saved.',
      problem.error,
    );
  }

  const importer = new Importer({
    paths,
    limits,
    songs,
    skins,
    replays,
    warn: (message, error) => logger.warn(message, error),
  });

  const local = options.local ?? null;
  /** One list per local installation, stable first (none without them). */
  /**
   * The local items, once the local installations have read their settings
   * and cached indexes (a request that comes before must not see defaults).
   */
  const localList = async <T>(
    list: (sources: LocalSources, source: LocalSource) => T[],
  ): Promise<T[][]> => {
    if (local === null) return [];
    await local.start();
    return LOCAL_SOURCES.map((source) => list(local, source));
  };
  /** The local installations; without them, their items are simply not found. */
  const withLocal = (notFound = 'Not found.'): LocalSources => {
    if (local === null) throw new OrdError('NOT_FOUND', notFound);
    return local;
  };

  const library: LibraryService = {
    listBeatmapSets: async () =>
      mergeBeatmapSets([
        songs.list().map((set) => ({ ...set, id: importedId(set.id) })),
        ...(await localList((sources, source) => sources.listBeatmapSets(source))),
      ]),
    listSkins: async () => [
      ...builtinSkins.list(),
      ...skins.list().map((skin) => ({ ...skin, id: importedId(skin.id) })),
      ...(await localList((sources, source) => sources.listSkins(source))).flat(),
    ],
    beatmapSetManifest: async (id) => {
      const ref = parseLibraryId(id);
      if (ref && isLocalSource(ref.source)) {
        return withLocal('Beatmap set not found.').beatmapSetManifest(ref.source, ref.id);
      }
      const stored = ref?.source === 'imported' ? songs.get(ref.id) : undefined;
      if (!stored) throw new OrdError('NOT_FOUND', 'Beatmap set not found.');
      return { id: importedId(stored.id), files: stored.value.files };
    },
    skinManifest: async (id) => {
      const ref = parseLibraryId(id);
      if (ref && isLocalSource(ref.source)) {
        return withLocal('Skin not found.').skinManifest(ref.source, ref.id);
      }
      let manifest: SkinManifest | undefined;
      if (ref?.source === 'builtin') {
        manifest = builtinSkins.manifest(id);
      } else if (ref?.source === 'imported') {
        const stored = skins.manifest(ref.id);
        manifest = stored && { ...stored, id: importedId(stored.id) };
      }
      if (!manifest) throw new OrdError('NOT_FOUND', 'Skin not found.');
      return manifest;
    },
    listReplays: async (beatmapMd5) =>
      mergeReplays([
        replays.list(beatmapMd5).map(({ id, stored }) => ({ id: importedId(id), ...stored })),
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
    checkSources: async () => (local === null ? [] : local.check()),
    importPaths: async (filePaths) => {
      const results: ImportResult[] = [];
      for (const filePath of filePaths) {
        try {
          const { type, id, change } = await importer.importFile(filePath);
          options.onChange?.();
          results.push({ path: filePath, ok: true, type, id: importedId(id), change });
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
        const { type, id, change } = await importer.importReplayBytes(bytes, fileName, apiScoreId);
        options.onChange?.();
        return { path: fileName, ok: true, type, id: importedId(id), change };
      } catch (error) {
        const ipcError = toIpcError(error);
        if (ipcError.code === 'INTERNAL') logger.error(`Importing "${fileName}" failed.`, error);
        return { path: fileName, ok: false, error: ipcError };
      }
    },
  };
  return withPerformance(library, options.performance ?? null);
}

/** The library id of the imported item stored under `name` (its folder, or a replay's id). */
function importedId(name: string): string {
  return formatLibraryId({ source: 'imported', id: name });
}
