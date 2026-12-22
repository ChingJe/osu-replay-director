/**
 * Whether two folders overlap (one is the other or lies inside it), compared
 * by their real paths and with the file system's own case rules. The cache
 * must never be inside an osu! folder (it is written and cleaned), nor an
 * osu! folder inside the cache.
 */

import type { Stats } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';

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

/** The real path of `target`, following links in the part of it that exists. */
export async function realPathOf(target: string): Promise<string> {
  const missing: string[] = [];
  let existing = path.resolve(target);
  for (;;) {
    try {
      return path.join(await realpath(existing), ...missing.reverse());
    } catch (error) {
      const parent = path.dirname(existing);
      if (errorCode(error) !== 'ENOENT' || parent === existing) throw error;
      missing.push(path.basename(existing));
      existing = parent;
    }
  }
}

/**
 * Whether the absolute paths `a` and `b` name the same folder or one lies inside the other.
 * A name that merely starts with ".." (a folder called "..cache") is inside; a path on another
 * drive is not.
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

/**
 * Whether the absolute path `child` is the folder `parent` or lies inside it, compared as
 * {@link foldersOverlap} compares.
 */
export function folderContains(
  parent: string,
  child: string,
  caseInsensitive: boolean,
  paths: path.PlatformPath = path,
): boolean {
  const norm = (p: string) => (caseInsensitive ? p.toLowerCase() : p);
  const relative = paths.relative(norm(parent), norm(child));
  if (relative === '') return true;
  if (paths.isAbsolute(relative)) return false; // another drive
  return relative !== '..' && !relative.startsWith(`..${paths.sep}`);
}

/** {@link realPathOf}, or the path as it is given when it cannot be looked into. */
async function realPathOrGiven(target: string): Promise<string> {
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
