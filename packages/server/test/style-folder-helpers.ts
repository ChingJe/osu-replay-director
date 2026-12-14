/**
 * Folders of styles for the tests: a style folder on disk, made from the example packs of the
 * format, and what reading it gives. Nothing of anyone else's.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ZipEntry } from '../../../test-support/archives.ts';
import { exampleManifest, framedPack, packPicture } from '../../../test-support/style-packs.ts';
import type { Manifest } from '../../../test-support/style-packs.ts';
import { readStyleFolder } from '../src/style-packs/folder.ts';
import type { FolderPack } from '../src/style-packs/folder.ts';

/** The manifest of the example combo style, its version `1.0.<n>`: a folder with another `n` holds another style. */
export function comboManifest(n = 0): Manifest {
  return exampleManifest('combo-pop', `1.0.${n}`);
}

/** Writes `style.json` and `files` into the folder `folder` (made when it is not there). */
export async function writeStyleFiles(
  folder: string,
  manifest: Manifest,
  files: readonly ZipEntry[] = [],
): Promise<void> {
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, 'style.json'), JSON.stringify(manifest, null, 2));
  for (const entry of files) {
    await mkdir(path.dirname(path.join(folder, entry.name)), { recursive: true });
    await writeFile(path.join(folder, entry.name), entry.data);
  }
}

/** The framed score pack of the tests (a picture and a font) written into `folder`. */
export async function writeFramedFolder(
  folder: string,
  options: { version?: string; side?: number } = {},
): Promise<void> {
  const { manifest, files } = framedPack();
  if (options.version !== undefined) manifest.version = options.version;
  const shown =
    options.side === undefined
      ? files
      : files.map((entry) =>
          entry.name.endsWith('.png') ? { ...entry, data: packPicture(options.side) } : entry,
        );
  await writeStyleFiles(folder, manifest, shown);
}

/** The style folder `folder`, read and checked, as a link reads it. */
export async function readPack(folder: string): Promise<FolderPack> {
  const read = await readStyleFolder(folder, true);
  const pack = read.packs.get('');
  if (pack === undefined) {
    throw new Error(`The folder is not usable: ${JSON.stringify(read.problems)}`);
  }
  return pack;
}
