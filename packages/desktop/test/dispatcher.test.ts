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
    'library.listReplays': async () => [],
    'library.import': async ({ paths }) =>
      paths.map((path) => ({
        path,
        ok: true as const,
        type: 'skin' as const,
        id: 'x',
        change: 'added' as const,
      })),
    'dialog.openImportFiles': async () => [],
    'sources.status': async () => [],
    'sources.configure': async ({ source, mode }) => ({
      source,
      mode,
      path: null,
      state: 'notFound',
      scannedAt: null,
      counts: { beatmapSets: 0, skins: 0, replays: 0 },
    }),
    'sources.rescan': async () => [],
    'sources.check': async () => [],
    'dialog.pickFolder': async () => null,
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
    expect(await dispatch('library.beatmapSetManifest', { id: 'imported:abc' })).toEqual({
      ok: true,
      value: { id: 'imported:abc', files: {} },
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
    expect(await dispatch('library.skinManifest', { id: 'imported:x' })).toEqual({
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
    for (const id of ['imported:abc', 'builtin:clean', 'stable:1', 'lazer:x:y']) {
      expect(isValidRequest('library.skinManifest', { id })).toBe(true);
      expect(isValidRequest('library.beatmapSetManifest', { id })).toBe(true);
    }
    expect(isValidRequest('library.import', { paths: [] })).toBe(true);
    expect(isValidRequest('library.listReplays', {})).toBe(true);
    expect(
      isValidRequest('library.listReplays', { beatmapMd5: '0123456789abcdef'.repeat(2) }),
    ).toBe(true);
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
      { id: 'imported:a', extra: 1 },
      { id: `imported:${'a'.repeat(504)}` },
      { ID: 'imported:a' },
      // Library ids need a known source and an id after it.
      { id: 'abc' },
      { id: 'library:abc' },
      { id: 'IMPORTED:abc' },
      { id: 'imported:' },
      { id: ':abc' },
    ];
    for (const request of ids) {
      expect(isValidRequest('library.beatmapSetManifest', request)).toBe(false);
      expect(isValidRequest('library.skinManifest', request)).toBe(false);
    }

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

    const replayLists: unknown[] = [
      { beatmapMd5: undefined },
      { beatmapMd5: null },
      { beatmapMd5: 'A'.repeat(32) },
      { beatmapMd5: 'a'.repeat(31) },
      { beatmapMd5: 'g'.repeat(32) },
      { beatmapMd5: 'a'.repeat(32), extra: 1 },
      { md5: 'a'.repeat(32) },
    ];
    for (const request of replayLists) {
      expect(isValidRequest('library.listReplays', request)).toBe(false);
    }
  });

  it('rejects objects with symbol keys', () => {
    expect(isValidRequest('app.info', { [Symbol('x')]: 1 })).toBe(false);
  });
});

describe('local source channels', () => {
  const absolute = process.platform === 'win32' ? 'C:\\osu!' : '/home/me/osu!';
  const songs = process.platform === 'win32' ? 'D:\\Songs' : '/mnt/songs';

  it('accepts the documented shapes', () => {
    for (const request of [
      { source: 'stable', mode: 'auto' },
      { source: 'lazer', mode: 'off' },
      { source: 'lazer', mode: 'manual', path: absolute },
      { source: 'stable', mode: 'manual', path: absolute, songsPath: songs },
      { source: 'stable', mode: 'manual', path: absolute, songsPath: null },
    ]) {
      expect(isValidRequest('sources.configure', request), JSON.stringify(request)).toBe(true);
    }
    expect(isValidRequest('sources.rescan', {})).toBe(true);
    expect(isValidRequest('sources.rescan', { sources: ['lazer'] })).toBe(true);
    expect(isValidRequest('sources.rescan', { sources: ['stable', 'lazer'] })).toBe(true);
    expect(isValidRequest('sources.status', {})).toBe(true);
    expect(isValidRequest('sources.check', {})).toBe(true);
    expect(isValidRequest('dialog.pickFolder', { title: 'Choose' })).toBe(true);
  });

  it('rejects anything else', () => {
    for (const request of [
      {},
      { source: 'imported', mode: 'auto' },
      { source: 'stable', mode: 'sometimes' },
      { source: 'stable', mode: 'manual' },
      { source: 'stable', mode: 'manual', path: 'relative/osu' },
      { source: 'stable', mode: 'manual', path: `${absolute}\0` },
      { source: 'stable', mode: 'auto', path: absolute },
      { source: 'lazer', mode: 'manual', path: absolute, songsPath: songs },
      { source: 'stable', mode: 'manual', path: absolute, songsPath: 'Songs' },
      { source: 'stable', mode: 'manual', path: absolute, extra: 1 },
    ]) {
      expect(isValidRequest('sources.configure', request), JSON.stringify(request)).toBe(false);
    }
    for (const request of [
      { sources: ['imported'] },
      { sources: ['lazer', 'lazer'] },
      { sources: 'lazer' },
      { sources: ['stable'], force: true },
    ]) {
      expect(isValidRequest('sources.rescan', request), JSON.stringify(request)).toBe(false);
    }
    expect(isValidRequest('sources.check', { now: true })).toBe(false);
    expect(isValidRequest('dialog.pickFolder', {})).toBe(false);
    expect(isValidRequest('dialog.pickFolder', { title: 'x'.repeat(201) })).toBe(false);
  });
});
