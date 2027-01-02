import { describe, expect, it } from 'vitest';
import { NO_FFMPEG_MEDIA } from '@ord/core';
import type { FfmpegInfo, IpcChannel, IpcEventName, IpcEvents } from '@ord/core';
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
import { createDispatcher, isValidRequest } from '../src/ipc/dispatcher.ts';
import { createHandlers } from '../src/handlers/handlers.ts';
import type { HandlerContext, PerformanceRequests } from '../src/handlers/handlers.ts';
import { sampleExportJob, sampleReplayJob } from '../../../test-support/export-job.ts';
import { sampleOnline } from '../../../test-support/scene-data.ts';

const KEPT_PLAYER = {
  user: sampleOnline().player,
  fetchedAt: 1,
  pictures: [],
};

const absolute = process.platform === 'win32' ? 'C:\\Videos' : '/home/me/Videos';
const bytes = new ArrayBuffer(16);
const progress = { phase: 'video', frame: 10, frames: 100, renderFps: 42.5, etaSeconds: 3 };
const format = { width: 1920, height: 1080, fps: 60, pixelFormat: 'rgba' };

/** A valid request of every export, FFmpeg, storage, render-window and osu! API channel. */
const VALID: Record<string, unknown[]> = {
  'export.enqueue': [
    { job: sampleExportJob() },
    { job: sampleReplayJob() },
    {
      job: {
        ...sampleExportJob(),
        output: { folder: absolute, fileNameTemplate: '{title}', range: null },
      },
    },
  ],
  'dialog.pickOutputFolder': [{ title: 'Folder for videos' }],
  'export.checkOutputFolder': [{ folder: absolute }],
  'export.queue': [{}],
  'export.cancel': [{ id: 'job-1' }],
  'export.remove': [{ ids: ['a', 'b_2'] }],
  'export.move': [{ id: 'a', index: 0 }],
  'export.setPaused': [{ paused: true }],
  'export.showFile': [{ id: 'a' }],
  'export.playFile': [{ id: 'a' }],
  'ffmpeg.status': [{}],
  'ffmpeg.refresh': [{}],
  // A token of a picked program is covered with the dialog in handlers.test.ts.
  'ffmpeg.configure': [{ token: null }],
  'ffmpeg.testEncoders': [{}],
  'dialog.pickExecutable': [{ title: 'Choose ffmpeg' }],
  'storage.usage': [{}],
  'storage.clear': [{ kind: 'apiCache' }, { kind: 'exportTemp' }],
  'exportWorker.next': [{}],
  'exportWorker.progress': [
    { id: 'a', progress },
    { id: 'a', progress: { ...progress, renderFps: null, etaSeconds: null } },
    { id: 'a', progress: { ...progress, softwareRetry: true } },
  ],
  'exportWorker.writeFile': [
    { id: 'a', position: 0, data: bytes },
    { id: 'a', position: 1024, data: new Uint8Array(4) },
  ],
  'exportWorker.restartFile': [{ id: 'a' }],
  'exportWorker.writeAudio': [{ id: 'a', position: 0, data: bytes }],
  'exportWorker.startFfmpeg': [
    { id: 'a', format, threads: 0 },
    { id: 'a', format: { ...format, pixelFormat: 'yuv420p', fps: 240 }, threads: 4 },
    { id: 'a', format: { ...format, pixelFormat: 'nv12' }, threads: 64 },
  ],
  'exportWorker.writeFrames': [
    { id: 'a', data: bytes },
    { id: 'a', data: bytes, sentAt: 1_762_000_000_123.456 },
  ],
  'exportWorker.profile': [
    { id: 'a', render: { series: {}, counters: {} } },
    {
      id: 'a',
      render: {
        series: { draw: [1.5, 0, 2], frame: [3, 3, 3] },
        counters: { frames: 3, maxInFlight: 1 },
      },
    },
  ],
  'exportWorker.note': [
    { id: 'a', message: 'loaded: 100 frames' },
    { id: 'a', message: 'x'.repeat(500) },
  ],
  'exportWorker.finish': [
    { id: 'a', warnings: [], peakLimited: null },
    {
      id: 'a',
      warnings: ['The pp style builtin:pp.neon is not drawn: drawn as builtin:pp.classic.'],
      peakLimited: null,
    },
    { id: 'a', warnings: [], peakLimited: { reachedLufs: -21.9, targetLufs: -14 } },
  ],
  'exportWorker.fail': [{ id: 'a', message: 'The encoder stopped.' }],
  'osuApi.status': [{}],
  'osuApi.connect': [{ clientId: 12345, clientSecret: 'test-secret-not-real-0000000000000000000' }],
  'osuApi.test': [{}],
  'osuApi.disconnect': [{}],
  'osuApi.beatmap': [
    { md5: 'a'.repeat(32) },
    { md5: 'a'.repeat(32), allowExpired: true, withinMs: 0 },
  ],
  'osuApi.cachedBeatmap': [{ md5: 'a'.repeat(32) }],
  'osuApi.leaderboard': [
    { beatmapId: 1, mods: [], limit: 50 },
    { beatmapId: 1, mods: ['HD', 'DT'], limit: 100, allowExpired: true },
  ],
  'osuApi.cachedLeaderboard': [
    { beatmapId: 1, mods: [], limit: 50 },
    { beatmapId: 1, mods: ['HD', 'DT'], limit: 100 },
  ],
  'osuApi.user': [
    { userId: 2 },
    { username: 'night whisk_[1]-' },
    { userId: 2, allowExpired: true, withinMs: 120_000 },
    { username: 'someone', allowExpired: false },
  ],
  'osuApi.userBest': [
    { userId: 2, limit: 100 },
    { userId: 2, limit: 100, allowExpired: true },
    { userId: 2, limit: 100, refresh: true },
    { userId: 2, limit: 100, refresh: true, group: 'update-1' },
  ],
  'osuApi.dropReads': [{ group: 'update-1' }],
  'osuApi.pictures': [
    { urls: [] },
    { urls: ['https://a.ppy.sh/2?1700000000.png'] },
    { urls: [], withinMs: 30_000 },
  ],
  'osuApi.scoreLink': [{ link: 'https://osu.ppy.sh/scores/123' }],
  'osuApi.downloadReplay': [
    { score: { kind: 'score', id: 123 } },
    { score: { kind: 'legacy', id: 456 } },
  ],
  'osuApi.knownPlayers': [{}, { kept: KEPT_PLAYER }],
  'osuApi.copyPlayer': [
    { userId: 2, pictures: [], kept: KEPT_PLAYER },
    { userId: 2, pictures: [] },
    { userId: 2, pictures: ['avatar', 'cover', 'badges'] },
  ],
};

