import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type {
  DeleteResult,
  FfmpegInfo,
  ImportResult,
  IpcEventName,
  IpcEvents,
  LibraryItemKey,
  LibraryKind,
  LibraryLocation,
  LocalSourceStatus,
} from '@ord/core';
import { OrdError } from '@ord/server';
import type {
  ExportQueue,
  FfmpegService,
  LibraryService,
  OsuApiService,
  AssetLibrary,
  ProfileService,
  StorageService,
} from '@ord/server';
import { sampleProfile } from '../../../test-support/profiles.ts';
import { createDispatcher } from '../src/dispatcher.ts';
import {
  IMPORT_DIALOG_OPTIONS,
  REFUSED_WHILE_MOVING,
  changedKinds,
  createHandlers,
  executableDialogOptions,
} from '../src/handlers.ts';
import type { HandlerContext } from '../src/handlers.ts';

type ImportedType = Extract<ImportResult, { ok: true }>['type'];
const ok = (type: ImportedType, id: string): ImportResult => ({
  path: `/in/${id}`,
  ok: true,
  type,
  id: `imported:${id}`,
  change: 'added',
});
const failed: ImportResult = {
  path: '/in/broken.osz',
  ok: false,
  error: { code: 'INVALID_ARCHIVE', message: 'broken' },
};

const FFMPEG_INFO: FfmpegInfo = {
  found: true,
  path: '/usr/bin/ffmpeg',
  userChosen: false,
  version: '7.1',
  encoders: [{ encoder: 'libx264', state: 'available' }],
  aac: true,
};

function setup(results: ImportResult[] = []) {
  const events: Array<[IpcEventName, unknown]> = [];
  const library = {
    importPaths: vi.fn(async () => results),
    listBeatmapSets: vi.fn(async () => []),
    listReplays: vi.fn(async () => []),
    sources: vi.fn(async () => []),
    configureSource: vi.fn(async () => ({ source: 'lazer' })),
    rescan: vi.fn(async () => []),
    rereadImported: vi.fn(async () => ['songs']),
    checkSources: vi.fn(async () => []),
    deleteItems: vi.fn(async (items: LibraryItemKey[]): Promise<DeleteResult[]> =>
      items.map(({ kind, id }) =>
        id.endsWith('locked')
          ? { kind, id, ok: false, error: { code: 'IN_USE', message: 'In use.' } }
          : { kind, id, ok: true },
      ),
    ),
    itemPath: vi.fn(async ({ id }: LibraryItemKey) => `/folder/${id}`),
  } as unknown as LibraryService;
  const location: LibraryLocation = {
    path: '/data',
    defaultPath: '/data',
    isDefault: true,
    fixed: false,
    files: 3,
    bytes: 30,
  };
  const libraryLocation = {
    path: '/data',
    moving: false as boolean,
    location: vi.fn(async () => location),
    checkMove: vi.fn(async (target: string) => ({
      target,
      problem: null,
      files: 3,
      bytes: 30,
      freeBytes: 100,
    })),
    move: vi.fn(async (target: string) => ({ ...location, path: target, isDefault: false })),
    resetLocation: vi.fn(async () => location),
  } satisfies HandlerContext['libraryLocation'];
  const performance = {
    difficulty: vi.fn(async () => ({
      starRating: 5,
      maxCombo: 100,
      ssPp: 200,
      timedStars: [],
      strains: { sectionMs: 400, startTime: 0, skills: {} },
      calculatorVersion: '1',
    })),
    play: vi.fn(async (): Promise<never> => {
      throw new OrdError('HELPER_UNAVAILABLE', 'No helper.');
    }),
  };
  const warnings: Array<[string, unknown]> = [];
  const context: HandlerContext = {
    warn: (message, error) => warnings.push([message, error]),
    library,
    performance,
    exports: {} as ExportQueue,
    storage: {} as StorageService,
    libraryLocation,
    trashItem: vi.fn(async () => {}),
    openFolder: vi.fn(async () => {}),
    cacheDir: '/cache',
    showInFolder: vi.fn(),
    appInfo: { version: '1.2.3', platform: 'linux', dataDir: '/data' },
    showOpenDialog: vi.fn(async () => ['/picked.osz']),
    pickFolder: vi.fn(async () => '/picked'),
    isFullScreen: vi.fn(() => true),
    setFullScreen: vi.fn(),
    ffmpeg: {
      status: vi.fn(async () => FFMPEG_INFO),
      configure: vi.fn(async () => ({ ...FFMPEG_INFO, userChosen: true })),
      testEncoders: vi.fn(async () => FFMPEG_INFO),
      executable: vi.fn(async () => '/usr/bin/ffmpeg'),
    } satisfies FfmpegService,
    emit: <E extends IpcEventName>(event: E, payload: IpcEvents[E]) => {
      events.push([event, payload]);
    },
    osuApi: {} as OsuApiService,
    profiles: {} as ProfileService,
    assets: {} as AssetLibrary,
    showSaveDialog: vi.fn(async () => null),
  };
  return {
    handlers: createHandlers(context),
    warnings,
    context,
    library,
    libraryLocation,
    performance,
    events,
  };
}

