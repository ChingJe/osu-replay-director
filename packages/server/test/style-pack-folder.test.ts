import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { framedPack } from '../../../test-support/style-packs.ts';
import { packStyleFolder } from '../src/index.ts';
import { isInside } from '../src/style-folders/pack-folder.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
beforeEach(async () => {
  root = await makeTempRoot();
});
afterEach(async () => {
  await removeTempRoot(root);
});

describe('which files lie inside the folder being packed', () => {
  it('knows another drive of Windows is outside', () => {
    const win = path.win32;
    expect(isInside('C:\\work\\style', 'D:\\out\\style.ordstyle', win)).toBe(false);
    expect(isInside('C:\\work\\style', 'C:\\work\\style\\a.ordstyle', win)).toBe(true);
    expect(isInside('C:\\work\\style', 'C:\\work\\style.ordstyle', win)).toBe(false);
    expect(isInside('C:\\work\\style', 'C:\\work\\style', win)).toBe(true);
    expect(isInside('C:\\work\\style', 'C:\\work\\other\\x', win)).toBe(false);
  });

  it('works for the paths of this system', () => {
    expect(isInside('/a/b', '/a/b/c')).toBe(true);
    expect(isInside('/a/b', '/a/c')).toBe(false);
    expect(isInside('/a/b', '/a/b2')).toBe(false);
  });
});

describe('packing a style folder', () => {
  const made = { appVersion: '0.0.0', now: new Date(0), refuseWrite: async () => {} };

  async function styleFolder(): Promise<string> {
    const folder = path.join(root, 'mine');
    const { manifest, files } = framedPack();
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'style.json'), JSON.stringify(manifest, null, 2));
    for (const entry of files) {
      await mkdir(path.dirname(path.join(folder, entry.name)), { recursive: true });
      await writeFile(path.join(folder, entry.name), entry.data);
    }
    return folder;
  }

  it('removes the half-written file an earlier run left beside the target', async () => {
    const folder = await styleFolder();
    const out = path.join(root, 'out.ordstyle');
    const stale = `${out}.ord-tmp-0123456789ab`;
    await writeFile(stale, 'half');
    const other = path.join(root, 'other.ordstyle.ord-tmp-aaaa');
    await writeFile(other, 'not this target');
    const result = await packStyleFolder(folder, out, made);
    expect(result.file).toBe(out);
    const names = await readdir(root);
    expect(names).not.toContain(path.basename(stale));
    expect(names).toContain(path.basename(other));
  });
});
