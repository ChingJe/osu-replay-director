import { describe, expect, it, vi } from 'vitest';
import { defaultSkinIni } from '@ord/core';
import type { DifficultyPerformance, LibraryLocation, ScoreSnapshot } from '@ord/core';
import { OrdError } from '@ord/server';
import { createDispatcher, failureLogger, isValidRequest } from '../src/ipc/dispatcher.ts';
import type { IpcHandlers } from '../src/ipc/dispatcher.ts';

const location: LibraryLocation = {
  path: '/data',
  defaultPath: '/data',
  isDefault: true,
  fixed: false,
  files: 0,
  bytes: 0,
  problem: null,
};
const difficulty: DifficultyPerformance = {
  starRating: 1,
  maxCombo: 1,
  ssPp: 1,
  timedStars: [],
  strains: { sectionMs: 400, startTime: 0, skills: {} },
  calculatorVersion: 'test',
};

/** A token of the form the main process gives for a path. */
const TOKEN = '0123456789abcdef'.repeat(2);
/** Absolute paths on this computer. */
const local = process.platform === 'win32' ? ['C:\\a.osz', 'D:\\b'] : ['/a.osz', '/b'];

function handlers(overrides: Partial<IpcHandlers> = {}): IpcHandlers {
  return {
    'app.info': async () => ({
      version: '1.0.0',
      platform: 'linux',
      dataDir: '/data',
      cacheDir: '/cache',
    }),
    'app.log': async () => null,
    'app.saveCapture': async () => ({ folder: '/logs/audio-captures/x' }),
    'library.listBeatmapSets': async () => [],
    'library.listSkins': async () => [],
    'library.skinPresence': async () => [],
    'library.unlistedSkins': async () => [],
    'library.beatmapSetManifest': async ({ id }) => ({ id, files: {} }),
    'library.skinManifest': async ({ id }) => ({ id, files: {}, ini: defaultSkinIni() }),
    'library.listReplays': async () => [],
    'library.import': async ({ tokens }) =>
      tokens.map((token) => ({
        path: token,
        ok: true as const,
        type: 'skin' as const,
        id: 'x',
        change: 'added' as const,
      })),
    'library.listImportVideos': async () => [],
    'dialog.openImportFiles': async () => [],
    'library.dropFiles': async ({ paths }) => paths.map(() => ({ ok: true, token: TOKEN })),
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
    'sources.findSkins': async () => null,
    'dialog.pickFolder': async () => null,
    'library.delete': async ({ items }) => items.map(({ kind, id }) => ({ kind, id, ok: true })),
    'shell.showItem': async () => null,
    'shell.openLibraryFolder': async () => null,
    'shell.openFolder': async () => null,
    'library.location': async () => location,
    'library.checkMove': async ({ folder }) => ({
      target: folder,
      token: folder,
      problem: null,
      place: null,
      files: 0,
      bytes: 0,
      freeBytes: null,
    }),
    'library.move': async ({ token }) => ({ ...location, path: token, isDefault: false }),
    'library.resetLocation': async () => location,
    'library.checkUse': async ({ folder }) => ({
      target: folder,
      token: folder,
      problem: null,
      holds: { songs: 0, skins: 0, replays: 0, projects: 0, layoutPresets: 0 },
    }),
    'library.use': async ({ token }) => ({ ...location, path: token, isDefault: false }),
    'library.problem': async () => null,
    'library.openChosen': async () => location,
    'library.leftBehind': async () => [],
    'library.openLeft': async () => null,
    'pp.difficulty': async () => difficulty,
    'pp.play': async ({ snapshots }) => ({
      points: snapshots.map(({ time }) => ({ time, starRating: 1, pp: 1, fcPp: 1 })),
      finalPp: 1,
      fcPp: 1,
      ssPp: 1,
      calculatorVersion: 'test',
    }),
    'window.isFullScreen': async () => false,
    'window.setFullScreen': async () => null,
    'window.closeAnswer': async () => null,
    'window.runningWork': async () => ({ exports: { items: [], paused: false }, imports: 0 }),
    'window.setBackground': async () => null,
    ...rejectingServiceHandlers(),
    ...overrides,
  };
}

