/**
 * The skins of a stable installation: every folder of its `Skins` folder,
 * named by its `skin.ini` (or, without one, by the folder's name).
 */

import type { Dirent } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { foldName, isSafeSegment, parseSkinIni } from '@ord/core';
import { readSkinIni } from '../../model/skin-ini-file.ts';
import type { ProgressListener } from '../scan-progress.ts';
import type { StableSkin } from './stable-cache.ts';

export interface SkinsResult {
  /** In folder name order. */
  skins: StableSkin[];
  /** Every name in the folder, folded; null when the folder could not be listed. */
  held: ReadonlySet<string> | null;
  counts: {
    /** Skins read now (the rest came from the cache). */
    readNow: number;
    /** Folders left out: names unsafe in `ord://` URLs, or equal to an earlier one but for case. */
    skipped: number;
    /** Folders that could not be read. */
    unreadable: number;
  };
}

export interface SkinsOptions {
  skinsPath: string;
  cached: readonly StableSkin[];
  /** Read every `skin.ini` again: editing one in place does not change its folder's time. */
  force: boolean;
  signal?: AbortSignal | undefined;
  onProgress: ProgressListener;
  warn: (message: string, error?: unknown) => void;
}

/** The name and author of the skin in `dir`, from a `skin.ini` at its top (any case). */
async function readSkin(
  dir: string,
  folder: string,
  mtimeMs: number,
  warn: (message: string) => void,
): Promise<StableSkin> {
  const ini = (await readdir(dir, { withFileTypes: true })).find(
    (entry) => entry.isFile() && foldName(entry.name) === 'skin.ini',
  );
  if (ini === undefined) return { folder, mtimeMs, name: folder, author: '' };
  const text = await readSkinIni(path.join(dir, ini.name), warn);
  if (text === null) return { folder, mtimeMs, name: folder, author: '' };
  const { general } = parseSkinIni(text);
  return { folder, mtimeMs, name: general.name || folder, author: general.author };
}

/**
 * Lists the skin folders, reading `skin.ini` again only for folders whose
 * modification time changed since `cached` (or all of them with `force`). A
 * missing `Skins` folder means no skins.
 */
export async function indexSkins(options: SkinsOptions): Promise<SkinsResult> {
  const { skinsPath, signal, onProgress, warn } = options;
  const counts: SkinsResult['counts'] = { readNow: 0, skipped: 0, unreadable: 0 };
  let entries: Dirent[];
  try {
    entries = await readdir(skinsPath, { withFileTypes: true });
  } catch {
    return { skins: [], held: null, counts };
  }
  const names = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const cached = new Map(options.cached.map((skin) => [skin.folder, skin]));
  const seen = new Set<string>();
  const skins: StableSkin[] = [];
  onProgress({ phase: 'skins', done: 0, total: names.length });
  for (const [done, folder] of names.entries()) {
    signal?.throwIfAborted();
    if (!isSafeSegment(folder) || seen.has(foldName(folder))) {
      counts.skipped++;
    } else {
      seen.add(foldName(folder));
      const dir = path.join(skinsPath, folder);
      try {
        const { mtimeMs } = await stat(dir);
        const known = cached.get(folder);
        if (known !== undefined && known.mtimeMs === mtimeMs && !options.force) {
          skins.push(known);
        } else {
          skins.push(
            await readSkin(dir, folder, mtimeMs, (message) => warn(`${message} (${folder})`)),
          );
          counts.readNow++;
        }
      } catch (error) {
        counts.unreadable++;
        warn(`The skin folder "${folder}" could not be read and was left out.`, error);
      }
    }
    onProgress({ phase: 'skins', done: done + 1, total: names.length });
  }
  return { skins, held: new Set(entries.map((entry) => foldName(entry.name))), counts };
}
