import { existsSync } from 'node:fs';
import { link, mkdir, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { moveFolder } from '../../../test-support/move-folder.ts';
import {
  placeAt,
  placeRenamed,
  removeEmptyFolder,
  removeTwin,
} from '../src/library/remove-twin.ts';
import type { Place } from '../src/library/remove-twin.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
let doomed: Place;
let keeper: Place;
const NAME = path.join('songs', 'a.txt');
const at = (...names: string[]) => path.join(root, ...names);

beforeEach(async () => {
  root = await makeTempRoot();
  for (const side of ['doomed', 'keeper', 'elsewhere']) {
    await mkdir(at(side, 'songs'), { recursive: true });
    await writeFile(at(side, NAME), 'the same');
  }
  doomed = await placeAt(at('doomed'));
  keeper = await placeAt(at('keeper'));
});
afterEach(() => removeTempRoot(root));

const remove = () => removeTwin(NAME, { doomed, keeper }, { compared: null, again: false });

describe('removeTwin', () => {
  it('removes a file whose twin stays', async () => {
    expect(await remove()).toBeNull();
    expect(existsSync(at('doomed', NAME))).toBe(false);
    expect(existsSync(at('keeper', NAME))).toBe(true);
  });

  const sides = ['doomed', 'keeper'] as const;

  it.each(sides)('keeps it when a link leads out of the %s side', async (side) => {
    await rm(at(side, 'songs'), { recursive: true });
    await symlink(at('elsewhere', 'songs'), at(side, 'songs'), 'junction');
    expect(await remove()).toMatch(/not where it was made/);
    expect(existsSync(at('doomed', NAME))).toBe(true);
  });

  it.each(sides)('keeps it when the %s side is a link to another folder', async (side) => {
    await moveFolder(at(side), at('moved off'));
    await symlink(at('elsewhere'), at(side), 'junction');
    expect(await remove()).toMatch(/not where it was made/);
    expect(existsSync(at('doomed', NAME))).toBe(true);
  });

  it.each(sides)('keeps it when the real path of the %s side is not known', async (side) => {
    if (side === 'doomed') doomed = { ...doomed, real: null };
    else keeper = { ...keeper, real: null };
    expect(await remove()).toMatch(/not where it was made/);
    expect(existsSync(at('doomed', NAME))).toBe(true);
  });

  it.skipIf(process.platform === 'win32').each(sides)(
    'keeps it when the %s one is a link to a file',
    async (side) => {
      await rm(at(side, NAME));
      await symlink(at('elsewhere', NAME), at(side, NAME));
      expect(await remove()).toMatch(/no other copy/);
      expect(await readdir(at('doomed', 'songs'))).toEqual(['a.txt']);
    },
  );

  it('keeps it when the other is the same file under two names', async () => {
    await rm(at('keeper', NAME));
    await link(at('doomed', NAME), at('keeper', NAME));
    expect(await remove()).toMatch(/no other copy/);
  });

  it('keeps it when the other differs or is gone', async () => {
    await writeFile(at('keeper', NAME), 'not same');
    expect(await remove()).toMatch(/differs/);
    await rm(at('keeper', NAME));
    expect(await remove()).toMatch(/no other copy/);
    expect(existsSync(at('doomed', NAME))).toBe(true);
  });
});

describe('removeEmptyFolder', () => {
  it('removes an empty folder and none that holds something', async () => {
    await expect(removeEmptyFolder('songs', doomed)).rejects.toThrow();
    await rm(at('doomed', NAME));
    expect(await removeEmptyFolder('songs', doomed)).toBe(true);
    expect(await removeEmptyFolder('', doomed)).toBe(true);
    expect(existsSync(at('doomed'))).toBe(false);
  });

  it('removes no link, nor what it leads to', async () => {
    await rm(at('elsewhere', NAME));
    await symlink(at('elsewhere', 'songs'), at('doomed', 'link'), 'junction');
    expect(await removeEmptyFolder('link', doomed)).toBe(false);
    await symlink(at('elsewhere', 'songs'), at('linked'), 'junction');
    expect(await removeEmptyFolder('', await placeAt(at('linked')))).toBe(false);
    expect(await readdir(at('elsewhere'))).toEqual(['songs']);
    expect(await readdir(root)).toContain('linked');
  });
});

describe('placeRenamed', () => {
  it('follows a folder to its new name, and a link to where it leads', async () => {
    expect(await placeRenamed(doomed, at('aside'))).toEqual({
      folder: at('aside'),
      real: path.join(path.dirname(doomed.real!), 'aside'),
    });
    await symlink(at('keeper'), at('linked'), 'junction');
    expect(await placeRenamed(await placeAt(at('linked')), at('aside'))).toEqual({
      folder: at('aside'),
      real: keeper.real,
    });
  });
});
