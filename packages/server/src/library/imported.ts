/**
 * The library's own items in one library folder: the imported beatmap sets, skins and replays,
 * loaded into memory, and the importer that adds to them. The library opens one for its
 * folder, and another when the folder moves.
 */

import { mkdir, stat } from 'node:fs/promises';
import type { LibraryKind } from '@ord/core';
import type { DataPaths } from '../data-dir.ts';
import { Importer } from '../import/importer.ts';
import type { ImportLimits } from '../model/limits.ts';
import { recoverScratch } from '../import/scratch.ts';
import { ReplayLibrary } from '../model/replays.ts';
import type { SkinRecord } from '../model/skin-record.ts';
import { SkinLibrary } from '../model/skins.ts';
import { SongLibrary } from '../model/songs.ts';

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
  skinRecord: SkinRecord,
  warn: LibraryWarn,
): Promise<ImportedItems> {
  const [skinsMade] = await Promise.all([
    mkdir(paths.skins, { recursive: true }),
    mkdir(paths.songs, { recursive: true }),
    mkdir(paths.replays, { recursive: true }),
    mkdir(paths.scratch, { recursive: true }),
  ]);
  await recoverScratch(paths, warn);

  const songs = new SongLibrary(paths.songs);
  const skins = new SkinLibrary(paths.root, paths.skins, skinRecord);
  const replays = new ReplayLibrary(paths.replays, limits.maxReplayBytes);
  await loadAll({ songs, skins, replays }, skinsMade !== undefined, warn);

  const importer = new Importer({ paths, limits, songs, skins, replays, warn });
  return { paths, songs, skins, replays, importer };
}

/**
 * Loads (or loads again) every set, skin and replay from their folders. A single unreadable one
 * is left out and logged instead of failing the whole.
 */
async function loadAll(
  { songs, skins, replays }: Pick<ImportedItems, 'songs' | 'skins' | 'replays'>,
  skinsMade: boolean,
  warn: LibraryWarn,
): Promise<void> {
  const [songProblems, skinProblems, replayProblems] = await Promise.all([
    songs.load(),
    skins.load(skinsMade),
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
}

/** What the lists of `items` hold, per kind, to tell whether reading them again changed them. */
function listings(items: ImportedItems): Record<LibraryKind, string> {
  return {
    songs: JSON.stringify(items.songs.list()),
    skins: JSON.stringify(items.skins.list()),
    replays: JSON.stringify(items.replays.list()),
  };
}

/**
 * Reads the library folder of `items` again, as at the start: folders and replay files put back
 * from outside (from the system's trash, say) are listed again, with their own `meta.json` when
 * it is valid, and those removed from outside are no longer listed. Returns the kinds whose
 * lists changed; none when the library folder itself is missing, which is logged and not made
 * again. Must not run while an import or a delete changes the folder (run it in the
 * importer's queue).
 */
export async function rereadImportedItems(
  items: ImportedItems,
  warn: LibraryWarn,
): Promise<LibraryKind[]> {
  const { paths } = items;
  // A library folder that is gone (a drive removed, say) is not made again, empty: the lists
  // stay as they are until it is back.
  const root = await stat(paths.root).catch(() => null);
  if (root === null || !root.isDirectory()) {
    warn('The library folder is missing, so it was not read again.');
    return [];
  }
  const before = listings(items);
  // A folder of one kind removed by hand is made again (empty), inside the library folder.
  const [skinsMade] = await Promise.all([
    mkdir(paths.skins, { recursive: true }),
    mkdir(paths.songs, { recursive: true }),
    mkdir(paths.replays, { recursive: true }),
  ]);
  await loadAll(items, skinsMade !== undefined, warn);
  const after = listings(items);
  return (['songs', 'skins', 'replays'] as const).filter((kind) => before[kind] !== after[kind]);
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