describe('library.import', () => {
  it('announces library.changed with the kinds that changed, after importing', async () => {
    const results = [ok('skin', 's'), failed, ok('beatmapset', 'b')];
    const { handlers, library, events } = setup(results);
    expect(await handlers['library.import']({ paths: ['/a', '/b', '/c'] })).toEqual(results);
    expect(library.importPaths).toHaveBeenCalledWith(['/a', '/b', '/c']);
    expect(events).toEqual([['library.changed', { kinds: ['songs', 'skins'] }]]);
  });

  it('announces nothing when nothing was imported', async () => {
    const { handlers, events } = setup([failed]);
    await handlers['library.import']({ paths: ['/in/broken.osz'] });
    expect(events).toEqual([]);
  });
});

describe('changedKinds', () => {
  it('lists each kind once, songs first', () => {
    expect(changedKinds([])).toEqual([]);
    expect(changedKinds([failed])).toEqual([]);
    expect(changedKinds([ok('skin', 'a'), ok('skin', 'b')])).toEqual(['skins']);
    expect(changedKinds([ok('beatmapset', 'a'), failed])).toEqual(['songs']);
    expect(changedKinds([ok('skin', 'a'), ok('beatmapset', 'b')])).toEqual(['songs', 'skins']);
    expect(changedKinds([ok('replay', 'r'), ok('skin', 'a'), ok('beatmapset', 'b')])).toEqual([
      'songs',
      'skins',
      'replays',
    ]);
  });
});

describe('library.listReplays', () => {
  it('passes the beatmap MD5 filter on, or none', async () => {
    const { handlers, library } = setup();
    await handlers['library.listReplays']({});
    await handlers['library.listReplays']({ beatmapMd5: 'a'.repeat(32) });
    expect(library.listReplays).toHaveBeenNthCalledWith(1, undefined);
    expect(library.listReplays).toHaveBeenNthCalledWith(2, 'a'.repeat(32));
  });
});

describe('other channels', () => {
  it('answers app.info and the import dialog from the context', async () => {
    const { handlers, context, events } = setup();
    expect(await handlers['app.info']({})).toEqual({
      version: '1.2.3',
      platform: 'linux',
      dataDir: '/data',
    });
    expect(await handlers['dialog.openImportFiles']({})).toEqual(['/picked.osz']);
    expect(context.showOpenDialog).toHaveBeenCalledWith(IMPORT_DIALOG_OPTIONS);
    expect(IMPORT_DIALOG_OPTIONS.filters[0]?.extensions).toEqual(['osz', 'osk', 'osr']);
    expect(events).toEqual([]);
  });
});

