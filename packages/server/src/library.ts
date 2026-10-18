import { mkdir, rm } from 'node:fs/promises';
import type {
  BeatmapSetInfo,
  BeatmapSetManifest,
  ImportResult,
  SkinInfo,
  SkinManifest,
} from '@ord/core';
import type { DataPaths } from './data-dir.ts';
import { OrdError, toIpcError } from './errors.ts';
import { Importer, restoreParkedData } from './import/importer.ts';
import { DEFAULT_IMPORT_LIMITS } from './import/limits.ts';
import type { ImportLimits } from './import/limits.ts';
import { BuiltinSkinLibrary, SkinLibrary } from './library/skins.ts';
import { SongLibrary } from './library/songs.ts';

/**
 * Access to the imported beatmap sets and skins (and the built-in skins).
 * Methods reject with an {@link OrdError} for expected failures such as an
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
  /** Imports `.osz` / `.osk` archives; one result per path, in order. Never rejects for a single bad file. */
  importPaths(paths: readonly string[]): Promise<ImportResult[]>;
}

/**
 * Receives problems worth logging. These messages stay on this machine and
 * may name files; they are never sent to the renderer.
 */
export interface LibraryLogger {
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
}

const consoleLogger: LibraryLogger = {
  warn: (message, error) => console.warn(message, ...(error === undefined ? [] : [error])),
  error: (message, error) => console.error(message, ...(error === undefined ? [] : [error])),
};

/**
 * Opens the library: recovers from imports interrupted by a crash, clears the
 * scratch folder, creates missing folders and loads everything into memory.
 * A single unreadable beatmap set or skin is left out (and logged) instead of
 * failing the whole library.
 */
export async function openLibrary(options: LibraryOptions): Promise<LibraryService> {
  const { paths } = options;
  const logger = options.logger ?? consoleLogger;
  const limits: ImportLimits = { ...DEFAULT_IMPORT_LIMITS, ...options.limits };

  // Leftovers of imports interrupted by a crash are never valid, except
  // replaced data that was parked and never superseded.
  await restoreParkedData(paths);
  await rm(paths.tmp, { recursive: true, force: true });
  await Promise.all([
    mkdir(paths.songs, { recursive: true }),
    mkdir(paths.skins, { recursive: true }),
    mkdir(paths.tmp, { recursive: true }),
  ]);

  const songs = new SongLibrary(paths.songs);
  const skins = new SkinLibrary(paths.skins);
  const builtinSkins = new BuiltinSkinLibrary(options.builtinSkins);
  const [songProblems, skinProblems, builtinProblems] = await Promise.all([
    songs.load(),
    skins.load(),
    builtinSkins.load(),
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

  const importer = new Importer({ paths, limits, songs, skins });

  return {
    listBeatmapSets: async () => songs.list(),
    listSkins: async () => [...builtinSkins.list(), ...skins.list()],
    beatmapSetManifest: async (id) => {
      const stored = songs.get(id);
      if (!stored) throw new OrdError('NOT_FOUND', 'Beatmap set not found.');
      return { id, files: stored.files };
    },
    skinManifest: async (id) => {
      const manifest = builtinSkins.manifest(id) ?? skins.manifest(id);
      if (!manifest) throw new OrdError('NOT_FOUND', 'Skin not found.');
      return manifest;
    },
    importPaths: async (filePaths) => {
      const results: ImportResult[] = [];
      for (const filePath of filePaths) {
        try {
          const { type, id } = await importer.importFile(filePath);
          results.push({ path: filePath, ok: true, type, id });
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