/**
 * The export, storage, osu! API and layout preset channels, which these routing tests never call: each
 * rejects. `dispatcher-export-api.test.ts` and `layout-preset-handlers.test.ts` cover them against
 * their real handlers.
 */
function rejectingServiceHandlers() {
  const reject = async () => {
    throw new OrdError('INTERNAL', 'Not used by these tests.');
  };
  return {
    'export.enqueue': reject,
    'dialog.pickOutputFolder': reject,
    'export.checkOutputFolder': reject,
    'export.queue': reject,
    'export.cancel': reject,
    'export.remove': reject,
    'export.move': reject,
    'export.setPaused': reject,
    'export.showFile': reject,
    'export.playFile': reject,
    'ffmpeg.status': reject,
    'ffmpeg.refresh': reject,
    'ffmpeg.configure': reject,
    'ffmpeg.testEncoders': reject,
    'dialog.pickExecutable': reject,
    'storage.usage': reject,
    'storage.clear': reject,
    'exportWorker.next': reject,
    'exportWorker.progress': reject,
    'exportWorker.writeFile': reject,
    'exportWorker.writeAudio': reject,
    'exportWorker.startFfmpeg': reject,
    'exportWorker.writeFrames': reject,
    'exportWorker.profile': reject,
    'exportWorker.note': reject,
    'exportWorker.restartFile': reject,
    'exportWorker.finish': reject,
    'exportWorker.fail': reject,
    'osuApi.status': reject,
    'osuApi.connect': reject,
    'osuApi.test': reject,
    'osuApi.disconnect': reject,
    'osuApi.beatmap': reject,
    'osuApi.cachedBeatmap': reject,
    'osuApi.leaderboard': reject,
    'osuApi.cachedLeaderboard': reject,
    'osuApi.user': reject,
    'osuApi.userBest': reject,
    'osuApi.dropReads': reject,
    'osuApi.pictures': reject,
    'osuApi.scoreLink': reject,
    'osuApi.downloadReplay': reject,
    'osuApi.knownPlayers': reject,
    'osuApi.copyPlayer': reject,
    'layoutPresets.list': reject,
    'layoutPresets.listNewer': reject,
    'layoutPresets.get': reject,
    'layoutPresets.save': reject,
    'layoutPresets.pendingUpgrades': reject,
    'layoutPresets.writeUpgraded': reject,
    'layoutPresets.rename': reject,
    'layoutPresets.duplicate': reject,
    'layoutPresets.delete': reject,
    'layoutPresets.exportFile': reject,
    'layoutPresets.pickFile': reject,
    'layoutPresets.dropFile': reject,
    'layoutPresets.previewImport': reject,
    'layoutPresets.import': reject,
    'stylePacks.list': reject,
    'stylePacks.pickFile': reject,
    'stylePacks.previewInstall': reject,
    'stylePacks.install': reject,
    'stylePacks.remove': reject,
    'styleFolders.create': reject,
    'styleFolders.open': reject,
    'styleFolders.previewLook': reject,
    'styleFolders.createLook': reject,
    'styleFolders.applied': reject,
    'styleFolders.saveLayout': reject,
    'styleFolders.saveToMine': reject,
    'styleFolders.follow': reject,
    'styleFolders.show': reject,
    'styleFolders.useVersion': reject,
    'styleFolders.stop': reject,
    'styleFolders.saveAs': reject,
    'styleFolders.offer': reject,
    'styleFolders.drafts': reject,
    'projects.list': reject,
    'projects.get': reject,
    'projects.setAside': reject,
    'projects.save': reject,
    'projects.rename': reject,
    'projects.duplicate': reject,
    'projects.delete': reject,
    'projects.keepPictures': reject,
    'projects.exportPlan': reject,
    'projects.exportFile': reject,
    'projects.pickExportFolder': reject,
    'projects.exportInto': reject,
    'projects.pickFile': reject,
    'projects.dropFile': reject,
    'projects.previewImport': reject,
    'projects.import': reject,
    'assets.list': reject,
    'dialog.pickAsset': reject,
    'assets.addPicture': reject,
    'assets.removeUnused': reject,
    'assets.unused': reject,
    'assets.usage': reject,
    'assets.trash': reject,
    'dialog.pickMedia': reject,
    'media.dropFiles': reject,
    'media.inspect': reject,
    'media.inspectSetFile': reject,
    'media.import': reject,
    'media.cancelImport': reject,
    'media.status': reject,
    'media.relinkCandidates': reject,
    'dialog.pickRelink': reject,
    'media.relink': reject,
    'media.acceptChange': reject,
    'media.removeLink': reject,
    'media.copyLinked': reject,
    'media.showFile': reject,
    'media.savePeaks': reject,
    'settings.read': reject,
    'settings.writePortable': reject,
    'settings.writeMachine': reject,
    'settings.exportFile': reject,
    'settings.importFile': reject,
    'updates.status': reject,
    'updates.check': reject,
    'updates.dismiss': reject,
    'practice.state': reject,
    'practice.start': reject,
    'practice.leave': reject,
    'thumbnail.save': reject,
  };
}

