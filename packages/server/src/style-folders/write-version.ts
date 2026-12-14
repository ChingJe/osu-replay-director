/**
 * Putting a version of a style back into its folder, so that whoever edits the folder goes on
 * from it. The only place this feature writes in the person's folder, and it writes only names a
 * style pack may hold (`style.json`, `LICENSE.txt`, `preview.png`, files of `images/` and
 * `fonts/` named as a pack names them): any other file the folder has (the guide, the schemas,
 * what an editor or version control keeps) is left as it is, links are never followed, and
 * `images` and `fonts` must be plain folders.
 *
 * The order is the one that leaves the folder usable at every moment as far as it can: the
 * pictures and fonts first, then the ones the version does not have removed, `style.json` last.
 * Each file is written to a temporary file that takes the old one's place, and a file that
 * already holds the very bytes is not written at all. A failure names the file and stops; what is
 * in the folder then is read like any other change.
 */

import { lstat, mkdir, readFile, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { STYLE_PACK_JSON_NAME, styleEntryKind } from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';

/** The folders a style may hold files in. */
const PACK_FOLDERS = ['images', 'fonts'] as const;

/** A failure, with the file it is about (relative to the folder). */
export class WriteProblem extends Error {
  readonly file: string;

  constructor(file: string, reason: string) {
    super(`${file}: ${reason}`);
    this.name = 'WriteProblem';
    this.file = file;
  }
}

/** What a failure of the file system says in words: `could not be written` or `removed`, and why when it is known. */
function reason(error: unknown, done: 'written' | 'removed' = 'written'): string {
  const failed = `could not be ${done}`;
  switch ((error as NodeJS.ErrnoException | null)?.code) {
    case 'ENOSPC':
      return `${failed}: the drive is full`;
    case 'EACCES':
    case 'EPERM':
      return `${failed}: it is not allowed`;
    case 'EROFS':
      return `${failed}: the place is read-only`;
    case 'EBUSY':
      return `${failed}: it is in use`;
    default:
      return failed;
  }
}

/** The kind of what is at `file`: a plain file, a plain folder, something else, or nothing. */
async function kindAt(file: string): Promise<'file' | 'folder' | 'other' | 'nothing'> {
  try {
    const info = await lstat(file);
    return info.isFile() ? 'file' : info.isDirectory() ? 'folder' : 'other';
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'nothing';
    throw error;
  }
}

/** Whether the plain file `file` holds exactly `content`. */
async function holds(file: string, content: Uint8Array): Promise<boolean> {
  const info = await lstat(file);
  if (info.size !== content.length) return false;
  return Buffer.from(content).equals(await readFile(file));
}

/** Writes `content` to `name` of `root` unless it holds that already; refuses what is not a plain file. */
async function put(root: string, name: string, content: Uint8Array): Promise<void> {
  const target = path.join(root, ...name.split('/'));
  try {
    const kind = await kindAt(target);
    if (kind === 'folder' || kind === 'other') throw new WriteProblem(name, 'is not a plain file');
    if (kind === 'file' && (await holds(target, content))) return;
    await writeFileAtomic(target, content);
  } catch (error) {
    throw error instanceof WriteProblem ? error : new WriteProblem(name, reason(error));
  }
}

/** Makes sure `images` and `fonts` are plain folders where `files` needs them (made when missing). */
async function prepareFolders(root: string, files: ReadonlyMap<string, Uint8Array>): Promise<void> {
  for (const folder of PACK_FOLDERS) {
    const place = path.join(root, folder);
    let kind: Awaited<ReturnType<typeof kindAt>>;
    try {
      kind = await kindAt(place);
    } catch (error) {
      throw new WriteProblem(folder, reason(error));
    }
    if (kind === 'file' || kind === 'other') throw new WriteProblem(folder, 'is not a folder');
    if (kind === 'nothing' && [...files.keys()].some((name) => name.startsWith(`${folder}/`))) {
      try {
        await mkdir(place);
      } catch (error) {
        throw new WriteProblem(folder, reason(error));
      }
    }
  }
}

/** The names a style pack may hold that the folder has and `files` does not. */
async function surplus(root: string, files: ReadonlyMap<string, Uint8Array>): Promise<string[]> {
  const found: string[] = [];
  const candidates = ['LICENSE.txt', 'preview.png'];
  for (const folder of PACK_FOLDERS) {
    let names: string[];
    try {
      names = await readdir(path.join(root, folder));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw new WriteProblem(folder, reason(error));
    }
    candidates.push(...names.map((name) => `${folder}/${name}`));
  }
  for (const name of candidates) {
    if (styleEntryKind(name) === null || files.has(name)) continue;
    // A link or a folder of that name is not the pack's file: it stays.
    if ((await kindAt(path.join(root, ...name.split('/'))).catch(() => 'other')) === 'file') {
      found.push(name);
    }
  }
  return found;
}

/**
 * Writes `files` (by name inside the style, `style.json` among them) into the folder `root`, so
 * that the folder holds exactly those files of a style. Throws a {@link WriteProblem} naming the
 * file that could not be written.
 */
export async function writeVersionInto(
  root: string,
  files: ReadonlyMap<string, Uint8Array>,
): Promise<void> {
  const style = files.get(STYLE_PACK_JSON_NAME);
  if (style === undefined) throw new WriteProblem(STYLE_PACK_JSON_NAME, 'is not in the version');
  if ((await kindAt(root).catch(() => 'nothing')) !== 'folder') {
    throw new WriteProblem('.', 'is not a folder any more');
  }
  await prepareFolders(root, files);
  for (const name of [...files.keys()].sort()) {
    if (name !== STYLE_PACK_JSON_NAME) await put(root, name, files.get(name)!);
  }
  for (const name of await surplus(root, files)) {
    try {
      await rm(path.join(root, ...name.split('/')));
    } catch (error) {
      throw new WriteProblem(name, reason(error, 'removed'));
    }
  }
  await put(root, STYLE_PACK_JSON_NAME, style);
}
