import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NO_FFMPEG_MEDIA } from '@ord/core';
import { describe, expect, it, vi } from 'vitest';
import type {
  DeleteResult,
  FfmpegInfo,
  ImportResult,
  LeftBehind,
  IpcEventName,
  IpcEvents,
  LibraryItemKey,
  LibraryKind,
  LibraryLocation,
  LibraryProblem,
  LocalSourceStatus,
} from '@ord/core';
import { OrdError } from '@ord/server';
import type {
  ExportQueue,
  FfmpegService,
  LibraryService,
  OsuApiService,
  AssetLibrary,
  LayoutPresetService,
  ProjectService,
  SettingsStore,
  UpdateService,
  StorageService,
} from '@ord/server';
import { sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import { createDispatcher } from '../src/ipc/dispatcher.ts';
import {
  IMPORT_DIALOG_OPTIONS,
  REFUSED_WHILE_MOVING,
  changedKinds,
  createHandlers,
  executableDialogOptions,
} from '../src/handlers/handlers.ts';
import type { HandlerContext } from '../src/handlers/handlers.ts';
import { LIBRARY_WRITES } from '../src/handlers/library-writes.ts';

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
  media: NO_FFMPEG_MEDIA,
};

function setup(results: ImportResult[] = []) {
  const events: Array<[IpcEventName, unknown]> = [];
  const library = {
    importPaths: vi.fn(async () => results),
    // The first of the files asked about has no video.
    listImportVideos: vi.fn(async (): Promise<({ name: string; bytes: number } | null)[]> => [
      null,
      { name: 'A - B', bytes: 40 },
    ]),
    listBeatmapSets: vi.fn(async () => []),
    listReplays: vi.fn(async () => []),
    sources: vi.fn(async () => []),
    configureSource: vi.fn(async () => ({ source: 'lazer' })),
    rescan: vi.fn(async () => []),
    rereadImported: vi.fn(async () => ['songs']),
    checkSources: vi.fn(async () => []),
    findSkins: vi.fn(async () => {}),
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
    problem: null,
  };
  const libraryLocation = {
    path: '/data',
    moving: false as boolean,
    location: vi.fn(async () => location),
    checkMove: vi.fn(async (target: string) => ({
      target,
      problem: null,
      place: null,
      files: 3,
      bytes: 30,
      freeBytes: 100,
    })),
    move: vi.fn(async (target: string) => ({ ...location, path: target, isDefault: false })),
    resetLocation: vi.fn(async () => location),
    problem: vi.fn(async (): Promise<LibraryProblem | null> => null),
    openChosen: vi.fn(async () => ({ ...location, path: '/drive', isDefault: false })),
    leftBehind: vi.fn(async (_told: boolean): Promise<LeftBehind[]> => []),
    refuseWrites: vi.fn(async (_places: readonly string[]) => {}),
    checkUse: vi.fn(async (target: string) => ({
      target,
      problem: null,
      holds: { songs: 1, skins: 0, replays: 2, projects: 3, layoutPresets: 0 },
    })),
    use: vi.fn(async (target: string) => ({ ...location, path: target, isDefault: false })),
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
  const logged: Array<[string, string, unknown]> = [];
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
    log: {
      folder: '/logs',
      write: (level, message, detail) => logged.push([level, message, detail]),
    },
    showInFolder: vi.fn(),
    playVideo: vi.fn(),
    appInfo: { version: '1.2.3', platform: 'linux', dataDir: '/data', cacheDir: '/cache' },
    showOpenDialog: vi.fn(async () => ['/picked.osz']),
    pickFolder: vi.fn(async () => '/picked'),
    refuseOsuFolder: async () => {},
    outputFolders: { add: async () => {}, has: async () => false },
    isFullScreen: vi.fn(() => true),
    setFullScreen: vi.fn(),
    answerClose: vi.fn(),
    runningWork: () => ({ exports: { items: [], paused: false }, imports: 0 }),
    setBackground: vi.fn(async () => {}),
    ffmpeg: {
      status: vi.fn(async () => FFMPEG_INFO),
      refresh: vi.fn(async () => FFMPEG_INFO),
      configure: vi.fn(async () => ({ ...FFMPEG_INFO, userChosen: true })),
      testEncoders: vi.fn(async () => FFMPEG_INFO),
      executable: vi.fn(async () => '/usr/bin/ffmpeg'),
    } satisfies FfmpegService,
    emit: <E extends IpcEventName>(event: E, payload: IpcEvents[E]) => {
      events.push([event, payload]);
    },
    osuApi: {} as OsuApiService,
    pictures: { download: vi.fn(async () => []) },
    websitePictures: { keep: async () => [] },
    knownPlayers: {
      list: async () => [],
      copy: async () => {
        throw new Error();
      },
    },
    layoutPresets: {} as LayoutPresetService,
    stylePacks: {} as never,
    drafts: {} as never,
    styleFolders: {} as never,
    folderStarter: async () => () => ({ error: 'none' }),
    lookStarter: async () => () => ({
      files: new Map(),
      pictures: new Map(),
      unheld: [],
      copied: new Map(),
    }),
    builtinStyles: '',
    projects: {} as ProjectService,
    assets: {} as AssetLibrary,
    peaks: {} as never,
    imports: {} as never,
    mediaFiles: {} as never,
    assetUsage: async () => [],
    settings: {} as SettingsStore,
    updates: {} as UpdateService,
    showSaveDialog: vi.fn(async () => null),
  };
  return {
    handlers: createHandlers(context),
    warnings,
    logged,
    context,
    library,
    libraryLocation,
    performance,
    events,
  };
}

