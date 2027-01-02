import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUILTIN_PACKS, STYLE_PACK_LIMITS } from '@ord/core';
import { newFolder } from '@ord/core/style-commands';
import { framedPack } from '../../../test-support/style-packs.ts';
import { isFreeFolder, prepareStyleFolder, writeStyleFolder } from '../src/index.ts';
import type { StarterSource } from '../src/index.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
beforeEach(async () => {
  root = await makeTempRoot();
});
afterEach(() => removeTempRoot(root));

function source(found: StarterSource['find'] = async () => null): StarterSource {
  return { newFolder, find: found };
}

describe('what a new folder starts from', () => {
  it('is a built-in style, as the command line makes it', async () => {
    const prepared = await prepareStyleFolder('builtin:combo.arc', source());
    expect(prepared.type).toBe('combo');
    expect([...prepared.files.keys()].sort()).toEqual([
      'GUIDE.md',
      'VALUES.md',
      'schema/style.schema.json',
      'style.json',
    ]);
    expect(prepared.copies.size).toBe(0);
  });

  it('is refused when it is a look, a style that is not a pack, or not there', async () => {
    for (const from of ['builtin:arc', 'builtin:combo.nope', 'builtin:combo.arc.extra']) {
      await expect(prepareStyleFolder(from, source())).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      });
    }
    await expect(prepareStyleFolder('mine:combo.glow', source())).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'That style is not installed.',
    });
  });

  it('is an installed pack or a draft: its manifest under the mine namespace with (copy) in its name, and its files', async () => {
    const installed = path.join(root, 'installed');
    const { manifest, files } = framedPack();
    for (const entry of files) {
      await mkdir(path.dirname(path.join(installed, entry.name)), { recursive: true });
      await writeFile(path.join(installed, entry.name), entry.data);
    }
    const stored = {
      ...(manifest as unknown as import('@ord/core').StylePackManifest),
      id: 'draft-0123456789abcdef:score.framed',
      name: 'N'.repeat(STYLE_PACK_LIMITS.nameChars),
    };
    const prepared = await prepareStyleFolder(
      stored.id,
      source(async () => ({ manifest: stored, directory: installed })),
    );
    const written = JSON.parse(prepared.files.get('style.json')!);
    expect(written.id).toBe('mine:score.framed');
    // The name is made longer by (copy) and cut to the length a name may have.
    expect(written.name).toHaveLength(STYLE_PACK_LIMITS.nameChars);
    expect(written.name.endsWith(' (copy)')).toBe(true);
    expect([...prepared.copies.keys()].sort()).toEqual(files.map((entry) => entry.name).sort());
    expect(prepared.type).toBe('score');
  });
});

describe('writing a new folder', () => {
  it('of every built-in style that may start one gives a folder the check has nothing against', async () => {
    for (const { manifest } of BUILTIN_PACKS.filter(
      (pack) => !('error' in newFolder(pack.manifest.id)),
    )) {
      const prepared = await prepareStyleFolder(manifest.id, source());
      const written = await writeStyleFolder(path.join(root, manifest.id.slice(8)), prepared);
      expect(written.problems, manifest.id).toEqual([]);
    }
  });

  it('writes the files, makes the folder when it is not there, and finds nothing wrong with it', async () => {
    const prepared = await prepareStyleFolder('builtin:combo.arc', source());
    const target = path.join(root, 'deep', 'my-combo');
    const written = await writeStyleFolder(target, prepared);
    expect(written.problems).toEqual([]);
    expect(written.files).toEqual([...prepared.files.keys()].sort());
    expect(await readFile(path.join(target, 'style.json'), 'utf-8')).toBe(
      prepared.files.get('style.json'),
    );
  });

  it('takes an empty folder and refuses one that holds anything, writing nothing there', async () => {
    const prepared = await prepareStyleFolder('builtin:combo.arc', source());
    const empty = path.join(root, 'empty');
    await mkdir(empty);
    expect(await isFreeFolder(empty)).toBe(true);
    await writeStyleFolder(empty, prepared);
    expect(await isFreeFolder(empty)).toBe(false);
    await expect(writeStyleFolder(empty, prepared)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    const file = path.join(root, 'a-file');
    await writeFile(file, 'x');
    expect(await isFreeFolder(file)).toBe(false);
    await expect(writeStyleFolder(file, prepared)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(await readdir(root)).toContain('a-file');
  });
});
