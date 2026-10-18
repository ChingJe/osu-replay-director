import { describe, expect, it, vi } from 'vitest';
import { defaultSkinIni } from '@ord/core';
import { OrdError } from '@ord/server';
import { createDispatcher, isValidRequest } from '../src/dispatcher.ts';
import type { IpcHandlers } from '../src/dispatcher.ts';

function handlers(overrides: Partial<IpcHandlers> = {}): IpcHandlers {
  return {
    'app.info': async () => ({ version: '1.0.0', platform: 'linux', dataDir: '/data' }),
    'library.listBeatmapSets': async () => [],
    'library.listSkins': async () => [],
    'library.beatmapSetManifest': async ({ id }) => ({ id, files: {} }),
    'library.skinManifest': async ({ id }) => ({ id, files: {}, ini: defaultSkinIni() }),
    'library.import': async ({ paths }) =>
      paths.map((path) => ({ path, ok: true as const, type: 'skin' as const, id: 'x' })),
    'dialog.openImportFiles': async () => [],
    ...overrides,
  };
}

describe('dispatcher', () => {
  it('routes valid calls to their handler', async () => {
    const dispatch = createDispatcher(handlers());
    expect(await dispatch('app.info', {})).toEqual({
      ok: true,
      value: { version: '1.0.0', platform: 'linux', dataDir: '/data' },
    });
    expect(await dispatch('library.beatmapSetManifest', { id: 'abc' })).toEqual({
      ok: true,
      value: { id: 'abc', files: {} },
    });
  });

  it('rejects unknown channels without calling anything', async () => {
    const spy = vi.fn();
    const dispatch = createDispatcher(handlers({ 'app.info': spy }));
    for (const channel of [
      'nope',
      '',
      'constructor',
      '__proto__',
      'hasOwnProperty',
      'app.info\0',
      1,
      null,
      undefined,
      {},
      ['app.info'],
    ]) {
      expect(await dispatch(channel, {})).toEqual({
        ok: false,
        error: { code: 'BAD_REQUEST', message: 'Unknown channel.' },
      });
    }
    expect(spy).not.toHaveBeenCalled();
  });

  it('turns an OrdError into its code and hides any other error', async () => {
    const logged: unknown[] = [];
    const dispatch = createDispatcher(
      handlers({
        'library.skinManifest': async () => {
          throw new OrdError('NOT_FOUND', 'Skin not found.');
        },
        'library.listSkins': async () => {
          throw new Error('EACCES: permission denied, scandir /home/someone/skins');
        },
      }),
      (error) => logged.push(error),
    );
    expect(await dispatch('library.skinManifest', { id: 'x' })).toEqual({
      ok: false,
      error: { code: 'NOT_FOUND', message: 'Skin not found.' },
    });
    const hidden = await dispatch('library.listSkins', {});
    expect(hidden).toEqual({
      ok: false,
      error: { code: 'INTERNAL', message: 'An internal error occurred.' },
    });
    expect(logged).toHaveLength(1);
  });
});

describe('request validation', () => {
  it('accepts exactly the expected shapes', () => {
    expect(isValidRequest('app.info', {})).toBe(true);
    expect(isValidRequest('library.skinManifest', { id: 'abc' })).toBe(true);
    expect(isValidRequest('library.import', { paths: [] })).toBe(true);
    expect(isValidRequest('library.import', { paths: ['/a.osz', 'C:\\b.osk'] })).toBe(true);
    expect(
      isValidRequest('library.import', { paths: [] }) &&
        isValidRequest('dialog.openImportFiles', Object.create(null)),
    ).toBe(true);
  });

  it('rejects anything else', () => {
    const empty: unknown[] = [
      null,
      undefined,
      [],
      'x',
      1,
      { a: 1 },
      new Date(),
      Object.assign(Object.create({ inherited: 1 }), {}),
    ];
    for (const request of empty) expect(isValidRequest('app.info', request)).toBe(false);

    const ids: unknown[] = [
      {},
      { id: '' },
      { id: 1 },
      { id: ['a'] },
      { id: 'a', extra: 1 },
      { id: 'a'.repeat(513) },
      { ID: 'a' },
    ];
    for (const request of ids)
      expect(isValidRequest('library.beatmapSetManifest', request)).toBe(false);

    const imports: unknown[] = [
      {},
      { paths: '/a.osz' },
      { paths: [1] },
      { paths: [''] },
      { paths: ['/a\0b'] },
      { paths: ['/a'], extra: true },
      { paths: Array.from({ length: 1001 }, () => '/a') },
    ];
    for (const request of imports) expect(isValidRequest('library.import', request)).toBe(false);
  });

  it('rejects objects with symbol keys', () => {
    expect(isValidRequest('app.info', { [Symbol('x')]: 1 })).toBe(false);
  });
});