/** A token the handlers never gave. */
const UNKNOWN_TOKEN = 'f'.repeat(32);

/** Tokens for dropped `paths`, each of which must be taken. */
async function dropTokens(
  handlers: ReturnType<typeof setup>['handlers'],
  paths: string[],
): Promise<string[]> {
  return (await handlers['library.dropFiles']({ paths })).map((entry) => {
    if (!entry.ok) throw new Error(`${entry.name} was refused`);
    return entry.token;
  });
}

describe('library.dropFiles', () => {
  it('answers a token per local path and refuses the others on their own', async () => {
    const { handlers, library } = setup([ok('skin', 's')]);
    const local = process.platform === 'win32' ? 'C:\\in\\a.osk' : '/in/a.osk';
    const answered = await handlers['library.dropFiles']({
      paths: ['\\\\host\\share\\b.osz', local, 'relative/c.osr', '//host/share/d.osz', '/e\0.osz'],
    });
    expect(answered.map((entry) => (entry.ok ? 'token' : entry.name))).toEqual([
      'b.osz',
      'token',
      'c.osr',
      'd.osz',
      'e\0.osz',
    ]);
    for (const entry of answered) {
      if (!entry.ok) expect(entry.error.code).toBe('BAD_REQUEST');
    }
    expect(answered[0]).toMatchObject({
      error: { message: expect.stringMatching(/network share/) },
    });
    expect(answered[2]).toMatchObject({ error: { message: expect.stringMatching(/not a file/) } });
    const second = answered[1]!;
    const token = second.ok ? second.token : '';
    await handlers['library.import']({ tokens: [token] });
    expect(library.importPaths).toHaveBeenCalledWith([local], { videos: false });
  });
});