describe('window channels', () => {
  it('read and set the full screen of the window', async () => {
    const { handlers, context } = setup([]);
    expect(await handlers['window.isFullScreen']({})).toBe(true);
    expect(await handlers['window.setFullScreen']({ on: false })).toBeNull();
    expect(context.setFullScreen).toHaveBeenCalledWith(false);
  });
});

describe('local source channels', () => {
  it('pass the requests on to the library and the folder picker', async () => {
    const { handlers, library, context, events } = setup();
    await handlers['sources.status']({});
    await handlers['sources.configure']({ source: 'lazer', mode: 'manual', path: '/l' });
    await handlers['sources.rescan']({});
    await handlers['sources.rescan']({ sources: ['stable'] });
    await handlers['sources.check']({});
    expect(await handlers['dialog.pickFolder']({ title: 'Pick' })).toBe('/picked');
    expect(library.sources).toHaveBeenCalledTimes(1);
    expect(library.configureSource).toHaveBeenCalledWith({
      source: 'lazer',
      mode: 'manual',
      path: '/l',
    });
    expect(library.rescan).toHaveBeenNthCalledWith(1, undefined);
    expect(library.rescan).toHaveBeenNthCalledWith(2, ['stable']);
    // Rescanning everything reads the library's own folder again too, and tells what changed.
    expect(library.rereadImported).toHaveBeenCalledTimes(1);
    expect(library.checkSources).toHaveBeenCalledTimes(1);
    expect(context.pickFolder).toHaveBeenCalledWith('Pick');
    // The reread is not waited for; it tells what changed when it is done.
    await vi.waitFor(() => expect(events).toEqual([['library.changed', { kinds: ['songs'] }]]));
  });

  it('answer a rescan at once, whether reading the library folder again is slow or fails', async () => {
    const { handlers, library, events, warnings } = setup();
    let finish: (kinds: LibraryKind[]) => void = () => {};
    vi.mocked(library.rereadImported).mockImplementationOnce(
      () => new Promise<LibraryKind[]>((resolve) => (finish = resolve)),
    );
    // Answers although the reread has not finished.
    expect(await handlers['sources.rescan']({})).toEqual([]);
    expect(events).toEqual([]);
    finish(['skins']);
    await vi.waitFor(() => expect(events).toEqual([['library.changed', { kinds: ['skins'] }]]));

    const failure = new Error('gone');
    vi.mocked(library.rereadImported).mockRejectedValueOnce(failure);
    expect(await handlers['sources.rescan']({})).toEqual([]);
    expect(library.rescan).toHaveBeenCalledTimes(2);
    await vi.waitFor(() =>
      expect(warnings).toEqual([['The library folder could not be read again.', failure]]),
    );
    expect(events).toHaveLength(1);
  });
});