describe('dispatcher', () => {
  it('routes valid calls to their handler', async () => {
    const dispatch = createDispatcher(handlers());
    expect(await dispatch('app.info', {})).toEqual({
      ok: true,
      value: {
        version: '1.0.0',
        platform: 'linux',
        dataDir: '/data',
        cacheDir: '/cache',
      },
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
        error: { code: 'INVALID_CALL', message: 'Unknown channel.' },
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
          throw new Error('EACCES: permission denied, scandir /home/me/skins');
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

describe('failed requests', () => {
  it('are told to the log with what the system said, which the page never gets', async () => {
    const cause = new Error('EBUSY: resource busy or locked');
    const causes: unknown[] = [];
    const dispatch = createDispatcher(
      handlers({
        'library.skinManifest': async () => {
          throw new OrdError('IN_USE', 'A file is open in another program.', cause);
        },
      }),
      () => {},
      (_channel, _error, why) => causes.push(why),
    );
    expect(await dispatch('library.skinManifest', { id: 'imported:x' })).toEqual({
      ok: false,
      error: { code: 'IN_USE', message: 'A file is open in another program.' },
    });
    expect(causes).toEqual([cause]);
  });

  it('are written with their cause, but one the user cancelled', async () => {
    const write = vi.fn();
    const cause = new Error('EBUSY: C:\\skin.ini');
    const thrown = [new OrdError('IN_USE', 'It is open.', cause), new OrdError('CANCELLED', 'No.')];
    const dispatch = createDispatcher(
      handlers({ 'library.skinManifest': () => Promise.reject(thrown.shift()) }),
      () => {},
      failureLogger({ write }),
    );
    await dispatch('library.skinManifest', { id: 'imported:x' });
    await dispatch('library.skinManifest', { id: 'imported:x' });
    expect(write.mock.calls).toEqual([
      ['warn', 'Request library.skinManifest failed (IN_USE): It is open.', cause],
    ]);
  });

  it('are told to the log with the channel and the error, never the request', async () => {
    const failed: Array<[string, string, string]> = [];
    const dispatch = createDispatcher(
      handlers({
        'library.skinManifest': async () => {
          throw new OrdError('NOT_FOUND', 'Skin not found.');
        },
      }),
      () => {},
      (channel, error) => failed.push([channel, error.code, error.message]),
    );
    await dispatch('library.skinManifest', { id: 'imported:secret-name' });
    expect(failed).toEqual([['library.skinManifest', 'NOT_FOUND', 'Skin not found.']]);
    // A request that succeeds, or is not valid at all, is not a failure of a handler.
    await dispatch('app.info', {});
    await dispatch('app.info', { extra: 1 });
    expect(failed).toHaveLength(1);
  });
});

describe('log entries from a page', () => {
  it('are accepted for a warning or an error with a message and a detail or null', () => {
    expect(isValidRequest('app.log', { level: 'error', message: 'x', detail: null })).toBe(true);
    expect(isValidRequest('app.log', { level: 'warn', message: '', detail: 'stack' })).toBe(true);
    for (const bad of [
      { level: 'info', message: 'x', detail: null },
      { level: 'error', message: 1, detail: null },
      { level: 'error', message: 'x' },
      { level: 'error', message: 'x', detail: null, more: 1 },
      { level: 'error', message: 'x'.repeat(20_001), detail: null },
      { level: 'error', message: 'x', detail: 'y'.repeat(20_001) },
    ]) {
      expect(isValidRequest('app.log', bad)).toBe(false);
    }
  });
});

describe('request validation', () => {
  it('accepts exactly the expected shapes', () => {
    expect(isValidRequest('app.info', {})).toBe(true);
    for (const id of ['imported:abc', 'builtin:clean', 'stable:1', 'lazer:x:y']) {
      expect(isValidRequest('library.skinManifest', { id })).toBe(true);
      expect(isValidRequest('library.beatmapSetManifest', { id })).toBe(true);
    }
    expect(isValidRequest('library.import', { tokens: [] })).toBe(true);
    expect(isValidRequest('library.listReplays', {})).toBe(true);
    // A project may name a skin of a source this version does not know.
    expect(isValidRequest('library.skinPresence', { ids: ['imported:a', 'cloud:b'] })).toBe(true);
    expect(isValidRequest('library.skinPresence', { ids: [1] })).toBe(false);
    expect(isValidRequest('library.skinPresence', { ids: 'imported:a' })).toBe(false);
    expect(isValidRequest('library.skinPresence', {})).toBe(false);
    expect(
      isValidRequest('library.listReplays', { beatmapMd5: '0123456789abcdef'.repeat(2) }),
    ).toBe(true);
    expect(isValidRequest('library.import', { tokens: [TOKEN, TOKEN] })).toBe(true);
    expect(isValidRequest('library.import', { tokens: [TOKEN], videos: true })).toBe(true);
    expect(isValidRequest('library.listImportVideos', { tokens: [TOKEN] })).toBe(true);
    expect(isValidRequest('library.dropFiles', { paths: local })).toBe(true);
    expect(
      isValidRequest('library.import', { tokens: [] }) &&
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

    // The page names files to import by tokens only, never by path.
    const imports: unknown[] = [
      {},
      { paths: ['/a.osz'] },
      { tokens: ['/a.osz'] },
      { tokens: ['C:\\a.osz'] },
      { tokens: [TOKEN.toUpperCase()] },
      { tokens: [`${TOKEN}0`] },
      { tokens: TOKEN },
      { tokens: [1] },
      { tokens: [TOKEN], extra: true },
      { tokens: [TOKEN], videos: 'yes' },
      { videos: true },
      { tokens: Array.from({ length: 1001 }, () => TOKEN) },
    ];
    for (const request of imports) expect(isValidRequest('library.import', request)).toBe(false);

    // Dropped paths: 1 to 1,000 strings (the handler refuses each path that is not local).
    const drops: unknown[] = [
      {},
      { paths: [] },
      { paths: '/a.osz' },
      { paths: [1] },
      { paths: [''] },
      { paths: ['x'.repeat(40_000)] },
      { paths: [local[0]], extra: true },
      { paths: Array.from({ length: 1001 }, () => local[0]) },
    ];
    for (const request of drops) {
      expect(isValidRequest('library.dropFiles', request), JSON.stringify(request)).toBe(false);
    }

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

  it('takes only a boolean to set the full screen', () => {
    expect(isValidRequest('window.isFullScreen', {})).toBe(true);
    expect(isValidRequest('window.setFullScreen', { on: true })).toBe(true);
    expect(isValidRequest('window.setFullScreen', { on: false })).toBe(true);
    const bad: unknown[] = [{}, { on: 1 }, { on: 'true' }, { on: true, window: 2 }, null, []];
    for (const request of bad) expect(isValidRequest('window.setFullScreen', request)).toBe(false);
    expect(isValidRequest('window.isFullScreen', { on: true })).toBe(false);
  });

  it('takes only a #rrggbb colour as the window background', () => {
    for (const color of ['#0d1016', '#0D1016', '#ffffff']) {
      expect(isValidRequest('window.setBackground', { color })).toBe(true);
      expect(isValidRequest('window.setBackground', { color, text: '#5a5a63' })).toBe(true);
    }
    const bad: unknown[] = [
      {},
      { color: '' },
      { color: '#fff' },
      { color: '0d1016' },
      { color: '#0d101' },
      { color: '#0d10166' },
      { color: '#0d101g' },
      { color: 'red' },
      { color: 'url(x)' },
      { color: '#0d1016;}' },
      { color: 0x0d1016 },
      { color: '#0d1016', extra: 1 },
      { color: '#0d1016', text: 'red' },
      { color: '#0d1016', text: '#fff' },
      { color: '#0d1016', text: 5 },
      { text: '#5a5a63' },
      { color: '#0d1016', text: '#5a5a63', extra: 1 },
      null,
      [],
    ];
    for (const request of bad) {
      expect(isValidRequest('window.setBackground', request), JSON.stringify(request)).toBe(false);
    }
    // Both looks of the System mode: whole, and each a look.
    const dark = { color: '#0c0c0e' };
    const light = { color: '#efeff1', text: '#5a5a63' };
    expect(
      isValidRequest('window.setBackground', { color: '#efeff1', system: { dark, light } }),
    ).toBe(true);
    for (const system of [
      { dark },
      { dark, light, other: dark },
      { dark, light: { color: 'red' } },
      { dark: { color: '#0c0c0e', extra: 1 }, light },
      null,
      [],
    ]) {
      expect(
        isValidRequest('window.setBackground', { color: '#efeff1', system }),
        JSON.stringify(system),
      ).toBe(false);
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
      { source: 'lazer', mode: 'manual', folder: TOKEN },
      { source: 'lazer', mode: 'manual' },
      { source: 'stable', mode: 'manual', folder: TOKEN, songsFolder: TOKEN },
      { source: 'stable', mode: 'manual', songsFolder: TOKEN },
      { source: 'stable', mode: 'manual', folder: TOKEN, songsFolder: null },
    ]) {
      expect(isValidRequest('sources.configure', request), JSON.stringify(request)).toBe(true);
    }
    expect(isValidRequest('sources.rescan', {})).toBe(true);
    expect(isValidRequest('sources.rescan', { sources: ['lazer'] })).toBe(true);
    expect(isValidRequest('sources.rescan', { sources: ['stable', 'lazer'] })).toBe(true);
    expect(isValidRequest('sources.status', {})).toBe(true);
    expect(isValidRequest('sources.check', {})).toBe(true);
    expect(isValidRequest('sources.findSkins', { ids: ['stable:a', 'cloud:b'] })).toBe(true);
    expect(isValidRequest('dialog.pickFolder', { title: 'Choose' })).toBe(true);
  });

  it('rejects anything else', () => {
    for (const request of [
      {},
      { source: 'imported', mode: 'auto' },
      { source: 'stable', mode: 'sometimes' },
      // Folders come as tokens of picked folders, never as paths.
      { source: 'stable', mode: 'manual', path: absolute },
      { source: 'stable', mode: 'manual', folder: absolute },
      { source: 'stable', mode: 'manual', folder: TOKEN, songsPath: songs },
      { source: 'stable', mode: 'manual', folder: TOKEN, songsFolder: songs },
      { source: 'stable', mode: 'manual', folder: null },
      { source: 'stable', mode: 'auto', folder: TOKEN },
      { source: 'stable', mode: 'off', songsFolder: TOKEN },
      { source: 'lazer', mode: 'manual', folder: TOKEN, songsFolder: TOKEN },
      { source: 'stable', mode: 'manual', folder: TOKEN, extra: 1 },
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
    expect(isValidRequest('sources.check', { sources: ['lazer'] })).toBe(false);
    expect(isValidRequest('sources.findSkins', { ids: [1] })).toBe(false);
    expect(isValidRequest('dialog.pickFolder', {})).toBe(false);
    expect(isValidRequest('dialog.pickFolder', { title: 'x'.repeat(201) })).toBe(false);
  });
});

describe('library operation and pp channels', () => {
  const target = process.platform === 'win32' ? 'D:\\Library' : '/mnt/library';
  const md5 = '0123456789abcdef'.repeat(2);
  const beatmap = { setId: 'stable:123', md5 };
  const statistics = {
    great: 1,
    ok: 0,
    meh: 0,
    miss: 0,
    largeTickHit: 0,
    largeTickMiss: 0,
    smallTickHit: 0,
    smallTickMiss: 0,
    sliderTailHit: 0,
  };
  const snapshot = (time: number): ScoreSnapshot => ({ time, objects: 1, maxCombo: 1, statistics });
  const valid: Array<[Parameters<typeof isValidRequest>[0], unknown]> = [
    ['library.delete', { items: [{ kind: 'replays', id: 'imported:abc' }] }],
    ['shell.showItem', { kind: 'songs', id: 'stable:12 Artist - Title' }],
    ['shell.openLibraryFolder', {}],
    ['shell.openFolder', { folder: 'cache' }],
    ['shell.openFolder', { folder: 'stable' }],
    ['shell.openFolder', { folder: 'lazer' }],
    ['library.location', {}],
    ['library.checkMove', { folder: TOKEN }],
    ['library.move', { token: TOKEN }],
    ['library.resetLocation', {}],
    ['library.problem', {}],
    ['library.problem', { again: true }],
    ['library.leftBehind', {}],
    ['library.leftBehind', { told: true }],
    ['library.openLeft', { token: TOKEN }],
    ['library.openChosen', {}],
    ['pp.difficulty', { beatmap, mods: [] }],
    [
      'pp.difficulty',
      { beatmap, mods: [{ acronym: 'DT', settings: { speed_change: 1.3 } }, { acronym: 'HD' }] },
    ],
    ['pp.play', { beatmap, mods: [{ acronym: 'CL' }], snapshots: [snapshot(0), snapshot(0)] }],
    [
      'pp.play',
      {
        beatmap,
        mods: [{ acronym: 'CL' }],
        snapshots: [{ ...snapshot(0), legacyTotalScore: 300 }],
      },
    ],
  ];

  it('route every new channel to its handler', async () => {
    const dispatch = createDispatcher(handlers());
    for (const [channel, request] of valid) {
      const result = await dispatch(channel, request);
      expect(result.ok, `${channel} ${JSON.stringify(request)}`).toBe(true);
    }
    expect(await dispatch('library.move', { token: TOKEN })).toEqual({
      ok: true,
      value: { ...location, path: TOKEN, isDefault: false },
    });
  });

  it('reject malformed requests before any handler runs', async () => {
    const spy = vi.fn();
    const dispatch = createDispatcher(
      handlers({
        'library.delete': spy,
        'pp.play': spy,
        'library.move': spy,
        'library.checkMove': spy,
      }),
    );
    for (const [channel, request] of [
      ['library.delete', { items: [] }],
      ['library.delete', { items: [{ kind: 'maps', id: 'imported:a' }] }],
      ['library.delete', { items: [{ kind: 'songs', id: 'nope' }] }],
      ['library.delete', { items: [{ kind: 'songs', id: 'imported:a', extra: 1 }] }],
      [
        'library.delete',
        { items: Array.from({ length: 1001 }, () => ({ kind: 'songs', id: 'imported:a' })) },
      ],
      // Only a token the main process gave names the folder, never a path.
      ['library.move', { target }],
      ['library.move', { token: target }],
      ['library.move', { token: `${TOKEN}\0` }],
      ['library.move', {}],
      ['library.checkMove', { target }],
      ['library.checkMove', { folder: target }],
      ['pp.play', { beatmap, mods: [], snapshots: [snapshot(5), snapshot(4)] }],
      ['pp.play', { beatmap, mods: [], snapshots: [{ ...snapshot(0), objects: -1 }] }],
      ['pp.play', { beatmap, mods: [], snapshots: [{ ...snapshot(0), time: Number.NaN }] }],
      [
        'pp.play',
        { beatmap, mods: [], snapshots: [{ ...snapshot(0), statistics: { ...statistics, x: 1 } }] },
      ],
      ['pp.play', { beatmap, mods: [] }],
      ['pp.play', { beatmap, mods: [], snapshots: [{ ...snapshot(0), legacyTotalScore: -1 }] }],
      ['pp.play', { beatmap, mods: [], snapshots: [{ ...snapshot(0), legacyTotalScore: '1' }] }],
    ] as const) {
      expect(await dispatch(channel, request), JSON.stringify(request)).toMatchObject({
        ok: false,
        error: { code: 'INVALID_CALL' },
      });
    }
    expect(spy).not.toHaveBeenCalled();
  });

  it('check the shapes of item keys and pp requests', () => {
    for (const request of [
      { kind: 'skins', id: 'builtin:clean' },
      { kind: 'replays', id: 'lazer:abc' },
    ]) {
      expect(isValidRequest('shell.showItem', request)).toBe(true);
    }
    for (const request of [{}, { kind: 'songs' }, { id: 'imported:a' }, { kind: 1, id: 'x:y' }]) {
      expect(isValidRequest('shell.showItem', request), JSON.stringify(request)).toBe(false);
    }
    for (const request of [
      { beatmap, mods: [], extra: 1 },
      { beatmap: { setId: 'stable:1' }, mods: [] },
      { beatmap: { setId: 'nope', md5 }, mods: [] },
      { beatmap: { setId: 'stable:1', md5: md5.toUpperCase() }, mods: [] },
      { beatmap, mods: 'HD' },
      { beatmap, mods: [{ acronym: '' }] },
      { beatmap, mods: [{ acronym: 'H D' }] },
      { beatmap, mods: [{ acronym: 'DT', settings: { speed_change: null } }] },
      { beatmap, mods: [{ acronym: 'DT', settings: [] }] },
      { beatmap, mods: [{ acronym: 'DT', extra: 1 }] },
      { beatmap, mods: Array.from({ length: 33 }, () => ({ acronym: 'HD' })) },
    ]) {
      expect(isValidRequest('pp.difficulty', request), JSON.stringify(request)).toBe(false);
    }
    expect(isValidRequest('library.location', { now: 1 })).toBe(false);
    expect(isValidRequest('library.resetLocation', { target })).toBe(false);
    expect(isValidRequest('shell.openLibraryFolder', { id: 'x' })).toBe(false);
    // Only a folder's name; never a path.
    for (const request of [
      {},
      { folder: 'library' },
      { folder: '/home/someone' },
      { folder: 'cache', path: '/tmp' },
      { folder: ['cache'] },
      null,
    ]) {
      expect(isValidRequest('shell.openFolder', request), JSON.stringify(request)).toBe(false);
    }
  });
});

describe('audio captures from a test build', () => {
  const file = (name: string, bytes = 8) => ({ name, data: new ArrayBuffer(bytes) });
  it('are accepted with a few plain file names of the extensions it writes', () => {
    expect(
      isValidRequest('app.saveCapture', {
        files: [file('summary.txt'), file('a-b_1.wav'), file('events.json')],
      }),
    ).toBe(true);
  });

  it('are refused for bad names, device names, repeated names, bad data and too much of it', () => {
    for (const bad of [
      { files: [] },
      { files: [file('../x.wav')] },
      { files: [file('.hidden')] },
      { files: [file('a/b.wav')] },
      { files: [file('a.exe')] },
      { files: [file('noextension')] },
      { files: [file('a.b.wav')] },
      { files: [file(`${'x'.repeat(65)}.wav`)] },
      { files: [file('con.txt')] },
      { files: [file('NUL.wav')] },
      { files: [file('com1.json')] },
      { files: [file('lpt9.txt')] },
      { files: [file('a.wav'), file('A.WAV')] },
      { files: [file('a.wav', 0)] },
      { files: [{ name: 'a.wav', data: 'text' }] },
      { files: Array.from({ length: 17 }, (_, k) => file(`f${k}.wav`)) },
      { files: [file('a.wav')], more: 1 },
    ]) {
      expect(isValidRequest('app.saveCapture', bad)).toBe(false);
    }
    // 129 MB in all: no single file is over the total, yet together they are.
    const big = 64 * 1024 * 1024;
    const files = [file('a.wav', big), file('b.wav', big), file('c.txt', 1024 * 1024)];
    expect(isValidRequest('app.saveCapture', { files })).toBe(false);
    expect(isValidRequest('app.saveCapture', { files: files.slice(0, 2) })).toBe(true);
  });
});