/** A series with a hole in it: `[1, <empty>, 3]`. */
const holey = ((): number[] => {
  const values = new Array<number>(3);
  values[0] = 1;
  values[2] = 3;
  return values;
})();

/** Requests every channel above must refuse. */
const INVALID: Record<string, unknown[]> = {
  'export.enqueue': [
    {},
    { job: {} },
    { job: { ...sampleExportJob(), version: 3 } },
    { job: { ...sampleExportJob(), version: 3 } },
    { job: { ...sampleExportJob(), version: 3 } },
    {
      job: {
        ...sampleExportJob(),
        output: { folder: 'Videos', fileNameTemplate: '{title}', range: null },
      },
    },
    {
      job: {
        ...sampleExportJob(),
        output: { folder: `${absolute}\0`, fileNameTemplate: '', range: null },
      },
    },
    { job: sampleExportJob(), extra: 1 },
  ],
  'dialog.pickOutputFolder': [{}, { title: 'x'.repeat(201) }],
  'export.checkOutputFolder': [{}, { folder: '' }, { folder: `${absolute}\0` }, { folder: 1 }],
  'export.queue': [{ a: 1 }],
  'ffmpeg.refresh': [{ a: 1 }],
  'export.cancel': [{}, { id: '' }, { id: '../x' }, { id: 'a'.repeat(65) }, { id: 1 }],
  'export.remove': [{ ids: [] }, { ids: ['a b'] }, { ids: 'a' }],
  'export.move': [{ id: 'a', index: -1 }, { id: 'a', index: 1.5 }, { id: 'a' }],
  'export.setPaused': [{ paused: 'yes' }, {}],
  'export.playFile': [{}, { id: '../x' }, { id: 'a', path: absolute }],
  // The program is named by the token of the file picked, never by path.
  'ffmpeg.configure': [
    {},
    { path: absolute },
    { path: null },
    { token: absolute },
    { token: 'ffmpeg' },
    { token: '' },
    { token: 'A'.repeat(32) },
  ],
  'dialog.pickExecutable': [{ title: 'x'.repeat(201) }, {}],
  'storage.clear': [{ kind: 'library' }, {}],
  'exportWorker.progress': [
    { id: 'a', progress: { ...progress, phase: 'done' } },
    { id: 'a', progress: { ...progress, frame: 101 } },
    { id: 'a', progress: { ...progress, renderFps: -1 } },
    { id: 'a', progress: { ...progress, extra: 1 } },
    { id: 'a', progress: { ...progress, softwareRetry: false } },
    { id: 'a', progress: { ...progress, softwareRetry: 'yes' } },
  ],
  'exportWorker.restartFile': [{}, { id: '' }, { id: '../a' }, { id: 'a', extra: 1 }],
  'exportWorker.writeFile': [
    { id: 'a', position: -1, data: bytes },
    { id: 'a', position: 0, data: new ArrayBuffer(0) },
    { id: 'a', position: 0, data: [1, 2, 3] },
    { id: 'a', position: 64 * 1024 ** 3, data: bytes },
    { id: 'a', position: 0.5, data: bytes },
  ],
  'exportWorker.startFfmpeg': [
    { id: 'a', format: { ...format, width: 1921 }, threads: 0 },
    { id: 'a', format: { ...format, fps: 59.94 }, threads: 0 },
    { id: 'a', format: { ...format, pixelFormat: 'bgra' }, threads: 0 },
    { id: 'a', format },
    { id: 'a', format, threads: -1 },
    { id: 'a', format, threads: 1.5 },
    { id: 'a', format, threads: 65 },
    { id: 'a', format, threads: '4' },
  ],
  'exportWorker.writeFrames': [
    { id: 'a', data: 'frames' },
    { id: 'a' },
    { id: 'a', data: bytes, sentAt: -1 },
    { id: 'a', data: bytes, sentAt: Number.NaN },
    { id: 'a', data: bytes, sentAt: '1' },
  ],
  'exportWorker.profile': [
    { id: 'a' },
    { id: 'a', render: null },
    { id: 'a', render: { series: {} } },
    { id: 'a', render: { series: { draw: [1, -1] }, counters: {} } },
    { id: 'a', render: { series: { draw: [Number.NaN] }, counters: {} } },
    { id: 'a', render: { series: { draw: 'x' }, counters: {} } },
    // A hole in a series.
    { id: 'a', render: { series: { draw: holey }, counters: {} } },
    { id: 'a', render: { series: { 'bad name': [1] }, counters: {} } },
    { id: 'a', render: { series: {}, counters: { frames: '3' } } },
    { id: 'a', render: { series: {}, counters: {}, extra: 1 } },
    {
      id: 'a',
      render: {
        series: Object.fromEntries(Array.from({ length: 33 }, (_, index) => [`s${index}`, [1]])),
        counters: {},
      },
    },
  ],
  'exportWorker.finish': [
    { id: 'a' },
    { id: 'a', warnings: [] },
    { id: 'a', warnings: [''], peakLimited: null },
    { id: 'a', warnings: ['x'.repeat(1001)], peakLimited: null },
    { id: 'a', warnings: Array.from({ length: 21 }, () => 'warning'), peakLimited: null },
    { id: 'a', warnings: [], peakLimited: { reachedLufs: 'loud', targetLufs: -14 } },
    { id: 'a', warnings: [], peakLimited: { reachedLufs: -20 } },
  ],
  'exportWorker.note': [
    { id: 'a', message: '' },
    { id: 'a', message: 'x'.repeat(501) },
    { id: '../a', message: 'loaded' },
    { id: 'a' },
    { id: 'a', message: 'loaded', extra: 1 },
  ],
  'exportWorker.fail': [
    { id: 'a', message: '' },
    { id: 'a', message: 'x'.repeat(1001) },
  ],
  'osuApi.connect': [
    { clientId: 0, clientSecret: 'secret' },
    { clientId: '12345', clientSecret: 'secret' },
    { clientId: 1, clientSecret: '' },
    { clientId: 1, clientSecret: 'has space' },
    { clientId: 1, clientSecret: 'x'.repeat(201) },
    { clientId: 1 },
  ],
  'osuApi.beatmap': [
    { md5: 'A'.repeat(32) },
    { md5: 'a' },
    { md5: 'a'.repeat(32), allowExpired: 'yes' },
    { md5: 'a'.repeat(32), withinMs: -1 },
    { md5: 'a'.repeat(32), withinMs: 1.5 },
    { md5: 'a'.repeat(32), withinMs: 120_001 },
    { md5: 'a'.repeat(32), cached: true },
    { allowExpired: true },
  ],
  'osuApi.cachedBeatmap': [{ md5: 'a' }, { md5: 'a'.repeat(32), allowExpired: true }],
  'osuApi.leaderboard': [
    { beatmapId: 1, mods: [], limit: 0 },
    { beatmapId: 1, mods: [], limit: 101 },
    { beatmapId: 1, mods: ['hd'], limit: 50 },
    { beatmapId: 1, mods: ['HD', 'HD'], limit: 50 },
    { beatmapId: -1, mods: [], limit: 50 },
    { beatmapId: 1, mods: [], limit: 50, allowExpired: 1 },
    { beatmapId: 1, mods: [], limit: 50, refresh: 1 },
  ],
  'osuApi.cachedLeaderboard': [
    { beatmapId: 1, mods: [], limit: 0 },
    { beatmapId: 1, mods: ['hd'], limit: 50 },
    { beatmapId: 1, mods: [], limit: 50, allowExpired: true },
    { beatmapId: 1, mods: [], limit: 50, withinMs: 1000 },
    { beatmapId: -1, mods: [], limit: 50 },
  ],
  'osuApi.knownPlayers': [
    { query: 'a' },
    { kept: null },
    { kept: { ...KEPT_PLAYER, user: { userId: 2 } } },
    { kept: { ...KEPT_PLAYER, pictures: [{ url: 'https://example.com/a', sha256: 'a' }] } },
  ],
  'osuApi.copyPlayer': [
    { userId: 2, pictures: [], kept: { ...KEPT_PLAYER, fetchedAt: -1 } },
    { userId: 0, pictures: [] },
    { userId: '2', pictures: [] },
    { userId: 2 },
    { userId: 2, pictures: ['banner'] },
    { userId: 2, pictures: ['avatar', 'avatar'] },
    { userId: 2, pictures: 'avatar' },
    { userId: 2, pictures: [], path: '/tmp/x' },
  ],
  'osuApi.user': [
    { userId: 0 },
    { userId: 'someone' },
    { username: '' },
    { username: 'a/b' },
    { username: 'x'.repeat(33) },
    { userId: 2, username: 'someone' },
  ],
  'osuApi.userBest': [
    { userId: 2, limit: 0 },
    { userId: 2, limit: 100, allowExpired: null },
  ],
  'osuApi.dropReads': [{}, { group: '' }, { group: 'x'.repeat(65) }, { group: 1 }],
  'osuApi.pictures': [
    {},
    { urls: 'https://a.ppy.sh/2' },
    { urls: [''] },
    { urls: [], withinMs: '5' },
    { urls: [], allowExpired: true },
    { urls: [2] },
    { urls: ['x'.repeat(2049)] },
    { urls: Array.from({ length: 121 }, () => 'https://a.ppy.sh/2') },
  ],
  'osuApi.scoreLink': [{ link: '' }, { link: 'x'.repeat(2049) }],
  'osuApi.downloadReplay': [
    { score: { kind: 'beatmap', id: 1 } },
    { score: { kind: 'score', id: 0 } },
  ],
};

