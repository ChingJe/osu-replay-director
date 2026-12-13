/**
 * Where `--style-preview` writes its pictures, and what it may touch there. The folder is the
 * command's own: it is new or empty, or it holds only what an earlier run of the command made
 * (a list of those files is kept in it). The command never writes through a link, never replaces
 * a file it did not make, and takes away the pictures of an earlier run that this run does not
 * draw again, so that what is in the folder is what the last run drew.
 */

import { lstat, mkdir, readFile, readdir, rmdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** The list of what the command made, kept in its folder. */
const MARKER = '.ord-style-preview.json';

/** A problem with the folder that is the caller's to fix: wrong arguments, not a failed run. */
export class OutputRefused extends Error {}

/** A picture to write: its place under the folder (with `/`) and its bytes. */
export interface Picture {
  file: string;
  bytes: Buffer;
}

async function kindOf(target: string): Promise<'none' | 'folder' | 'link' | 'other'> {
  try {
    const info = await lstat(target);
    if (info.isSymbolicLink()) return 'link';
    return info.isDirectory() ? 'folder' : 'other';
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'none';
    throw error;
  }
}

/** The files an earlier run made, or null when the folder has no list of them. */
async function earlierRun(out: string): Promise<{ files: string[] } | null> {
  try {
    const parsed = JSON.parse(await readFile(path.join(out, MARKER), 'utf8')) as {
      files?: unknown;
    };
    if (!Array.isArray(parsed.files)) return null;
    return { files: parsed.files.filter((file): file is string => typeof file === 'string') };
  } catch {
    return null;
  }
}

/** Whether `inner` is `outer` or below it. */
function isInside(outer: string, inner: string): boolean {
  const relative = path.relative(outer, inner);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/**
 * Writes `pictures` under `out`. Throws {@link OutputRefused} when the folder is not the command's
 * to use: it is a file or a link, it is inside `target`, or it holds files the command did not make.
 */
export async function writePictures(
  out: string,
  target: string,
  pictures: readonly Picture[],
): Promise<string[]> {
  if (isInside(target, out)) {
    throw new OutputRefused(`${out}: give an output folder outside the folder being drawn.`);
  }
  const kind = await kindOf(out);
  if (kind === 'link' || kind === 'other') {
    throw new OutputRefused(
      `${out}: the output must be a folder (a new one, or one this command made).`,
    );
  }
  const earlier = kind === 'folder' ? await earlierRun(out) : null;
  if (kind === 'folder' && earlier === null && (await readdir(out)).length > 0) {
    throw new OutputRefused(
      `${out} is not empty and was not made by this command; give a folder that is new or empty.`,
    );
  }
  await mkdir(out, { recursive: true });
  // What an earlier run drew goes, only the files it listed and only when they are still plain files.
  const folders = new Set<string>();
  for (const file of earlier?.files ?? []) {
    const target = path.join(out, ...file.split('/'));
    if (!isInside(out, target)) continue;
    if ((await kindOf(target)) === 'other') await unlink(target).catch(() => {});
    const parent = path.dirname(file);
    if (parent !== '.') folders.add(parent);
  }
  for (const folder of [...folders].sort().reverse()) {
    await rmdir(path.join(out, ...folder.split('/'))).catch(() => {});
  }
  await writeFile(path.join(out, MARKER), JSON.stringify({ files: [] }));
  const written: string[] = [];
  for (const picture of pictures) {
    const place = path.join(out, ...picture.file.split('/'));
    const folder = path.dirname(place);
    await mkdir(folder, { recursive: true });
    if ((await kindOf(folder)) !== 'folder') {
      throw new OutputRefused(
        `${folder}: is a link, not a folder; nothing is written through links.`,
      );
    }
    await writeFile(place, picture.bytes, { flag: 'wx' }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'EEXIST') {
        throw new OutputRefused(
          `${place}: exists and was not made by this command; it is left as it is.`,
        );
      }
      throw error;
    });
    written.push(picture.file);
    await writeFile(path.join(out, MARKER), JSON.stringify({ files: written }));
  }
  return written;
}
