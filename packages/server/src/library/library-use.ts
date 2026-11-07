/**
 * Checking that a folder can be used as the existing library folder (`library.checkUse`): it
 * must already be a library (made by this application, on this computer or another), and must
 * not overlap the other folders the application keeps apart. Changes nothing.
 */

import { readdir, stat } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import path from 'node:path';
import type { UseCheck, UseProblem } from '@ord/core';
import {
  caseInsensitiveAt,
  folderContains,
  overlapsAny,
  realPathOf,
} from '../installs/folder-overlap.ts';
import { isFolder } from './library-setting.ts';

export const USE_PROBLEM_MESSAGES: Readonly<Record<UseProblem, string>> = {
  fixed: 'The library folder is fixed and cannot be changed.',
  same: 'That is the library folder already in use.',
  notFolder: 'That is not a folder.',
  unreadable: 'That folder cannot be read.',
  notLibrary:
    'That folder is not a library: it lacks the songs, skins and replays folders a library has.',
  overlapsOsu: 'The library cannot be inside an osu! folder, or hold one.',
  overlapsCache: 'The library cannot overlap the application’s cache folder.',
  overlapsLibrary: 'That folder is inside the library in use, or holds it.',
};

/** The folders (not files) a library folder always has; one that lacks them is not a library. */
const LIBRARY_FOLDERS = ['songs', 'skins', 'replays'] as const;

/** How many entries of `folder` `accept` takes; zero when it cannot be read. */
async function countEntries(folder: string, accept: (entry: Dirent) => boolean): Promise<number> {
  try {
    return (await readdir(folder, { withFileTypes: true })).filter(accept).length;
  } catch {
    return 0;
  }
}

/** What {@link checkUse} needs to know of the application. */
export interface UseContext {
  /** The library folder is fixed (`ORD_DATA_DIR`). */
  fixed: boolean;
  /** The library folder in use. */
  libraryPath: string;
  cacheDir: string;
  /** The folders read from the local osu! installations. */
  osuFolders(): Promise<string[]>;
  /** Whether two paths are the same folder (links and case resolved). */
  same(a: string, b: string): Promise<boolean>;
}

/** The check of `target` (absolute and normalised); the first problem is the one reported. */
export async function checkUse(target: string, context: UseContext): Promise<UseCheck> {
  const holds = { songs: 0, skins: 0, replays: 0, projects: 0, layoutPresets: 0 };
  const answer = (problem: UseProblem | null): UseCheck => ({ target, problem, holds });
  if (context.fixed) return answer('fixed');
  if (await context.same(target, context.libraryPath).catch(() => false)) return answer('same');
  const info = await stat(target).catch(() => null);
  if (info === null || !info.isDirectory()) return answer('notFolder');
  try {
    await readdir(target);
  } catch {
    return answer('unreadable');
  }
  for (const name of LIBRARY_FOLDERS) {
    if (!(await isFolder(path.join(target, name)))) return answer('notLibrary');
  }
  if (await overlapsAny(await context.osuFolders(), target)) return answer('overlapsOsu');
  if (await overlapsAny([target], context.cacheDir)) return answer('overlapsCache');
  const [realLibrary, realTarget] = await Promise.all([
    realPathOf(context.libraryPath),
    realPathOf(target),
  ]);
  const caseInsensitive =
    (await caseInsensitiveAt(realLibrary)) || (await caseInsensitiveAt(realTarget));
  if (
    folderContains(realLibrary, realTarget, caseInsensitive) ||
    folderContains(realTarget, realLibrary, caseInsensitive)
  ) {
    return answer('overlapsLibrary');
  }
  const folders = (name: string) => countEntries(path.join(target, name), (e) => e.isDirectory());
  const files = (name: string, extension: string) =>
    countEntries(path.join(target, name), (e) => e.isFile() && e.name.endsWith(extension));
  holds.songs = await folders('songs');
  holds.skins = await folders('skins');
  holds.replays = await files('replays', '.osr');
  holds.projects = await files('projects', '.json');
  holds.layoutPresets = await files('layout-presets', '.json');
  return answer(null);
}
