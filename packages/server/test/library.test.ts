import { mkdir, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { builtinSkinId, ordUrl } from '@ord/core';
import { OrdError, resolveOrdUrl, toIpcError } from '../src/index.ts';
import { sanitizeId } from '../src/ids.ts';
import { toExtractError } from '../src/import/extract.ts';
import {
  importBytes,
  isCaseSensitiveDir,
  makeTempRoot,
  makeZip,
  openTestLibrary,
  removeTempRoot,
} from './helpers.ts';

describe('toIpcError', () => {
  it('passes OrdError codes and messages through', () => {
    expect(toIpcError(new OrdError('NOT_FOUND', 'Skin not found.'))).toEqual({
      code: 'NOT_FOUND',
      message: 'Skin not found.',
    });
  });

  it('hides the details of any other error', () => {
    const error = toIpcError(new Error('ENOENT: no such file, open /home/user/secret'));
    expect(error.code).toBe('INTERNAL');
    expect(error.message).not.toContain('/home');
  });

  it('does not blame the archive for a local file system error', () => {
    const diskFull = Object.assign(
      new Error("ENOSPC: no space left on device, write '/home/user/x'"),
      {
        code: 'ENOSPC',
        syscall: 'write',
      },
    );
    const error = toIpcError(toExtractError(diskFull));
    expect(error).toEqual({
      code: 'NO_SPACE',
      message: 'The drive ran out of space; nothing was imported.',
    });
  });
});

describe('built-in skins', () => {
  let tempRoot: string;
  let dataDir: string;
  let builtinSkins: string;

  beforeEach(async () => {
    tempRoot = await makeTempRoot();
    dataDir = path.join(tempRoot, 'data');
    builtinSkins = path.join(tempRoot, 'builtin');
  });

  afterEach(async () => {
    await removeTempRoot(tempRoot);
  });

  async function addBuiltin(name: string, files: Record<string, string>): Promise<void> {
    for (const [file, content] of Object.entries(files)) {
      const filePath = path.join(builtinSkins, name, ...file.split('/'));
      await mkdir(path.dirname(filePath), { recursive: true });
      await writeFile(filePath, content);
    }
  }

  it('are none when the folder is missing or empty', async () => {
    expect(await (await openTestLibrary(dataDir, { builtinSkins })).library.listSkins()).toEqual(
      [],
    );
    await mkdir(builtinSkins);
    expect(await (await openTestLibrary(dataDir, { builtinSkins })).library.listSkins()).toEqual(
      [],
    );
  });

  it('lists every sub-folder with a skin.ini, first, with manifests', async () => {
    await addBuiltin('clean', {
      'skin.ini': '[General]\nName: Clean\nAuthor: osu-replay-director\n',
      'hitcircle.png': 'png',
    });
    await addBuiltin('Neon', {
      'Skin.INI': '[General]\nAuthor: someone\n',
      'Sounds/Drum-HitNormal.wav': 'wav',
    });
    await addBuiltin('no-ini', { 'cursor.png': 'png' });
    await addBuiltin('nested', { 'inner/skin.ini': '[General]\nName: Nested\n' });
    await writeFile(path.join(builtinSkins, 'stray.txt'), 'not a skin');

    const { library } = await openTestLibrary(dataDir, { builtinSkins });
    const imported = await importBytes(
      library,
      tempRoot,
      'clean.osk',
      makeZip([{ name: 'skin.ini', data: '[General]\nName: Aaa\n' }]),
    );
    expect(imported).toMatchObject({ ok: true, id: 'imported:clean' });

    expect(await library.listSkins()).toEqual([
      { id: 'builtin:clean', name: 'Clean', author: 'osu-replay-director', builtin: true },
      // Without a name in skin.ini, the folder name is used.
      { id: 'builtin:Neon', name: 'Neon', author: 'someone', builtin: true },
      // An imported skin with the same file name as a built-in one does not replace it.
      { id: 'imported:clean', name: 'Aaa', author: '', builtin: false },
    ]);

    const clean = await library.skinManifest(builtinSkinId('clean'));
    expect(clean.id).toBe('builtin:clean');
    expect({ ...clean.files }).toEqual({
      'skin.ini': 'skin.ini',
      'hitcircle.png': 'hitcircle.png',
    });
    expect(clean.ini.general).toMatchObject({ name: 'Clean', author: 'osu-replay-director' });
    expect({ ...(await library.skinManifest('builtin:Neon')).files }).toEqual({
      'skin.ini': 'Skin.INI',
      'sounds/drum-hitnormal.wav': 'Sounds/Drum-HitNormal.wav',
    });
    expect((await library.skinManifest('imported:clean')).ini.general.name).toBe('Aaa');
    // Ids are case-insensitive; the manifest spells the id like the folder.
    expect((await library.skinManifest('builtin:CLEAN')).id).toBe('builtin:clean');
    expect((await library.skinManifest('builtin:neon')).id).toBe('builtin:Neon');
    await expect(library.skinManifest('builtin:no-ini')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(library.skinManifest('builtin:nested')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    // Every file in a manifest can be fetched through ord://builtin/skins/<folder>/.
    const roots = {
      songs: '',
      skins: '',
      replays: '',
      assets: '',
      pictures: '',
      builtinSkins,
      app: null,
      local: null,
    };
    for (const actual of Object.values(clean.files)) {
      const resolved = await resolveOrdUrl(ordUrl('skins', clean.id, actual), roots);
      expect(resolved).toMatchObject({ ok: true });
    }
  });

  it('are not confused by a folder without a skin.ini whose name differs only in case', async (context) => {
    if (!(await isCaseSensitiveDir(tempRoot))) {
      context.skip('needs a case-sensitive file system');
    }
    // 'Clean' sorts before 'clean'; only the former is a skin.
    await addBuiltin('Clean', { 'skin.ini': '[General]\nName: Clean\n' });
    await addBuiltin('clean', { 'cursor.png': 'png' });
    const { library, logs } = await openTestLibrary(dataDir, { builtinSkins });
    expect((await library.listSkins()).map((skin) => skin.id)).toEqual(['builtin:Clean']);
    expect(logs).toEqual([]);
  });

  it('cannot be shadowed by an imported skin id', () => {
    // Imported ids come from sanitizeId, which never keeps a ':'.
    expect(sanitizeId('builtin:clean')).toBe('builtinclean');
  });

  it.skipIf(process.platform === 'win32')(
    'ignore a folder that is a symbolic link to a skin elsewhere',
    async () => {
      const outside = path.join(tempRoot, 'outside');
      await mkdir(outside);
      await writeFile(path.join(outside, 'skin.ini'), '[General]\nName: Outside\n');
      await mkdir(builtinSkins);
      await symlink(outside, path.join(builtinSkins, 'linked'));
      const { library } = await openTestLibrary(dataDir, { builtinSkins });
      expect(await library.listSkins()).toEqual([]);
    },
  );
});