const NO_FFMPEG: FfmpegInfo = {
  found: false,
  path: null,
  userChosen: false,
  version: null,
  encoders: [],
  aac: false,
  media: NO_FFMPEG_MEDIA,
};

/** What the channels that are written already answer to the requests above. */
const ANSWERS: Record<string, unknown> = {
  'ffmpeg.status': NO_FFMPEG,
  'ffmpeg.refresh': NO_FFMPEG,
  'ffmpeg.configure': NO_FFMPEG,
  'ffmpeg.testEncoders': NO_FFMPEG,
  'dialog.pickExecutable': null,
  'dialog.pickOutputFolder': null,
  'export.checkOutputFolder': true,
};

/**
 * A service whose every method fails with its own name (`exports.enqueue`), so that each valid
 * request is seen to reach the service behind its handler.
 */
function reaching<T>(service: string): T {
  return new Proxy({} as Record<string, unknown>, {
    get: (_target, method) => () => {
      throw new OrdError('INTERNAL', `${service}.${String(method)}`);
    },
  }) as T;
}

function setup() {
  const ffmpeg: FfmpegService = {
    status: async () => NO_FFMPEG,
    refresh: async () => NO_FFMPEG,
    configure: async () => NO_FFMPEG,
    testEncoders: async () => NO_FFMPEG,
    executable: async () => '/usr/bin/ffmpeg',
  };
  const context = {
    // Empty: a replay download looks for the score in the library before asking the API.
    library: { listReplays: async () => [] } as unknown as LibraryService,
    performance: {} as PerformanceRequests,
    exports: reaching<ExportQueue>('exports'),
    storage: reaching<StorageService>('storage'),
    libraryLocation: {
      path: '/data',
      moving: false,
      refuseWrites: async () => {},
    } as unknown as HandlerContext['libraryLocation'],
    trashItem: async () => {},
    openFolder: async () => {},
    cacheDir: '/cache',
    log: { folder: '/logs', write: () => {} },
    showInFolder: () => {},
    playVideo: async () => {},
    appInfo: { version: '1.2.3', platform: 'linux', dataDir: '/data', cacheDir: '/cache' },
    showOpenDialog: async () => [],
    refuseOsuFolder: async () => {},
    warn: () => {},
    pickFolder: async () => null,
    outputFolders: { add: async () => {}, has: async () => false },
    isFullScreen: () => false,
    setFullScreen: () => {},
    answerClose: () => {},
    runningWork: () => ({ exports: { items: [], paused: false }, imports: 0 }),
    setBackground: async () => {},
    ffmpeg,
    emit: <E extends IpcEventName>(_event: E, _payload: IpcEvents[E]) => {},
    osuApi: notConfiguredApi,
    pictures: { download: notConfiguredApi.status } as unknown as HandlerContext['pictures'],
    websitePictures: {} as never,
    knownPlayers: {
      list: notConfiguredApi.status,
      copy: notConfiguredApi.status,
    } as unknown as HandlerContext['knownPlayers'],
    layoutPresets: {} as LayoutPresetService,
    projects: {} as ProjectService,
    assets: {} as AssetLibrary,
    peaks: {} as never,
    imports: {} as never,
    mediaFiles: {} as never,
    assetUsage: async () => [],
    settings: {} as SettingsStore,
    updates: {} as UpdateService,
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
    showSaveDialog: async () => null,
  };
  return createDispatcher(createHandlers(context));
}