describe('ffmpeg channels', () => {
  it('pass the requests on to the ffmpeg service', async () => {
    const { handlers, context } = setup();
    expect(await handlers['ffmpeg.status']({})).toEqual(FFMPEG_INFO);
    expect((await handlers['ffmpeg.configure']({ path: '/opt/ffmpeg' })).userChosen).toBe(true);
    await handlers['ffmpeg.configure']({ path: null });
    expect(await handlers['ffmpeg.testEncoders']({})).toEqual(FFMPEG_INFO);
    expect(context.ffmpeg.configure).toHaveBeenNthCalledWith(1, '/opt/ffmpeg');
    expect(context.ffmpeg.configure).toHaveBeenNthCalledWith(2, null);
    expect(context.ffmpeg.testEncoders).toHaveBeenCalledTimes(1);
  });

  it('pick one executable file, or null when cancelled', async () => {
    const { handlers, context } = setup();
    expect(await handlers['dialog.pickExecutable']({ title: 'Choose ffmpeg' })).toBe('/picked.osz');
    expect(context.showOpenDialog).toHaveBeenCalledWith(executableDialogOptions('Choose ffmpeg'));
    vi.mocked(context.showOpenDialog).mockResolvedValueOnce([]);
    expect(await handlers['dialog.pickExecutable']({ title: 'Choose ffmpeg' })).toBeNull();
  });

  it('offer programs first on Windows', () => {
    expect(executableDialogOptions('Pick', 'win32')).toEqual({
      title: 'Pick',
      properties: ['openFile'],
      filters: [
        { name: 'Programs', extensions: ['exe'] },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    expect(executableDialogOptions('Pick', 'darwin').filters).toEqual([
      { name: 'All files', extensions: ['*'] },
    ]);
  });
});

describe('library files', () => {
  it('deletes through the trash and announces the kinds that changed', async () => {
    const { handlers, library, context, events } = setup();
    const items = [
      { kind: 'replays' as const, id: 'imported:a' },
      { kind: 'songs' as const, id: 'imported:locked' },
      { kind: 'skins' as const, id: 'imported:b' },
    ];
    const results = await handlers['library.delete']({ items });
    expect(results.map((result) => result.ok)).toEqual([true, false, true]);
    expect(library.deleteItems).toHaveBeenCalledWith(items, context.trashItem);
    expect(events).toEqual([['library.changed', { kinds: ['skins', 'replays'] }]]);
    await handlers['library.delete']({ items: [items[1]!] });
    expect(events).toHaveLength(1);
  });

  it('shows items and the library folder in the file manager', async () => {
    const { handlers, context } = setup();
    expect(await handlers['shell.showItem']({ kind: 'songs', id: 'stable:x' })).toBeNull();
    expect(context.showInFolder).toHaveBeenCalledWith('/folder/stable:x');
    expect(await handlers['shell.openLibraryFolder']({})).toBeNull();
    expect(context.openFolder).toHaveBeenCalledWith('/data');
  });

  it('opens the cache and osu! folders by name, never a path from the page', async () => {
    const { handlers, context, library } = setup();
    const root = await mkdtemp(path.join(tmpdir(), 'ord-open-folder-'));
    try {
      const status = (source: 'stable' | 'lazer', folder: string | null): LocalSourceStatus => ({
        source,
        mode: 'auto',
        path: folder,
        state: folder === null ? 'notFound' : 'ready',
        scannedAt: null,
        counts: { beatmapSets: 0, skins: 0, replays: 0 },
      });
      vi.mocked(library.sources).mockResolvedValue([
        status('stable', path.join(root, 'stable')),
        status('lazer', null),
      ]);
      context.cacheDir = root;
      expect(await handlers['shell.openFolder']({ folder: 'cache' })).toBeNull();
      expect(context.openFolder).toHaveBeenLastCalledWith(root);
      // A folder that is not there, or an installation without one, is NOT_FOUND.
      const dispatch = createDispatcher(handlers, () => {});
      for (const folder of ['stable', 'lazer'] as const) {
        const result = await dispatch('shell.openFolder', { folder });
        expect(result.ok ? 'ok' : result.error.code, folder).toBe('NOT_FOUND');
      }
      await mkdir(path.join(root, 'stable'));
      expect(await handlers['shell.openFolder']({ folder: 'stable' })).toBeNull();
      expect(context.openFolder).toHaveBeenLastCalledWith(path.join(root, 'stable'));
      context.cacheDir = path.join(root, 'missing');
      const missing = await dispatch('shell.openFolder', { folder: 'cache' });
      expect(missing.ok ? 'ok' : missing.error.code).toBe('NOT_FOUND');
      expect(context.openFolder).toHaveBeenCalledTimes(2);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('answers the location channels from the library location, and app.info follows it', async () => {
    const { handlers, libraryLocation } = setup();
    expect((await handlers['library.location']({})).path).toBe('/data');
    expect((await handlers['library.checkMove']({ target: '/new' })).target).toBe('/new');
    expect((await handlers['library.move']({ target: '/new' })).path).toBe('/new');
    expect(libraryLocation.move).toHaveBeenCalledWith('/new');
    await handlers['library.resetLocation']({});
    expect(libraryLocation.resetLocation).toHaveBeenCalled();
    libraryLocation.path = '/new';
    expect((await handlers['app.info']({})).dataDir).toBe('/new');
  });

  it('refuses the channels that list or change the library while it moves', async () => {
    const { handlers, libraryLocation, library } = setup();
    const dispatch = createDispatcher(handlers, () => {});
    libraryLocation.moving = true;
    const beatmap = { setId: 'imported:a', md5: 'a'.repeat(32) };
    const requests: Record<(typeof REFUSED_WHILE_MOVING)[number], unknown> = {
      'library.listBeatmapSets': {},
      'library.listSkins': {},
      'library.beatmapSetManifest': { id: 'imported:a' },
      'library.skinManifest': { id: 'imported:a' },
      'library.listReplays': {},
      'library.import': { paths: ['/a.osz'] },
      'library.delete': { items: [{ kind: 'songs', id: 'imported:a' }] },
      'shell.showItem': { kind: 'songs', id: 'imported:a' },
      'shell.openLibraryFolder': {},
      'library.move': { target: '/new' },
      'library.resetLocation': {},
      'pp.difficulty': { beatmap, mods: [] },
      'pp.play': { beatmap, mods: [], snapshots: [] },
      'profiles.list': {},
      'profiles.get': { id: 'a1' },
      'profiles.save': { id: null, profile: sampleProfile() },
      'profiles.rename': { id: 'a1', name: 'New' },
      'profiles.duplicate': { id: 'a1' },
      'profiles.delete': { id: 'a1' },
      'profiles.exportFile': { id: 'a1', parts: ['theme'], author: '' },
      'profiles.previewImport': { token: 'a'.repeat(32) },
      'profiles.import': {
        token: 'a'.repeat(32),
        sha256: 'b'.repeat(64),
        parts: ['theme'],
        name: null,
      },
      'assets.list': {},
      'dialog.pickAsset': { types: ['png'] },
      'assets.removeUnused': { keep: [] },
    };
    for (const channel of REFUSED_WHILE_MOVING) {
      const request = requests[channel];
      const result = await dispatch(channel, request);
      expect(result.ok ? 'ok' : result.error.code, channel).toBe('LIBRARY_MOVING');
    }
    expect(library.importPaths).not.toHaveBeenCalled();
    // The others answer as usual.
    for (const channel of ['app.info', 'sources.status', 'library.location'] as const) {
      expect((await dispatch(channel, {})).ok, channel).toBe(true);
    }
    expect((await dispatch('library.checkMove', { target: '/new' })).ok).toBe(true);
  });
});

describe('pp channels', () => {
  const beatmap = { setId: 'imported:a', md5: 'a'.repeat(32) };

  it('ask the performance service with the set id and MD5, never a path', async () => {
    const { handlers, performance } = setup();
    const dispatch = createDispatcher(handlers, vi.fn());
    const request = { beatmap, mods: [{ acronym: 'DT' }] };
    expect(await dispatch('pp.difficulty', request)).toMatchObject({
      ok: true,
      value: { starRating: 5, ssPp: 200 },
    });
    expect(performance.difficulty).toHaveBeenCalledWith(request);
  });

  it("pass the service's errors on", async () => {
    const { handlers, performance } = setup();
    const unexpected = vi.fn();
    const dispatch = createDispatcher(handlers, unexpected);
    const request = { beatmap, mods: [], snapshots: [] };
    expect(await dispatch('pp.play', request)).toEqual({
      ok: false,
      error: { code: 'HELPER_UNAVAILABLE', message: 'No helper.' },
    });
    expect(performance.play).toHaveBeenCalledWith(request);
    expect(unexpected).not.toHaveBeenCalled();
  });
});
