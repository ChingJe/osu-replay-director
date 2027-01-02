import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BUILTIN_PACKS, builtinStyleFolder } from '@ord/core';
import { packPicture } from './style-packs.ts';

/** Small pictures under `root` in the places of those the build draws for the built-in styles. */
export async function fakeBuiltinPictures(root: string): Promise<string> {
  const folder = path.join(root, 'builtin-styles');
  await mkdir(folder, { recursive: true });
  for (const { manifest } of BUILTIN_PACKS) {
    for (const { file } of Object.values(manifest.assets ?? {})) {
      const place = path.join(folder, builtinStyleFolder(manifest.id), file);
      await mkdir(path.dirname(place), { recursive: true });
      await writeFile(place, packPicture());
    }
  }
  return folder;
}
