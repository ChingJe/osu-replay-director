/**
 * The library's own items in one library folder: the imported beatmap sets, skins and replays,
 * loaded into memory, and the importer that adds to them. The library opens one for its
 * folder, and another when the folder moves.
 */

import { mkdir } from 'node:fs/promises';
import type { LibraryKind } from '@ord/core';
import type { DataPaths } from '../data-dir.ts';
import { Importer } from '../import/importer.ts';
import type { ImportLimits } from '../import/limits.ts';
import { recoverScratch } from '../import/scratch.ts';
import { ReplayLibrary } from './replays.ts';
import { SkinLibrary } from './skins.ts';
import { SongLibrary } from './songs.ts';

export interface ImportedItems {
  paths: DataPaths;
  songs: SongLibrary;
  skins: SkinLibrary;
  replays: ReplayLibrary;
  /** Adds items, one change at a time (deleting runs in its queue too). */
  importer: Importer;
}

/** Receives problems worth logging; the messages may name files of this machine. */
export type LibraryWarn = (message: string, error?: unknown) => void;

/**
 * Opens the items of the library folder `paths`: creates missing folders, recovers from
 * imports interrupted by a crash (leaving alone the work of imports still running in another
 * process) and loads everything. A single unreadable beatmap set, skin or replay is left out
 * (and logged) instead of failing the whole.
 */
export async function openImportedItems(
  paths: DataPaths,
  limits: ImportLimits,
  warn: LibraryWarn,
): Promise<ImportedItems> {
  await Promise.all([
    mkdir(paths.songs, { recursive: true }),
    mkdir(paths.skins, { recursive: true }),
    mkdir(paths.replays, { recursive: true }),
    mkdir(paths.scratch, { recursive: true }),
  ]);
  await recoverScratch(paths);

  const songs = new SongLibrary(paths.songs);
  const skins = new SkinLibrary(paths.skins);
  const replays = new ReplayLibrary(paths.replays, limits.maxReplayBytes);
  const [songProblems, skinProblems, replayProblems] = await Promise.all([
    songs.load(),
    skins.load(),
    replays.load(),
  ]);
  for (const problem of songProblems) {
    warn(
      problem.kind === 'skipped'
        ? `Beatmap set "${problem.setId}" could not be read and was left out.`
        : `Beatmap set "${problem.setId}" was rescanned but its meta.json could not be saved.`,
      problem.error,
    );
  }
  for (const problem of skinProblems) {
    warn(`Skin "${problem.skinId}" could not be read and was left out.`, problem.error);
  }
  for (const problem of replayProblems) {
    warn(
      problem.kind === 'skipped'
        ? `Replay "${problem.fileName}" could not be read and was left out.`
        : 'The replay index was rebuilt but could not be saved.',
      problem.error,
    );
  }

  const importer = new Importer({ paths, limits, songs, skins, replays, warn });
  return { paths, songs, skins, replays, importer };
}

/**
 * The folder of the imported set or skin `id`, or the file of the replay `id` (an id without
 * the source, in any case); null when there is no such item of `kind`.
 */
export function importedItemPath(
  items: ImportedItems,
  kind: LibraryKind,
  id: string,
): string | null {
  if (kind === 'songs') return items.songs.folder(id);
  if (kind === 'skins') return items.skins.folder(id);
  return items.replays.file(id);
}
