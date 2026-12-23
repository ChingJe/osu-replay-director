/**
 * Setting aside a file the application cannot use, so that what the user might want to recover is
 * never overwritten: it is renamed to `<name>.damaged`, or `<name>.damaged-2`, `-3`, ... when an
 * earlier file was set aside already. A file that is to stay in its place until it is written anew
 * is copied to such a name instead ({@link keepCopy}).
 */

import { constants, copyFile, readFile, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { writeFileAtomic } from './atomic-write.ts';

/** Why it is kept: it cannot be read, a newer version made it, or it is the unreadable part of a file in use. */
type AsideReason = 'damaged' | 'newer' | 'unreadable';

const asideNameOf = (file: string, n: number, reason: AsideReason = 'damaged'): string =>
  n === 1 ? `${file}.${reason}` : `${file}.${reason}-${n}`;

/** `part`: what to keep in place of the whole file. */
export async function keepCopy(
  file: string,
  reason: AsideReason = 'damaged',
  part?: string,
): Promise<string> {
  const contents = part === undefined ? await readFile(file) : Buffer.from(part);
  for (let n = 1; ; n++) {
    const target = asideNameOf(file, n, reason);
    const kept = await readFile(target).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (kept?.equals(contents) === true) return target;
    if (kept !== null) continue;
    if (part === undefined) await copyFile(file, target, constants.COPYFILE_EXCL);
    else await writeFileAtomic(target, part);
    return target;
  }
}

/** The name of the file that a copy named `name` was kept of; null for any other name. */
export function asideOriginal(name: string): string | null {
  return /^(.+)\.(?:damaged|newer|unreadable)(?:-[1-9]\d*)?$/.exec(name)?.[1] ?? null;
}

/** Renames `file` to the first free `.damaged` name; resolves to that name. */
export async function setAside(file: string): Promise<string> {
  for (let n = 1; ; n++) {
    const target = asideNameOf(file, n);
    const taken = await stat(target).then(
      () => true,
      () => false,
    );
    if (!taken) {
      await rename(file, target);
      return target;
    }
  }
}

/** The copies of `file` kept for `reason`, in the order they were made. */
export async function asideCopies(file: string, reason: AsideReason): Promise<string[]> {
  const folder = path.dirname(file);
  const base = path.basename(file);
  return (await readdir(folder))
    .map((name) => ({ name, n: asideNumber(name, base, reason) ?? 0 }))
    .filter(({ n }) => n > 0)
    .sort((a, b) => a.n - b.n)
    .map(({ name }) => path.join(folder, name));
}

/** How a copy of `file` kept for `reason` is numbered (`.damaged` is 1); null for any other name. */
function asideNumber(name: string, base: string, reason: AsideReason = 'damaged'): number | null {
  const prefix = `${base}.${reason}`;
  if (name === prefix) return 1;
  if (!name.startsWith(`${prefix}-`)) return null;
  const suffix = name.slice(prefix.length + 1);
  return /^[1-9]\d*$/.test(suffix) && Number(suffix) >= 2 ? Number(suffix) : null;
}

/**
 * Keeps the `keep` most recently set aside copies of `file` and removes the older ones (a file
 * set aside again and again would otherwise pile up for ever). The newest is the one with the
 * latest modification time, the higher number on a tie.
 *
 * `onError` is called with a copy that could not be removed, after which the others are still
 * tried; without it the first failure is thrown. Resolves to the number of copies removed.
 */
export async function pruneAside(
  file: string,
  keep: number,
  onError?: (copy: string, error: unknown) => void,
): Promise<number> {
  const folder = path.dirname(file);
  const base = path.basename(file);
  let names: string[];
  try {
    names = await readdir(folder);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0;
    throw error;
  }
  const copies: { name: string; n: number; mtimeMs: number }[] = [];
  for (const name of names) {
    const n = asideNumber(name, base);
    if (n === null) continue;
    const info = await stat(path.join(folder, name)).catch(() => null);
    if (info?.isFile() === true) copies.push({ name, n, mtimeMs: info.mtimeMs });
  }
  copies.sort((a, b) => b.mtimeMs - a.mtimeMs || b.n - a.n);
  let removed = 0;
  for (const copy of copies.slice(Math.max(0, keep))) {
    const target = path.join(folder, copy.name);
    try {
      await rm(target, { force: true });
      removed++;
    } catch (error) {
      if (onError === undefined) throw error;
      onError(target, error);
    }
  }
  return removed;
}
