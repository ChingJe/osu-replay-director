import { mkdir } from 'node:fs/promises';
import { formatLibraryId, parseLibraryId } from '@ord/core';
import type {
  BeatmapSetInfo,
  BeatmapSetManifest,
  ImportResult,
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
import { ReplayLibrary } from './library/replays.ts';
import { BuiltinSkinLibrary, SkinLibrary } from './library/skins.ts';
import { SongLibrary } from './library/songs.ts';

/**
 * Access to the imported beatmap sets, skins and replays (and the built-in skins).
 * Items are named by library ids (`imported:<folder>`, `builtin:<name>`; see
 * `LibraryRef` in `@ord/core`); ids of sources this library does not hold
 * (`stable:`, `lazer:`) are simply not found. Methods reject with an {@link OrdError} for expected failures such as an
 * unknown id; any other rejection is treated as an internal error.
 */
export interface LibraryService {
  listBeatmapSets(): Promise<BeatmapSetInfo[]>;
  /** Built-in skins (`builtin: true`) first, then the imported ones; each group sorted by name. */
  listSkins(): Promise<SkinInfo[]>;
  /** Rejects with `NOT_FOUND` for an unknown id. */
  beatmapSetManifest(id: string): Promise<BeatmapSetManifest>;
  /** Rejects with `NOT_FOUND` for an unknown id. Works for built-in skins as well. */
  skinManifest(id: string): Promise<SkinManifest>;
  /**
   * The imported replays, newest first; only those of the difficulty whose
   * `.osu` file has the MD5 `beatmapMd5` when it is given.
   */
  listReplays(beatmapMd5?: string): Promise<ReplayInfo[]>;
  /**
   * Imports `.osz` / `.osk` archives and `.osr` replays; one result per path, in order, with the
   * library id of each imported item. Never rejects for a single bad file.
   */
  importPaths(paths: readonly string[]): Promise<ImportResult[]>;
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

  return {
    listBeatmapSets: async () => songs.list().map((set) => ({ ...set, id: importedId(set.id) })),
    listSkins: async () => [
      ...builtinSkins.list(),
      ...skins.list().map((skin) => ({ ...skin, id: importedId(skin.id) })),
    ],
    beatmapSetManifest: async (id) => {
      const ref = parseLibraryId(id);
      const stored = ref?.source === 'imported' ? songs.get(ref.id) : undefined;
      if (!stored) throw new OrdError('NOT_FOUND', 'Beatmap set not found.');
      return { id: importedId(stored.id), files: stored.value.files };
    },
    skinManifest: async (id) => {
      const ref = parseLibraryId(id);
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
      replays.list(beatmapMd5).map(({ id, stored }) => ({ id: importedId(id), ...stored })),
    importPaths: async (filePaths) => {
      const results: ImportResult[] = [];
      for (const filePath of filePaths) {
        try {
          const { type, id } = await importer.importFile(filePath);
          options.onChange?.();
          results.push({ path: filePath, ok: true, type, id: importedId(id) });
        } catch (error) {
          const ipcError = toIpcError(error);
          if (ipcError.code === 'INTERNAL') logger.error(`Importing "${filePath}" failed.`, error);
          results.push({ path: filePath, ok: false, error: ipcError });
        }
      }
      return results;
    },
  };
}

/** The library id of the imported item stored under `name` (its folder, or a replay's id). */
function importedId(name: string): string {
  return formatLibraryId({ source: 'imported', id: name });
}
