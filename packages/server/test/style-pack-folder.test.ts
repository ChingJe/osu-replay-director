import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CLASSIC_THEME } from '@ord/core';
import { STYLE_FOLDER_FORMAT, STYLE_FOLDER_FORMAT_VERSION } from '@ord/core/style-folders';
import { framedPack } from '../../../test-support/style-packs.ts';
import { packStyleFolder } from '../src/index.ts';
import { fittingName, temporaryBeside } from '../src/fs/fitting-name.ts';
import { isInside } from '../src/style-folders/pack-folder.ts';
import { temporaryFor } from '../src/style-folders/pack-temporary.ts';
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
    const other = path.join(root, 'other.ordstyle.ord-tmp-0123456789ab');
    await writeFile(other, 'not this target');
    const result = await packStyleFolder(folder, out, made);
    expect(result.file).toBe(out);
    const names = await readdir(root);
    expect(names).not.toContain(path.basename(stale));
    expect(names).toContain(path.basename(other));
  });

  /** The longest names a file may have: 255 bytes on Linux, 255 UTF-16 units on Windows. */
  const longest = (character: string, extension: string): string => {
    const unit = process.platform === 'win32' ? 1 : Buffer.byteLength(character);
    const count = Math.floor((255 - extension.length) / unit);
    return character.repeat(count).padEnd(count + 255 - extension.length - count * unit, 'x');
  };
  const BUSY = 'ord-tmp-';

  async function lookFolder(): Promise<string> {
    const folder = path.join(root, 'look');
    await mkdir(folder);
    const layout = {
      format: STYLE_FOLDER_FORMAT,
      formatVersion: STYLE_FOLDER_FORMAT_VERSION,
      name: 'Mine',
      author: '',
      description: '',
      theme: CLASSIC_THEME,
      elements: { combo: { style: 'builtin:combo.arc' } },
      cards: {},
    };
    await writeFile(path.join(folder, 'layout.json'), JSON.stringify(layout));
    return folder;
  }

  it.each([
    ['ordstyle', 'a'],
    ['ordstyle', '譜'],
    ['ordstyle', 'あ'],
    ['ordlayout', 'a'],
    ['ordlayout', '譜'],
  ])('writes an .%s file with the longest name of %s, twice', async (kind, character) => {
    const folder = await (kind === 'ordstyle' ? styleFolder() : lookFolder());
    const out = path.join(root, `${longest(character, `.${kind}`)}.${kind}`);
    for (let run = 0; run < 2; run++) {
      expect(await packStyleFolder(folder, out, made)).toMatchObject({ file: out, problems: [] });
      expect((await stat(out)).size).toBeGreaterThan(0);
    }
    expect((await readdir(root)).filter((name) => name.includes(BUSY))).toEqual([]);
  });

  it('removes what a crash left of this target, and of no other', async () => {
    const folder = await styleFolder();
    const out = path.join(root, '譜面.ordstyle');
    const left = temporaryFor(out);
    const nested = temporaryBeside(left);
    const others = temporaryFor(path.join(root, 'other.ordstyle'));
    expect(path.basename(left)).toHaveLength(path.basename(others).length);
    for (const file of [left, nested, others]) await writeFile(file, 'half');
    await packStyleFolder(folder, out, made);
    const names = await readdir(root);
    expect(names).not.toContain(path.basename(left));
    expect(names).not.toContain(path.basename(nested));
    expect(names).toContain(path.basename(others));
  });

  it.each(['short', 'a'.repeat(215), 'a'.repeat(246), '譜'.repeat(72), '譜'.repeat(82)])(
    'removes what earlier versions left of %s, and no file of the user',
    async (name) => {
      const folder = await styleFolder();
      const target = `${name}.ordstyle`;
      const out = path.join(root, target);
      const ending = '.ord-tmp-0123456789ab';
      const left = [fittingName(target, ending), fittingName(`${target}${ending}`, ending)];
      const kept = [
        `mine${ending}`,
        'short.ordstyle.ord-tmp-notes',
        'short.ordstyle.ord-tmp-0123456789abc',
        'short.ordstyle.bak',
        `short.ordstyle.bak${ending}`,
        'short.ord-tmp-0123456789ab',
        '.ord-tmp-0123456789ab',
      ];
      for (const file of [...left, ...kept]) await writeFile(path.join(root, file), 'x');
      await packStyleFolder(folder, out, made);
      const names = await readdir(root);
      expect(names).toEqual(expect.arrayContaining(kept));
      expect(names.filter((file) => left.includes(file))).toEqual([]);
    },
  );
});
