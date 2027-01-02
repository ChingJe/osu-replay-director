import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { compareBuiltinSkins, compareBuiltinStyles } from '../smoke-skins.mjs';

const folders: string[] = [];
afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

async function tree(files: readonly string[]): Promise<string> {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'ord-smoke-skins-'));
  folders.push(folder);
  for (const file of files) {
    await mkdir(path.dirname(path.join(folder, file)), { recursive: true });
    await writeFile(path.join(folder, file), 'x');
  }
  return folder;
}

const SKINS = ['made-up/skin.ini', 'made-up/hitcircle.png', 'no-ini/cursor.png'];
const repository = (): Promise<string> =>
  tree(SKINS.map((file) => path.join('packages', 'builtin-skin', 'skins', file)));
const resources = (files: readonly string[]): Promise<string> =>
  tree(files.map((file) => path.join('builtin-skins', file)));

describe("the comparison of a package's built-in skins with the repository's", () => {
  it('finds nothing missing when the package has every file', async () => {
    const skins = await compareBuiltinSkins(await resources(SKINS), await repository());
    expect(skins).toEqual({ count: 3, missing: [], ids: ['builtin:made-up'] });
  });

  it('compares the same on a host the packages are not made for', async () => {
    const arch = process.arch;
    Object.defineProperty(process, 'arch', { value: 'arm64' });
    try {
      const skins = await compareBuiltinSkins(await resources(SKINS), await repository());
      expect(skins).toEqual({ count: 3, missing: [], ids: ['builtin:made-up'] });
    } finally {
      Object.defineProperty(process, 'arch', { value: arch });
    }
  });

  it('names each file of a skin the package lacks', async () => {
    const skins = await compareBuiltinSkins(await resources([SKINS[0]!]), await repository());
    expect(skins.missing).toEqual(['made-up/hitcircle.png', 'no-ini/cursor.png']);
  });
});

describe("the comparison of a package's pictures of built-in styles with the ones built", () => {
  const FILES = ['made.up/images/one.png', 'made.up/images/two.png'];
  const built = () =>
    tree(FILES.map((file) => path.join('packages', 'builtin-skin', 'dist', 'styles', file)));
  const packaged = (files: readonly string[]) =>
    tree(files.map((file) => path.join('builtin-styles', file)));

  it('names each picture the package lacks', async () => {
    expect(await compareBuiltinStyles(await packaged(FILES), await built())).toEqual({
      count: 2,
      missing: [],
    });
    expect(await compareBuiltinStyles(await packaged(FILES.slice(1)), await built())).toEqual({
      count: 2,
      missing: ['made.up/images/one.png'],
    });
  });
});