describe('library.import', () => {
  it('announces library.changed with the kinds that changed, after importing', async () => {
    const results = [ok('skin', 's'), failed, ok('beatmapset', 'b')];
    const { handlers, library, events } = setup(results);
    const tokens = await dropTokens(handlers, ['/a', '/b', '/c']);
    expect(await handlers['library.import']({ tokens })).toEqual(results);
    expect(library.importPaths).toHaveBeenCalledWith(['/a', '/b', '/c'], { videos: false });
    expect(events).toEqual([['library.changed', { kinds: ['songs', 'skins'] }]]);
  });

  it('announces nothing when nothing was imported', async () => {
    const { handlers, events } = setup([failed]);
    const tokens = await dropTokens(handlers, ['/in/broken.osz']);
    await handlers['library.import']({ tokens });
    expect(events).toEqual([]);
  });

  it('imports the files picked in the dialog by the tokens it answered', async () => {
    const { handlers, library } = setup([ok('beatmapset', 'b')]);
    const tokens = await handlers['dialog.openImportFiles']({});
    expect(tokens).toHaveLength(1);
    expect(tokens[0]).toMatch(/^[0-9a-f]{32}$/);
    await handlers['library.import']({ tokens });
    expect(library.importPaths).toHaveBeenCalledWith(['/picked.osz'], { videos: false });
  });

  it('fails a token it never gave in its place, and imports the others', async () => {
    const results = [ok('skin', 's'), ok('replay', 'r')];
    const { handlers, library } = setup(results);
    const [a, b] = await dropTokens(handlers, ['/a', '/b']);
    const answered = await handlers['library.import']({ tokens: [a!, UNKNOWN_TOKEN, b!] });
    expect(library.importPaths).toHaveBeenCalledWith(['/a', '/b'], { videos: false });
    expect(answered[0]).toEqual(results[0]);
    expect(answered[1]).toMatchObject({ path: '', ok: false, error: { code: 'NOT_FOUND' } });
    expect(answered[2]).toEqual(results[1]);
  });

  it('never takes a token of another kind of path', async () => {
    const { handlers, library } = setup();
    const folder = await handlers['dialog.pickFolder']({ title: 'Pick' });
    const [result] = await handlers['library.import']({ tokens: [folder!.token] });
    expect(result).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(library.importPaths).toHaveBeenCalledWith([], { videos: false });
  });

  it('keeps the videos when asked to', async () => {
    const { handlers, library } = setup([ok('beatmapset', 'b')]);
    const tokens = await dropTokens(handlers, ['/a.osz']);
    await handlers['library.import']({ tokens, videos: true });
    expect(library.importPaths).toHaveBeenCalledWith(['/a.osz'], { videos: true });
  });
});

describe('library.listImportVideos', () => {
  it('answers with the token of each set that has a video, and skips the others', async () => {
    const { handlers, library } = setup();
    const [first, second] = await dropTokens(handlers, ['/a.osz', '/b.osz']);
    expect(
      await handlers['library.listImportVideos']({ tokens: [first!, UNKNOWN_TOKEN, second!] }),
    ).toEqual([{ token: second, name: 'A - B', bytes: 40 }]);
    expect(library.listImportVideos).toHaveBeenCalledWith(['/a.osz', '/b.osz']);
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
      cacheDir: '/cache',
    });
    expect(await handlers['dialog.openImportFiles']({})).toHaveLength(1);
    expect(context.showOpenDialog).toHaveBeenCalledWith(
      IMPORT_DIALOG_OPTIONS,
      'import-library-files',
    );
    vi.mocked(context.showOpenDialog).mockResolvedValueOnce([]);
    expect(await handlers['dialog.openImportFiles']({})).toEqual([]);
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

  it('hand the page’s background colour on to be kept', async () => {
    const { handlers, context } = setup([]);
    expect(await handlers['window.setBackground']({ color: '#0d1016' })).toBeNull();
    expect(context.setBackground).toHaveBeenCalledWith('#0d1016', undefined, undefined);
    expect(
      await handlers['window.setBackground']({ color: '#efeff1', text: '#5a5a63' }),
    ).toBeNull();
    expect(context.setBackground).toHaveBeenLastCalledWith('#efeff1', '#5a5a63', undefined);
    const system = { dark: { color: '#0c0c0e' }, light: { color: '#efeff1', text: '#5a5a63' } };
    expect(
      await handlers['window.setBackground']({ color: '#efeff1', text: '#5a5a63', system }),
    ).toBeNull();
    expect(context.setBackground).toHaveBeenLastCalledWith('#efeff1', '#5a5a63', system);
  });
});

