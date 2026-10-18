import type { BeatmapSetInfo, BeatmapSetManifest, ImportResult, SkinInfo, SkinManifest } from '@ord/core';
import type { DataPaths } from './data-dir.ts';
import { OrdError } from './errors.ts';

/**
 * Access to the imported beatmap sets and skins (and the built-in skins).
 * Methods reject with an {@link OrdError} for expected failures such as an
 * unknown id; any other rejection is treated as an internal error.
 */
export interface LibraryService {
  listBeatmapSets(): Promise<BeatmapSetInfo[]>;
  /** Includes the built-in skins (`builtin: true`). */
  listSkins(): Promise<SkinInfo[]>;
  /** Rejects with `NOT_FOUND` for an unknown id. */
  beatmapSetManifest(id: string): Promise<BeatmapSetManifest>;
  /** Rejects with `NOT_FOUND` for an unknown id. Works for built-in skins as well. */
  skinManifest(id: string): Promise<SkinManifest>;
  /** Imports `.osz` / `.osk` archives; one result per path, in order. Never rejects for a single bad file. */
  importPaths(paths: readonly string[]): Promise<ImportResult[]>;
}

export interface StubLibraryOptions {
  paths: DataPaths;
  /** Folder holding the built-in skins. */
  builtinSkins: string;
}

/**
 * A library with nothing in it, used until the importer exists: the lists are
 * empty, every lookup is `NOT_FOUND`, and every import fails with a clear
 * message.
 */
export function createStubLibrary(_options: StubLibraryOptions): LibraryService {
  return {
    listBeatmapSets: async () => [],
    listSkins: async () => [],
    beatmapSetManifest: async () => {
      throw new OrdError('NOT_FOUND', 'Beatmap set not found.');
    },
    skinManifest: async () => {
      throw new OrdError('NOT_FOUND', 'Skin not found.');
    },
    importPaths: async (paths) =>
      paths.map((path) => ({
        path,
        ok: false as const,
        error: { code: 'UNSUPPORTED_TYPE' as const, message: 'Importing is not available in this build yet.' },
      })),
  };
}
