import { chmod, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  BUILTIN_PACKS,
  STYLE_PACK_LIMITS,
  builtinAsLayoutPreset,
} from '@ord/core';
import { newFolder, newFolderFromPreset } from '@ord/core/style-commands';
import { fakeBuiltinPictures } from '../../../test-support/builtin-pictures.ts';
import { framedPack, packPicture } from '../../../test-support/style-packs.ts';
import {
  checkStyleTarget,
  isFreeFolder,
  packStyleFolder,
  prepareLookFolder,
  prepareStyleFolder,
  writeStyleFolder,
} from '../src/index.ts';
import type { StarterSource } from '../src/index.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
beforeEach(async () => {
  root = await makeTempRoot();
});
afterEach(() => removeTempRoot(root));

function source(found: StarterSource['find'] = async () => null): StarterSource {
  return { newFolder, find: found, builtinStyles: path.join(root, 'builtin-styles') };
}

const GIRL = 'builtin:character.horns';
const pictures = Object.values(
  BUILTIN_PACKS.find(({ manifest }) => manifest.id === GIRL)!.manifest.assets!,
).map(({ file }) => file);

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
    await fakeBuiltinPictures(root);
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

describe('the pictures of a built-in style', () => {
  /** The girl's folder as `--style-new` and the studio make it. */
  async function girl(): Promise<string> {
    await fakeBuiltinPictures(root);
    const target = path.join(root, 'girl');
    await writeStyleFolder(target, await prepareStyleFolder(GIRL, source()));
    return target;
  }

  it('are files of the folder, which can be written over though those copied cannot', async () => {
    const kept = await fakeBuiltinPictures(root);
    const face = path.join(kept, 'character.horns', 'images', 'face.png');
    await writeFile(face, packPicture(16));
    await chmod(face, 0o444);
    const target = path.join(root, 'girl');
    const written = await writeStyleFolder(target, await prepareStyleFolder(GIRL, source()));
    expect(written.files).toEqual(expect.arrayContaining(pictures));
    const copy = path.join(target, 'images', 'face.png');
    expect(new Uint8Array(await readFile(copy))).toEqual(packPicture(16));
    await writeFile(copy, packPicture(32));
    expect((await checkStyleTarget(target)).problems).toEqual([]);
  });

  it('are in the folder of the style within a look', async () => {
    await fakeBuiltinPictures(root);
    const preset = structuredClone(builtinAsLayoutPreset(BUILTIN_LAYOUT_PRESETS[0]!));
    // No built-in look has a character: here one stands where the combo was.
    for (const track of preset.parts.tracks!.video) {
      if (!('clips' in track)) continue;
      for (const clip of track.clips.filter(({ type }) => type === 'combo')) {
        Object.assign(clip, { type: 'character', styleId: GIRL, options: {} });
      }
    }
    const made = await prepareLookFolder(preset, {
      newLook: newFolderFromPreset,
      find: async () => null,
      builtinStyles: path.join(root, 'builtin-styles'),
    });
    expect(made.files.has('styles/character/style.json')).toBe(true);
    expect(made.copies.size).toBe(pictures.length);
    const written = await writeStyleFolder(path.join(root, 'look'), made);
    expect(written.problems).toEqual([]);
    expect(written.files).toContain('styles/character/images/face.png');
  });

  it('are told of when one is deleted, or replaced by a file that is no picture', async () => {
    const target = await girl();
    const face = path.join(target, 'images', 'face.png');
    await rm(face);
    const problems = async () =>
      (await checkStyleTarget(target)).problems.map(({ file, message }) => `${file} ${message}`);
    expect(await problems()).toEqual([
      expect.stringContaining('images/face.png is not in the pack'),
    ]);
    await writeFile(face, 'not a picture');
    expect(await problems()).toEqual([expect.stringContaining('images/face.png')]);
    await writeFile(face, packPicture(200));
    expect(await problems()).toEqual([]);
  });

  it('are in the file the folder is packed as', async () => {
    const target = await girl();
    const out = path.join(root, 'girl.ordstyle');
    const packed = await packStyleFolder(target, out, {
      appVersion: '0.0.0',
      now: new Date(0),
      refuseWrite: async () => {},
    });
    expect(packed.problems).toEqual([]);
    expect((await checkStyleTarget(out)).problems).toEqual([]);
    const names = (await readFile(out)).toString('latin1');
    for (const file of pictures) expect(names, file).toContain(file);
  });
});

describe('a new folder that cannot be written whole', () => {
  it('is not there afterwards, nor are the folders made for it', async () => {
    const prepared = await prepareStyleFolder(GIRL, source());
    await fakeBuiltinPictures(root);
    await rm([...prepared.copies.values()].at(-1)!);
    const before = (await readdir(root)).sort();
    await expect(writeStyleFolder(path.join(root, 'deep', 'girl'), prepared)).rejects.toMatchObject(
      {
        code: 'NOT_FOUND',
        message: expect.stringContaining(pictures.at(-1)!) as string,
      },
    );
    expect((await readdir(root)).sort()).toEqual(before);
  });

  it('keeps a folder that was there, and whatever another program put in it meanwhile', async () => {
    const prepared = await prepareStyleFolder('builtin:combo.arc', source());
    const target = path.join(root, 'empty');
    await mkdir(target);
    const style = prepared.files.get('style.json')!;
    const late = path.join(target, 'images');
    const files = new Map(prepared.files);
    const copies = {
      *[Symbol.iterator]() {
        mkdirSync(late);
        writeFileSync(path.join(late, 'theirs.png'), style);
        yield ['images/theirs.png', path.join(root, 'style.json')];
      },
    } as unknown as Map<string, string>;
    await writeFile(path.join(root, 'style.json'), style);
    await expect(writeStyleFolder(target, { files, copies })).rejects.toMatchObject({
      code: 'EEXIST',
    });
    expect(await readdir(target)).toEqual(['images']);
    expect(await readdir(late)).toEqual(['theirs.png']);
  });
});
