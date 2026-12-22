/**
 * Whether two folders overlap (one is the other or lies inside it), compared
 * by their real paths and with the file system's own case rules. The cache
 * must never be inside an osu! folder (it is written and cleaned), nor an
 * osu! folder inside the cache.
 */

import type { Stats } from 'node:fs';
import { readlink, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { folderContains } from '../inside.ts';

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException).code;
}

/**
 * Whether file names are compared without case by default on `platform`, for a folder at
 * `folder`: Windows, and Windows drives mounted under /mnt/<letter> in WSL (drvfs).
 * Used when probing the folder itself says nothing.
 */
export function defaultCaseInsensitive(platform: NodeJS.Platform, folder: string): boolean {
  if (platform === 'win32') return true;
  return platform === 'linux' && /^\/mnt\/[a-z](\/|$)/i.test(folder);
}

/**
 * Whether the file system holding `folder` (a real path) ignores case: the same path with the
 * case of its last name's letters flipped names the same file. An existing folder whose flipped
 * name does not exist means case matters. Falls back to `defaultCaseInsensitive` when `folder`
 * does not exist (yet), when its name has no letters (or letters that change length when
 * flipped), or when the probe fails otherwise.
 */
export async function caseInsensitiveAt(folder: string): Promise<boolean> {
  const name = path.basename(folder);
  const chars = [...name];
  const flippedChars = chars.map((c) =>
    c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase(),
  );
  const flipped = flippedChars.join('');
  // A name without letters says nothing, and one whose letters change length when flipped
  // ("ß" → "SS") cannot be compared name for name: assume the platform's usual behaviour,
  // which errs towards ignoring case (refusing more folders, never fewer).
  const comparable = flippedChars.every((c, i) => c.length === chars[i]!.length);
  if (flipped === name || !comparable) return defaultCaseInsensitive(process.platform, folder);
  let real: Stats;
  try {
    real = await stat(folder);
  } catch {
    // A folder that does not exist (yet) says nothing about its file system.
    return defaultCaseInsensitive(process.platform, folder);
  }
  try {
    const other = await stat(path.join(path.dirname(folder), flipped));
    return real.dev === other.dev && real.ino === other.ino;
  } catch (error) {
    // The folder exists but the flipped name does not: case matters here.
    if (errorCode(error) === 'ENOENT') return false;
    return defaultCaseInsensitive(process.platform, folder);
  }
}

/** How many links to places that are not there one path may go through (Linux allows as many). */
const MAX_BROKEN_LINKS = 40;

/**
 * Where the link `target` leads, one step, absolute; null when it is not a link. The folder that
 * holds it exists.
 */
async function linkTarget(target: string): Promise<string | null> {
  let link: string;
  try {
    link = await readlink(target);
  } catch {
    return null;
  }
  return path.resolve(await realpath(path.dirname(target)), link);
}

/**
 * The real path of `target`, which need not exist: where a file or folder made under that name
 * would be. Links are followed, also one to a place that is not there yet. Throws ELOOP for links
 * that lead to each other.
 */
export async function realPathOf(target: string): Promise<string> {
  const missing: string[] = [];
  let links = 0;
  let existing = path.resolve(target);
  for (;;) {
    try {
      return path.join(await realpath(existing), ...missing.reverse());
    } catch (error) {
      const parent = path.dirname(existing);
      if (errorCode(error) !== 'ENOENT' || parent === existing) throw error;
      const linked = await linkTarget(existing);
      if (linked !== null) {
        if (++links > MAX_BROKEN_LINKS) {
          throw Object.assign(new Error(`Too many links: ${target}`), { code: 'ELOOP' });
        }
        existing = linked;
        continue;
      }
      missing.push(path.basename(existing));
      existing = parent;
    }
  }
}

/**
 * Whether the absolute paths `a` and `b` name the same folder or one lies inside the other (see
 * {@link folderContains}).
 */
export function foldersOverlap(
  a: string,
  b: string,
  caseInsensitive: boolean,
  paths: path.PlatformPath = path,
): boolean {
  return (
    folderContains(b, a, caseInsensitive, paths) || folderContains(a, b, caseInsensitive, paths)
  );
}

/** {@link realPathOf}, or the path as it is given when it cannot be looked into. */
export async function realPathOrGiven(target: string): Promise<string> {
  try {
    return await realPathOf(target);
  } catch {
    return path.resolve(target);
  }
}

/** Whether `related` holds for any of `folders` and `other`, given by their real paths. */
async function anyRelated(
  folders: readonly string[],
  other: string,
  related: (folder: string, other: string, caseInsensitive: boolean) => boolean,
): Promise<boolean> {
  const otherReal = await realPathOrGiven(other);
  for (const folder of folders) {
    const real = await realPathOrGiven(folder);
    const caseInsensitive = (await caseInsensitiveAt(real)) || (await caseInsensitiveAt(otherReal));
    if (related(real, otherReal, caseInsensitive)) return true;
  }
  return false;
}

/** Whether any of `folders` overlaps `other` (see {@link foldersOverlap}). */
export function overlapsAny(folders: readonly string[], other: string): Promise<boolean> {
  return anyRelated(folders, other, foldersOverlap);
}

/** Whether `target` is one of `folders` or lies inside one (see {@link folderContains}). */
export function insideAny(folders: readonly string[], target: string): Promise<boolean> {
  return anyRelated(folders, target, folderContains);
}

/** Whether `target` is one of `folders`. */
export function isAny(folders: readonly string[], target: string): Promise<boolean> {
  return anyRelated(
    folders,
    target,
    (folder, other, caseInsensitive) =>
      folderContains(folder, other, caseInsensitive) &&
      folderContains(other, folder, caseInsensitive),
  );
}

/** Whether `a` and `b` are the same folder. Throws, unlike {@link isAny}, when one cannot be looked into. */
export async function sameFolder(a: string, b: string): Promise<boolean> {
  if (a === b) return true;
  const [realA, realB] = await Promise.all([realPathOf(a), realPathOf(b)]);
  const caseInsensitive = (await caseInsensitiveAt(realA)) || (await caseInsensitiveAt(realB));
  return (
    folderContains(realA, realB, caseInsensitive) && folderContains(realB, realA, caseInsensitive)
  );
}
