import { mkdir, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { DirectoryListings } from '../src/directory-listings.ts';
import { resolveBelow } from '../src/file-resolution.ts';
import { indexSkins } from '../src/installs/stable/stable-skins.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
beforeEach(async () => {
  root = await makeTempRoot();
});
afterEach(() => removeTempRoot(root));

const resolve = (folder: string, ...segments: string[]) =>
  resolveBelow(folder, segments, new DirectoryListings());

it('serves the files of a skin whose folder name starts with dots, as it is listed', async () => {
  const dir = path.join(root, '...My Skin');
  await mkdir(dir);
  await writeFile(path.join(dir, 'hitcircle.png'), 'x');
  const { skins } = await indexSkins({
    skinsPath: root,
    cached: [],
    force: false,
    onProgress: () => {},
    warn: () => {},
  });
  expect(skins.map((skin) => skin.folder)).toEqual(['...My Skin']);
  expect(await resolve(root, '...My Skin', 'hitcircle.png')).toMatchObject({ ok: true });
});

it('refuses a link that leaves the folder, also for a place whose name starts with dots', async () => {
  const skins = path.join(root, 'skins');
  await mkdir(skins);
  await mkdir(path.join(root, '..other'));
  await writeFile(path.join(root, '..other', 'secret.png'), 'x');
  await symlink(path.join(root, '..other'), path.join(skins, 'link'), 'junction');
  expect(await resolve(skins, 'link', 'secret.png')).toMatchObject({ ok: false, status: 403 });
});