describe('local source channels', () => {
  it('pass the requests on to the library and the folder picker', async () => {
    const { handlers, library, context, events } = setup();
    await handlers['sources.status']({});
    const picked = await handlers['dialog.pickFolder']({ title: 'Pick' });
    expect(picked).toEqual({ token: expect.stringMatching(/^[0-9a-f]{32}$/), path: '/picked' });
    await handlers['sources.configure']({ source: 'lazer', mode: 'manual', folder: picked!.token });
    await handlers['sources.configure']({ source: 'stable', mode: 'auto' });
    await handlers['sources.rescan']({});
    await handlers['sources.rescan']({ sources: ['stable'] });
    await handlers['sources.check']({});
    expect(await handlers['sources.findSkins']({ ids: ['stable:a'] })).toBeNull();
    expect(library.sources).toHaveBeenCalledTimes(1);
    expect(library.configureSource).toHaveBeenNthCalledWith(1, {
      source: 'lazer',
      mode: 'manual',
      path: '/picked',
    });
    expect(library.configureSource).toHaveBeenNthCalledWith(2, { source: 'stable', mode: 'auto' });
    expect(library.rescan).toHaveBeenNthCalledWith(1, undefined);
    expect(library.rescan).toHaveBeenNthCalledWith(2, ['stable']);
    // Rescanning everything reads the library's own folder again too, and tells what changed.
    expect(library.rereadImported).toHaveBeenCalledTimes(1);
    expect(library.checkSources).toHaveBeenCalledTimes(1);
    expect(library.findSkins).toHaveBeenCalledWith(['stable:a']);
    expect(context.pickFolder).toHaveBeenCalledWith('Pick');
    // The reread is not waited for; it tells what changed when it is done.
    await vi.waitFor(() => expect(events).toEqual([['library.changed', { kinds: ['songs'] }]]));
  });

  it('keep the folder read now when only the Songs folder is picked', async () => {
    const { handlers, library, context } = setup();
    vi.mocked(library.sources).mockResolvedValue([
      {
        source: 'stable',
        mode: 'auto',
        path: '/osu',
        state: 'ready',
        scannedAt: null,
        counts: { beatmapSets: 0, skins: 0, replays: 0 },
      },
    ]);
    vi.mocked(context.pickFolder).mockResolvedValueOnce('/songs');
    const songs = await handlers['dialog.pickFolder']({ title: 'Songs' });
    await handlers['sources.configure']({
      source: 'stable',
      mode: 'manual',
      songsFolder: songs!.token,
    });
    await handlers['sources.configure']({ source: 'stable', mode: 'manual', songsFolder: null });
    expect(library.configureSource).toHaveBeenNthCalledWith(1, {
      source: 'stable',
      mode: 'manual',
      path: '/osu',
      songsPath: '/songs',
    });
    expect(library.configureSource).toHaveBeenNthCalledWith(2, {
      source: 'stable',
      mode: 'manual',
      path: '/osu',
      songsPath: null,
    });
  });

  it('refuse a folder token they never gave, and a manual mode without any folder', async () => {
    const { handlers, library } = setup();
    const dispatch = createDispatcher(handlers, () => {});
    const unknown = await dispatch('sources.configure', {
      source: 'lazer',
      mode: 'manual',
      folder: UNKNOWN_TOKEN,
    });
    expect(unknown.ok ? 'ok' : unknown.error.code).toBe('NOT_FOUND');
    const none = await dispatch('sources.configure', { source: 'lazer', mode: 'manual' });
    expect(none.ok ? 'ok' : none.error.code).toBe('BAD_REQUEST');
    expect(library.configureSource).not.toHaveBeenCalled();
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
  it('pass the requests on to the ffmpeg service, the program by its token', async () => {
    const { handlers, context } = setup();
    expect(await handlers['ffmpeg.status']({})).toEqual(FFMPEG_INFO);
    vi.mocked(context.showOpenDialog).mockResolvedValueOnce(['/opt/ffmpeg']);
    const token = await handlers['dialog.pickExecutable']({ title: 'Choose ffmpeg' });
    expect((await handlers['ffmpeg.configure']({ token })).userChosen).toBe(true);
    await handlers['ffmpeg.configure']({ token: null });
    expect(await handlers['ffmpeg.testEncoders']({})).toEqual(FFMPEG_INFO);
    expect(await handlers['ffmpeg.refresh']({})).toEqual(FFMPEG_INFO);
    expect(context.ffmpeg.refresh).toHaveBeenCalledTimes(1);
    expect(context.ffmpeg.configure).toHaveBeenNthCalledWith(1, '/opt/ffmpeg');
    expect(context.ffmpeg.configure).toHaveBeenNthCalledWith(2, null);
    expect(context.ffmpeg.testEncoders).toHaveBeenCalledTimes(1);
  });

  it('pick one executable file, or null when cancelled', async () => {
    const { handlers, context } = setup();
    expect(await handlers['dialog.pickExecutable']({ title: 'Choose ffmpeg' })).toMatch(
      /^[0-9a-f]{32}$/,
    );
    expect(context.showOpenDialog).toHaveBeenCalledWith(
      executableDialogOptions('Choose ffmpeg'),
      'choose-ffmpeg',
    );
    vi.mocked(context.showOpenDialog).mockResolvedValueOnce([]);
    expect(await handlers['dialog.pickExecutable']({ title: 'Choose ffmpeg' })).toBeNull();
  });

  it('refuse a program token they never gave, or one of a file picked to import', async () => {
    const { handlers, context } = setup();
    const dispatch = createDispatcher(handlers, () => {});
    const [file] = await handlers['dialog.openImportFiles']({});
    for (const token of [UNKNOWN_TOKEN, file!]) {
      const result = await dispatch('ffmpeg.configure', { token });
      expect(result.ok ? 'ok' : result.error.code).toBe('NOT_FOUND');
    }
    expect(context.ffmpeg.configure).not.toHaveBeenCalled();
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
    expect(executableDialogOptions('Pick', 'linux').filters).toEqual([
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

  it('opens the log folder by name, and writes an entry a page sent to the log', async () => {
    const { handlers, context, logged } = setup();
    const root = await mkdtemp(path.join(tmpdir(), 'ord-logs-'));
    try {
      const folder = { ...context.log, folder: root };
      context.log = folder;
      expect(await handlers['shell.openFolder']({ folder: 'logs' })).toBeNull();
      expect(context.openFolder).toHaveBeenLastCalledWith(root);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
    await handlers['app.log']({ level: 'error', message: 'It broke', detail: 'at x (y.ts:1)' });
    await handlers['app.log']({ level: 'warn', message: 'Hmm', detail: null });
    expect(logged).toEqual([
      ['error', '[page] It broke', 'at x (y.ts:1)'],
      ['warn', '[page] Hmm', undefined],
    ]);
  });

  it('writes an audio capture only in a test build', async () => {
    const { handlers, context } = setup();
    const files = [{ name: 'a.txt', data: new ArrayBuffer(1) }];
    await expect(handlers['app.saveCapture']({ files })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    const root = await mkdtemp(path.join(tmpdir(), 'ord-logs-'));
    try {
      context.log = { ...context.log, folder: root };
      context.captureEnabled = true;
      const { folder } = await handlers['app.saveCapture']({ files });
      expect(path.dirname(folder)).toBe(path.join(root, 'audio-captures'));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('lets 20 page entries a second into the log and tells once how many it dropped', async () => {
    vi.useFakeTimers();
    try {
      const { handlers, logged } = setup();
      for (let index = 0; index < 100; index++) {
        await handlers['app.log']({ level: 'error', message: `loop ${index}`, detail: null });
      }
      expect(logged).toHaveLength(20);
      vi.advanceTimersByTime(1000);
      expect(logged).toHaveLength(21);
      expect(logged[20]![0]).toBe('warn');
      expect(logged[20]![1]).toContain('80 more entries were dropped');
    } finally {
      vi.useRealTimers();
    }
  });

  it('answers the location channels from the library location, and app.info follows it', async () => {
    const { handlers, libraryLocation, context } = setup();
    expect((await handlers['library.location']({})).path).toBe('/data');
    vi.mocked(context.pickFolder).mockResolvedValueOnce('/new');
    const picked = await handlers['dialog.pickFolder']({ title: 'Move' });
    const check = await handlers['library.checkMove']({ folder: picked!.token });
    expect(check.target).toBe('/new');
    expect(libraryLocation.checkMove).toHaveBeenCalledWith('/new');
    expect((await handlers['library.move']({ token: check.token })).path).toBe('/new');
    expect(libraryLocation.move).toHaveBeenCalledWith('/new');
    await handlers['library.resetLocation']({});
    expect(libraryLocation.resetLocation).toHaveBeenCalled();
    libraryLocation.path = '/new';
    expect((await handlers['app.info']({})).dataDir).toBe('/new');
  });

  it('tells the page of a library folder that was not found, and opens it when asked', async () => {
    const { handlers, libraryLocation } = setup();
    const problem = { kind: 'missing', folder: '/drive' } as const;
    libraryLocation.problem.mockResolvedValue(problem);
    expect(await handlers['library.problem']({})).toEqual(problem);
    expect((await handlers['library.openChosen']({})).path).toBe('/drive');
    expect(libraryLocation.openChosen).toHaveBeenCalledOnce();
  });

  it('opens only a folder that a move left something in', async () => {
    const { handlers, libraryLocation, context } = setup();
    const folder = await mkdtemp(path.join(tmpdir(), 'ord-left-'));
    try {
      libraryLocation.leftBehind.mockResolvedValueOnce([
        { what: 'old', folder, names: ['osu!'], count: 1 },
      ]);
      const [left] = await handlers['library.leftBehind']({});
      expect(left).toMatchObject({ folder, names: ['osu!'], count: 1 });
      await handlers['library.openLeft']({ token: left!.token });
      expect(context.openFolder).toHaveBeenCalledWith(folder);
      await expect(handlers['library.openLeft']({ token: folder })).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await handlers['library.leftBehind']({ told: true });
      expect(libraryLocation.leftBehind).toHaveBeenLastCalledWith(true);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it('answers app.info while the problem of the library is still being looked for', async () => {
    const { handlers, libraryLocation } = setup();
    libraryLocation.problem.mockReturnValue(new Promise(() => {}));
    expect((await handlers['app.info']({})).dataDir).toBe('/data');
  });

  it('refuses each channel that writes into a folder of the library that is osu!’s own', async () => {
    const { handlers, libraryLocation } = setup();
    libraryLocation.refuseWrites.mockImplementation(() => {
      throw new OrdError('WRITE_FAILED', 'Not among the files of osu!.');
    });
    for (const [channel, places] of Object.entries(LIBRARY_WRITES)) {
      if (typeof places === 'string') continue;
      const handler = handlers[channel as keyof typeof LIBRARY_WRITES] as unknown as (
        request: unknown,
      ) => Promise<unknown>;
      await expect(handler({}), channel).rejects.toMatchObject({ code: 'WRITE_FAILED' });
      expect(libraryLocation.refuseWrites, channel).toHaveBeenLastCalledWith(places);
    }
    expect((await handlers['library.location']({})).path).toBe('/data');
  });

  it('imports no project while the folder of the website pictures takes no writes', async () => {
    const { handlers, libraryLocation } = setup();
    libraryLocation.refuseWrites.mockImplementation(async (places) => {
      if (places.includes('websitePictures')) {
        throw new OrdError('WRITE_FAILED', 'Not among the files of osu!.');
      }
    });
    await expect(
      handlers['projects.import']({ token: 'a'.repeat(32), sha256: 'b'.repeat(64) }),
    ).rejects.toMatchObject({ code: 'WRITE_FAILED' });
  });

  it('moves only to a target library.checkMove answered, never to a picked folder as is', async () => {
    const { handlers, libraryLocation, library } = setup();
    const dispatch = createDispatcher(handlers, () => {});
    const picked = await handlers['dialog.pickFolder']({ title: 'Move' });
    const skipped = await dispatch('library.move', { token: picked!.token });
    expect(skipped.ok ? 'ok' : skipped.error.code).toBe('NOT_FOUND');
    expect(libraryLocation.move).not.toHaveBeenCalled();
    // Nor is a checked target a folder for the installations.
    const check = await handlers['library.checkMove']({ folder: picked!.token });
    const configured = await dispatch('sources.configure', {
      source: 'lazer',
      mode: 'manual',
      folder: check.token,
    });
    expect(configured.ok ? 'ok' : configured.error.code).toBe('NOT_FOUND');
    expect(library.configureSource).not.toHaveBeenCalled();
  });

  it('uses only a folder library.checkUse answered, never one that was only picked', async () => {
    const { handlers, libraryLocation } = setup();
    const dispatch = createDispatcher(handlers, () => {});
    const picked = await handlers['dialog.pickFolder']({ title: 'Use' });
    const skipped = await dispatch('library.use', { token: picked!.token });
    expect(skipped.ok ? 'ok' : skipped.error.code).toBe('NOT_FOUND');
    expect(libraryLocation.use).not.toHaveBeenCalled();
    const check = await handlers['library.checkUse']({ folder: picked!.token });
    expect(check).toMatchObject({ target: '/picked', problem: null });
    expect(libraryLocation.checkUse).toHaveBeenCalledWith('/picked');
    const used = await handlers['library.use']({ token: check.token });
    expect(used.path).toBe('/picked');
    expect(libraryLocation.use).toHaveBeenCalledWith('/picked');
    // A token for a move is not one for use, and the other way round.
    const move = await handlers['library.checkMove']({ folder: picked!.token });
    const mixed = await dispatch('library.use', { token: move.token });
    expect(mixed.ok ? 'ok' : mixed.error.code).toBe('NOT_FOUND');
  });

  it('names the style folder channels that make, change or list files as refused while it moves, and the ones that only follow as not', () => {
    for (const channel of [
      'styleFolders.create',
      'styleFolders.open',
      'styleFolders.previewLook',
      'styleFolders.createLook',
      'styleFolders.applied',
      'styleFolders.saveLayout',
      'styleFolders.saveToMine',
      'styleFolders.useVersion',
      'styleFolders.saveAs',
      'styleFolders.offer',
      'styleFolders.drafts',
    ] as const) {
      expect(REFUSED_WHILE_MOVING, channel).toContain(channel);
    }
    for (const channel of ['styleFolders.follow', 'styleFolders.show', 'styleFolders.stop']) {
      expect(REFUSED_WHILE_MOVING as readonly string[], channel).not.toContain(channel);
    }
  });

  it('refuses to copy a player’s pictures while the library moves, but lists the players', async () => {
    const { handlers, libraryLocation } = setup();
    const dispatch = createDispatcher(handlers, () => {});
    libraryLocation.moving = true;
    const copied = await dispatch('osuApi.copyPlayer', { userId: 1, pictures: ['avatar'] });
    expect(copied.ok ? 'ok' : copied.error.code).toBe('LIBRARY_MOVING');
    expect((await dispatch('osuApi.knownPlayers', {})).ok).toBe(true);
  });

  it('refuses the channels that list or change the library while it moves', async () => {
    const { handlers, libraryLocation, library } = setup();
    const dispatch = createDispatcher(handlers, () => {});
    libraryLocation.moving = true;
    const beatmap = { setId: 'imported:a', md5: 'a'.repeat(32) };
    const requests: Record<(typeof REFUSED_WHILE_MOVING)[number], unknown> = {
      'library.listBeatmapSets': {},
      'library.listSkins': {},
      'library.skinPresence': { ids: ['imported:a'] },
      'library.unlistedSkins': {},
      'library.beatmapSetManifest': { id: 'imported:a' },
      'library.skinManifest': { id: 'imported:a' },
      'library.listReplays': {},
      'library.import': { tokens: [UNKNOWN_TOKEN] },
      'library.listImportVideos': { tokens: [UNKNOWN_TOKEN] },
      'library.delete': { items: [{ kind: 'songs', id: 'imported:a' }] },
      'shell.showItem': { kind: 'songs', id: 'imported:a' },
      'shell.openLibraryFolder': {},
      'library.move': { token: UNKNOWN_TOKEN },
      'library.resetLocation': {},
      'library.checkUse': { folder: UNKNOWN_TOKEN },
      'library.use': { token: UNKNOWN_TOKEN },
      'library.openChosen': {},
      'pp.difficulty': { beatmap, mods: [] },
      'pp.play': { beatmap, mods: [], snapshots: [] },
      'layoutPresets.list': {},
      'layoutPresets.listNewer': {},
      'layoutPresets.get': { id: 'a1' },
      'layoutPresets.save': { id: null, layoutPreset: sampleLayoutPreset() },
      'layoutPresets.pendingUpgrades': {},
      'layoutPresets.writeUpgraded': { id: 'a1', layoutPreset: sampleLayoutPreset() },
      'layoutPresets.rename': { id: 'a1', name: 'New' },
      'layoutPresets.duplicate': { id: 'a1' },
      'layoutPresets.delete': { id: 'a1' },
      'layoutPresets.exportFile': { id: 'a1', parts: ['scenes'], author: '' },
      'layoutPresets.previewImport': { token: 'a'.repeat(32) },
      'layoutPresets.import': {
        token: 'a'.repeat(32),
        sha256: 'b'.repeat(64),
        parts: ['scenes'],
        name: null,
        stylePacks: {},
      },
      'styleFolders.create': { from: 'builtin:combo.arc' },
      'styleFolders.open': { type: 'combo' },
      'styleFolders.previewLook': { from: { kind: 'builtin', id: 'arc' } },
      'styleFolders.createLook': { from: { kind: 'builtin', id: 'arc' } },
      'styleFolders.applied': { link: 'a'.repeat(32), number: 1, given: [] },
      'styleFolders.saveLayout': {
        link: 'a'.repeat(32),
        preset: sampleLayoutPreset(),
        replace: false,
      },
      'styleFolders.saveToMine': { link: 'a'.repeat(32) },
      'styleFolders.useVersion': { link: 'a'.repeat(32), number: 1, replace: false },
      'styleFolders.saveAs': { link: 'a'.repeat(32) },
      'styleFolders.offer': { link: 'a'.repeat(32) },
      'styleFolders.drafts': { except: [] },
      'projects.list': {},
      'projects.get': { id: 'a'.repeat(12) },
      'projects.setAside': { id: 'a'.repeat(12) },
      'projects.save': {
        id: 'a'.repeat(12),
        meta: {
          name: 'T',
          plays: [{ kind: 'auto', md5: 'a'.repeat(32) }],
          title: 'T',
          subtitle: 'S',
          beatmapMd5: null,
          durationMs: 0,
          mediaCount: 0,
          createdAt: 0,
        },
        project: {},
        create: true,
      },
      'projects.rename': { id: 'a'.repeat(12), name: 'New' },
      'projects.duplicate': { id: 'a'.repeat(12), name: 'Copy', copyId: 'b'.repeat(12) },
      'projects.delete': { id: 'a'.repeat(12) },
      'projects.keepPictures': { urls: [] },
      'projects.exportPlan': { id: 'a'.repeat(12) },
      'projects.exportFile': {
        id: 'a'.repeat(12),
        pack: { assets: [], replays: [], beatmapSet: false, website: false },
      },
      'projects.exportInto': {
        id: 'a'.repeat(12),
        pack: { assets: [], replays: [], beatmapSet: false, website: false },
        folder: UNKNOWN_TOKEN,
      },
      'projects.previewImport': { token: 'a'.repeat(32) },
      'projects.import': { token: 'a'.repeat(32), sha256: 'b'.repeat(64) },
      'assets.list': {},
      'dialog.pickAsset': { types: ['png'] },
      'assets.addPicture': { png: new Uint8Array(1), name: 'a.png' },
      'assets.removeUnused': { keep: [], only: null },
      'assets.unused': { keep: [] },
      'assets.trash': { sha256: 'c'.repeat(64) },
      'osuApi.copyPlayer': { userId: 1, pictures: [] },
      'media.import': {
        items: [
          {
            token: UNKNOWN_TOKEN,
            store: 'copy',
            quality: 'balanced',
            size: 'full',
            sounds: { tracks: [0, 1], mix: false },
          },
        ],
      },
      'media.relink': { key: `link-${'a'.repeat(32)}`, token: UNKNOWN_TOKEN },
      'media.acceptChange': { key: `link-${'a'.repeat(32)}` },
      'media.removeLink': { key: `link-${'a'.repeat(32)}` },
      'media.copyLinked': { key: `link-${'a'.repeat(32)}` },
      'settings.writePortable': { settings: {} },
      'settings.exportFile': { settings: {} },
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
    const picked = await handlers['dialog.pickFolder']({ title: 'Move' });
    expect((await dispatch('library.checkMove', { folder: picked!.token })).ok).toBe(true);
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
