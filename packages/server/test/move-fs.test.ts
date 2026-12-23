import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existingAncestor, freeSpace } from '../src/fs/free-space.ts';
import { isWritable, mayHoldSongs, readTree, underFile } from '../src/library/move-fs.ts';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-move-fs-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('mayHoldSongs', () => {
  const holding = async (...names: string[]): Promise<boolean> => {
    const file = path.join(root, ...names);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, 'x');
    return mayHoldSongs(await readTree(root));
  };

  it('is false for imported sets, with folders in them, and for what does not move', async () => {
    expect(await holding('songs', 'a set', 'a.osu')).toBe(false);
    expect(await holding('songs', 'a set', 'sb', 'a.osb')).toBe(false);
    expect(await holding('maps', 'theirs', 'a set', 'a.osu')).toBe(false);
  });

  it.each([
    ['songs', 'theirs', 'a set', 'a.osu'],
    ['assets', 'osu!', 'Songs', 'a set', 'A.OSU'],
  ])('is true with sets a level lower, in %s', async (...names) => {
    expect(await holding(...names)).toBe(true);
  });

  it('is true with a link, which is not followed', async () => {
    await mkdir(path.join(root, 'songs', 'a set'), { recursive: true });
    await symlink(os.tmpdir(), path.join(root, 'songs', 'a set', 'sb'), 'junction');
    expect(mayHoldSongs(await readTree(root))).toBe(true);
  });
});

describe('readTree', () => {
  it('lists the folders parents first and the files with their sizes', async () => {
    await mkdir(path.join(root, 'songs', 'a'), { recursive: true });
    await mkdir(path.join(root, 'skins'));
    await writeFile(path.join(root, 'songs', 'a', 'x.osu'), '12345');
    await writeFile(path.join(root, 'settings.json'), '123');
    await writeFile(path.join(root, 'top.txt'), '1234');
    await mkdir(path.join(root, 'osu!'));
    const tree = await readTree(root);
    expect(tree.dirs).toEqual(['skins', 'songs', path.join('songs', 'a')]);
    expect(tree.files).toEqual([
      { path: 'settings.json', size: 3 },
      { path: path.join('songs', 'a', 'x.osu'), size: 5 },
    ]);
    expect(tree.others).toEqual(['osu!', 'top.txt']);
    expect(tree.bytes).toBe(8);
  });

  it('is empty for a folder that does not exist', async () => {
    expect(await readTree(path.join(root, 'missing'))).toEqual({
      dirs: [],
      files: [],
      links: [],
      bytes: 0,
      others: [],
    });
  });

  it('names the links to folders, there or not, and does not follow them', async () => {
    await mkdir(path.join(root, 'outside'));
    await mkdir(path.join(root, 'lib', 'songs'), { recursive: true });
    await symlink(path.join(root, 'outside'), path.join(root, 'lib', 'assets'), 'junction');
    await symlink(path.join(root, 'gone'), path.join(root, 'lib', 'songs', 'b'), 'junction');
    const { links } = await readTree(path.join(root, 'lib'));
    expect(links).toEqual(['assets', path.join('songs', 'b')]);
  });

  it('counts a link to a file as the file and does not follow a link to a folder', async () => {
    await mkdir(path.join(root, 'outside'));
    await writeFile(path.join(root, 'outside', 'big.bin'), 'x'.repeat(100));
    const songs = path.join(root, 'lib', 'songs');
    await mkdir(songs, { recursive: true });
    await writeFile(path.join(songs, 'real.txt'), 'abc');
    try {
      await symlink(path.join(songs, 'real.txt'), path.join(songs, 'file-link'));
      await symlink(path.join(root, 'outside'), path.join(songs, 'folder-link'), 'dir');
    } catch {
      // Links need a privilege on some systems: nothing to test there.
      return;
    }
    const tree = await readTree(path.join(root, 'lib'));
    expect(tree.files.map((file) => path.basename(file.path))).toEqual(['file-link', 'real.txt']);
    expect(tree.bytes).toBe(6);
  });
});

describe('existingAncestor', () => {
  it('is the folder itself when it exists, else the nearest folder above it', async () => {
    expect(await existingAncestor(root)).toBe(root);
    expect(await existingAncestor(path.join(root, 'a', 'b', 'c'))).toBe(root);
  });
});

describe('underFile', () => {
  it('is true when a file stands where a folder above the target should be', async () => {
    await writeFile(path.join(root, 'file'), '');
    expect(await underFile(path.join(root, 'file', 'inside'))).toBe(true);
    expect(await underFile(path.join(root, 'folder', 'inside'))).toBe(false);
    expect(await underFile(path.join(root, 'inside'))).toBe(false);
  });
});

describe('freeSpace and isWritable', () => {
  it('read the folder that would hold a target that does not exist yet', async () => {
    const target = path.join(root, 'new', 'library');
    expect(await freeSpace(target)).toBeGreaterThan(0);
    expect(await isWritable(target)).toBe(true);
  });

  it('leave no probe file behind', async () => {
    await isWritable(root);
    expect(await readdir(root)).toEqual([]);
  });
});
