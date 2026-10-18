import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { OrdError, createStubLibrary, dataPaths, toIpcError } from '../src/index.ts';

describe('stub library', () => {
  const library = createStubLibrary({ paths: dataPaths(path.resolve('lib')), builtinSkins: path.resolve('skins') });

  it('lists nothing', async () => {
    expect(await library.listBeatmapSets()).toEqual([]);
    expect(await library.listSkins()).toEqual([]);
  });

  it('reports NOT_FOUND for every lookup', async () => {
    await expect(library.beatmapSetManifest('x')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(library.skinManifest('x')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('fails every import with one result per path', async () => {
    const results = await library.importPaths(['/a.osz', '/b.osk']);
    expect(results.map((r) => [r.path, r.ok])).toEqual([
      ['/a.osz', false],
      ['/b.osk', false],
    ]);
  });
});

describe('toIpcError', () => {
  it('passes OrdError codes and messages through', () => {
    expect(toIpcError(new OrdError('NOT_FOUND', 'Skin not found.'))).toEqual({ code: 'NOT_FOUND', message: 'Skin not found.' });
  });

  it('hides the details of any other error', () => {
    const error = toIpcError(new Error('ENOENT: no such file, open /home/user/secret'));
    expect(error.code).toBe('INTERNAL');
    expect(error.message).not.toContain('/home');
  });
});