/** An osu! API that is not set up: every call reaches it and fails as it would. */
const notConfiguredApi = new Proxy({} as OsuApiService, {
  get: () => async () => {
    throw new OrdError('API_NOT_CONFIGURED', 'Not set up.');
  },
});

/** What a valid request of `channel` answers with the services above. */
function expectedAnswer(channel: string) {
  if (channel in ANSWERS) return { ok: true, value: ANSWERS[channel] };
  if (channel.startsWith('osuApi.'))
    return { ok: false, error: { code: 'API_NOT_CONFIGURED', message: 'Not set up.' } };
  // The export, render window and storage channels.
  const service = channel.startsWith('storage.') ? 'storage' : 'exports';
  return {
    ok: false,
    error: { code: 'INTERNAL', message: expect.stringMatching(new RegExp(`^${service}\\.`)) },
  };
}

describe('export, storage and osu! API channels', () => {
  it('accept their requests and pass them to their services', async () => {
    const dispatch = setup();
    for (const [channel, requests] of Object.entries(VALID)) {
      for (const request of requests) {
        expect(isValidRequest(channel as IpcChannel, request), channel).toBe(true);
        expect(await dispatch(channel, request), channel).toEqual(expectedAnswer(channel));
      }
    }
  });

  it('refuse malformed requests before any handler', async () => {
    const dispatch = setup();
    for (const [channel, requests] of Object.entries(INVALID)) {
      for (const request of [...requests, null, [], 'x']) {
        expect(
          isValidRequest(channel as IpcChannel, request),
          `${channel} ${JSON.stringify(request)}`,
        ).toBe(false);
        expect(await dispatch(channel, request)).toEqual({
          ok: false,
          error: { code: 'INVALID_CALL', message: `Invalid request for ${channel}.` },
        });
      }
    }
  });
});
