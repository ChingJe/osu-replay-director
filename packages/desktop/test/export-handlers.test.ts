import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExportQueueState, IpcEventName, IpcEvents } from '@ord/core';
import { ExportQueue, OrdError } from '@ord/server';
import type {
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
import { createDispatcher } from '../src/ipc/dispatcher.ts';
import { createHandlers } from '../src/handlers/handlers.ts';
import { createOutputFolders } from '../src/files/output-folders.ts';
import type { HandlerContext, PerformanceRequests } from '../src/handlers/handlers.ts';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { solidPng } from '../../../test-support/images.ts';

const VALUES = {
  player: 'Auto',
  artist: 'A',
  title: 'T',
  diff: 'D',
  mods: 'NM',
  acc: '100.00',
  pp: '',
  date: '2026-10-22',
  range: '',
};

let root: string;
let changes: ExportQueueState[];
let shown: string[];
let played: string[];
let notes: string[];

async function setup(
  extra: Partial<Pick<HandlerContext, 'allowsNextJob' | 'pickFolder' | 'refuseNewFolder'>> = {},
) {
  const exports = await ExportQueue.open({
    file: path.join(root, 'queue.json'),
    defaultFolder: path.join(root, 'videos'),
    tempFolder: path.join(root, 'temp'),
    describe: async () => ({ title: 'A – T [D]', fileNameValues: VALUES }),
    ffmpeg: async () => {
      throw new Error('not used');
    },
    onChange: (state) => changes.push(state),
    onProgress: () => {},
    wake: () => {},
    note: (message) => notes.push(message),
  });
  const storage: StorageService = {
    usage: vi.fn(async () => ({ songs: 1, skins: 2, replays: 3, apiCache: 4, exportTemp: 5 })),
    clear: vi.fn(async () => ({ songs: 1, skins: 2, replays: 3, apiCache: 0, exportTemp: 5 })),
  };
  const handlers = createHandlers({
    library: {} as LibraryService,
    performance: {} as PerformanceRequests,
    ffmpeg: {} as FfmpegService,
    osuApi: {} as OsuApiService,
    pictures: { download: async () => [] },
    websitePictures: { keep: async () => [] },
    knownPlayers: {
      list: async () => [],
      copy: async () => {
        throw new Error();
      },
    },
    exports,
    storage,
    libraryLocation: { path: root, moving: false } as HandlerContext['libraryLocation'],
    trashItem: async () => {},
    openFolder: async () => {},
    cacheDir: '/cache',
    log: { folder: '/logs', write: () => {} },
    showInFolder: (file) => shown.push(file),
    playVideo: async (file) => {
      played.push(file);
    },
    appInfo: { version: '1', platform: 'linux', dataDir: root, cacheDir: root },
    showOpenDialog: async () => [],
    refuseOsuFolder: async () => {},
    warn: () => {},
    pickFolder: async () => null,
    outputFolders: createOutputFolders(path.join(root, 'settings', 'output-folders.json')),
    isFullScreen: () => false,
    setFullScreen: () => {},
    answerClose: () => {},
    runningWork: () => ({ exports: { items: [], paused: false }, imports: 0 }),
    setBackground: async () => {},
    emit: <E extends IpcEventName>(_event: E, _payload: IpcEvents[E]) => {},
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
    showSaveDialog: async () => null,
    ...extra,
  });
  return { dispatch: createDispatcher(handlers), storage };
}

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-export-handlers-'));
  changes = [];
  shown = [];
  played = [];
  notes = [];
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('the thumbnail and the text beside a video', () => {
  const png = solidPng(1280, 720, [10, 20, 30, 255]);
  const request = (youtube: unknown) => ({ job: sampleExportJob(), youtube });

  it('are queued with the job and written with its video', async () => {
    const { dispatch } = await setup();
    const files = { png: png.slice().buffer, text: 'A title\n\nA description' };
    const queued = await dispatch('export.enqueue', request({ files, warning: 'Told.' }));
    expect(queued).toMatchObject({ ok: true, value: { youtubeFiles: 'both' } });
    const work = await dispatch('exportWorker.next', {});
    const { id } = (work as { value: { id: string } }).value;
    await dispatch('exportWorker.writeFile', { id, position: 0, data: new Uint8Array([1]).buffer });
    const done = await dispatch('exportWorker.finish', { id, warnings: [], peakLimited: null });
    expect(done).toMatchObject({ ok: true, value: { state: 'done', warnings: ['Told.'] } });
    const names = await readdir(path.join(root, 'videos'));
    expect(names.map((name) => path.extname(name)).sort()).toEqual(['.mp4', '.png', '.txt']);
    const picture = names.find((name) => name.endsWith('.png'))!;
    expect(Buffer.from(png).equals(await readFile(path.join(root, 'videos', picture)))).toBe(true);
  });

  it('may be the text alone', async () => {
    const { dispatch } = await setup();
    const files = { png: null, text: 'A title' };
    const queued = await dispatch('export.enqueue', request({ files, warning: 'Told.' }));
    expect(queued).toMatchObject({ ok: true, value: { youtubeFiles: 'text' } });
  });

  it.each([
    ['no object', 'INVALID_CALL', null],
    ['no files', 'INVALID_CALL', { files: null, warning: null }],
    ['no text', 'INVALID_CALL', { files: { png, text: '' }, warning: null }],
    ['no picture', 'INVALID_CALL', { files: { png: new Uint8Array(0), text: 'x' }, warning: null }],
    [
      'a picture that is no PNG',
      'BAD_REQUEST',
      { files: { png: new Uint8Array(9), text: 'x' }, warning: null },
    ],
    ['another field', 'INVALID_CALL', { files: { png, text: 'x' }, warning: null, path: '/tmp' }],
    ['an empty warning', 'INVALID_CALL', { files: { png, text: 'x' }, warning: '' }],
  ])('are refused with %s (%s)', async (_what, code, youtube) => {
    const { dispatch } = await setup();
    expect(await dispatch('export.enqueue', request(youtube))).toMatchObject({
      ok: false,
      error: { code },
    });
    expect(changes).toEqual([]);
  });
});

describe('the folder of videos', () => {
  /** A folder on a network share, as this system writes one. */
  const share = process.platform === 'win32' ? '\\\\host\\videos' : '//host/videos';
  const local = process.platform === 'win32' ? 'C:\\Videos' : '/home/me/Videos';
  const job = (folder: string | null) => ({
    job: { ...sampleExportJob(), output: { folder, fileNameTemplate: '{title}', range: null } },
  });

  it('takes the default, or a folder on this computer', async () => {
    const { dispatch } = await setup();
    expect((await dispatch('export.enqueue', job(null))).ok).toBe(true);
    expect((await dispatch('export.enqueue', job(local))).ok).toBe(true);
    expect(await dispatch('export.checkOutputFolder', { folder: local })).toEqual({
      ok: true,
      value: true,
    });
  });

  it('refuses one on a network share the user did not choose, asking to choose it again', async () => {
    const { dispatch } = await setup();
    const refused = await dispatch('export.enqueue', job(share));
    expect(refused).toMatchObject({
      ok: false,
      error: { code: 'BAD_REQUEST', message: expect.stringMatching(/choose it again/) },
    });
    expect(await dispatch('export.checkOutputFolder', { folder: share })).toEqual({
      ok: true,
      value: false,
    });
    expect(changes).toEqual([]);
  });

  it('takes one on a network share the user chose in the picker, after a restart too', async () => {
    const picked = vi.fn(async () => share);
    const { dispatch } = await setup({ pickFolder: picked });
    expect(await dispatch('dialog.pickOutputFolder', { title: 'Videos' })).toEqual({
      ok: true,
      value: share,
    });
    expect(picked).toHaveBeenCalledWith('Videos');
    expect((await dispatch('export.enqueue', job(share))).ok).toBe(true);
    // The choice is kept in the settings file.
    const again = await setup();
    expect(await again.dispatch('export.checkOutputFolder', { folder: share })).toEqual({
      ok: true,
      value: true,
    });
    // While the osu! folders have to be chosen again, only a folder that was chosen before is taken.
    const refuseNewFolder = async () => {
      throw new OrdError('WRITE_FAILED', 'Choose osu! again.');
    };
    const pick = async (folder: string) =>
      (await setup({ pickFolder: async () => folder, refuseNewFolder })).dispatch(
        'dialog.pickOutputFolder',
        { title: 'Videos' },
      );
    expect(await pick(share)).toEqual({ ok: true, value: share });
    expect(await pick(`${share}2`)).toMatchObject({ ok: false, error: { code: 'WRITE_FAILED' } });
    // A cancelled picker remembers nothing.
    const cancelled = await setup({ pickFolder: async () => null });
    expect(await cancelled.dispatch('dialog.pickOutputFolder', { title: 'Videos' })).toEqual({
      ok: true,
      value: null,
    });
  });

  it('takes a folder of this computer though a newer version keeps the list, but no share', async () => {
    const file = path.join(root, 'settings', 'output-folders.json');
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, '{"version":2}');
    const pick = async (folder: string) =>
      (await setup({ pickFolder: async () => folder })).dispatch('dialog.pickOutputFolder', {
        title: 'Videos',
      });
    const videos = path.join(root, 'videos');
    expect(await pick(videos)).toEqual({ ok: true, value: videos });
    expect(await pick(share)).toMatchObject({ ok: false, error: { code: 'NEWER_VERSION' } });
    expect(await readFile(file, 'utf8')).toBe('{"version":2}');
  });
});

describe('export handlers', () => {
  it('queue a job and let the worker write it, from either form of bytes', async () => {
    const { dispatch } = await setup();
    const queued = await dispatch('export.enqueue', { job: sampleExportJob() });
    expect(queued).toMatchObject({ ok: true, value: { state: 'queued', title: 'A – T [D]' } });
    const id = (queued as { value: { id: string } }).value.id;

    const work = await dispatch('exportWorker.next', {});
    expect(work).toMatchObject({ ok: true, value: { id, fileName: expect.any(String) } });
    const progress = { phase: 'video', frame: 1, frames: 2, renderFps: 30, etaSeconds: 1 };
    expect(await dispatch('exportWorker.progress', { id, progress })).toEqual({
      ok: true,
      value: { cancelled: false },
    });
    const head = new Uint8Array([1, 2, 3]).buffer;
    expect(await dispatch('exportWorker.writeFile', { id, position: 0, data: head })).toEqual({
      ok: true,
      value: null,
    });
    await dispatch('exportWorker.writeFile', { id, position: 3, data: new Uint8Array([4]) });
    const finished = await dispatch('exportWorker.finish', { id, warnings: [], peakLimited: null });
    expect(finished).toMatchObject({ ok: true, value: { state: 'done', bytes: 4, warnings: [] } });

    expect(await dispatch('export.showFile', { id })).toEqual({ ok: true, value: null });
    expect(shown).toEqual([
      path.join(root, 'videos', (await readdir(path.join(root, 'videos')))[0]!),
    ]);
    expect(await dispatch('export.playFile', { id })).toEqual({ ok: true, value: null });
    expect(played).toEqual(shown);
    await rm(shown[0]!);
    expect(await dispatch('export.playFile', { id })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    expect(played).toHaveLength(1);
    expect(await dispatch('export.remove', { ids: [id] })).toEqual({
      ok: true,
      value: { items: [], paused: false },
    });
    expect(changes.length).toBeGreaterThan(3);
  });

  it('write the worker’s notes of a running job to the log, and ignore the others', async () => {
    const { dispatch } = await setup();
    const queued = await dispatch('export.enqueue', { job: sampleExportJob() });
    const id = (queued as { value: { id: string } }).value.id;
    // Not started yet: nothing to say about.
    expect(await dispatch('exportWorker.note', { id, message: 'too early' })).toEqual({
      ok: true,
      value: null,
    });
    await dispatch('exportWorker.next', {});
    expect(await dispatch('exportWorker.note', { id, message: 'loaded: 10 frames' })).toEqual({
      ok: true,
      value: null,
    });
    // An id the queue does not know is ignored too (the line is not a request to the queue).
    await dispatch('exportWorker.note', { id: 'nobody', message: 'stray' });
    const lines = notes.filter(
      (line) => line.includes('loaded') || line.includes('early') || line.includes('stray'),
    );
    expect(lines).toEqual([`Export ${id.slice(0, 8)}: loaded: 10 frames`]);
  });

  it('hand the worker no job while the context does not allow the next', async () => {
    let allowed = false;
    const { dispatch } = await setup({ allowsNextJob: () => allowed });
    await dispatch('export.enqueue', { job: sampleExportJob() });
    expect(await dispatch('exportWorker.next', {})).toEqual({ ok: true, value: null });
    allowed = true;
    expect(await dispatch('exportWorker.next', {})).toMatchObject({
      value: { fileName: expect.any(String) },
    });
  });

  it('queue a job of the current version as it is, and refuse one of another version', async () => {
    const { dispatch } = await setup();
    const queued = await dispatch('export.enqueue', { job: sampleExportJob() });
    expect(queued).toMatchObject({ ok: true, value: { job: sampleExportJob() } });
    const old = await dispatch('export.enqueue', { job: { ...sampleExportJob(), version: 3 } });
    expect(old).toMatchObject({ ok: false });
    // A job of format 1 (0.2.2 and before) is refused too, with what to do about it.
    const first = await dispatch('export.enqueue', { job: { ...sampleExportJob(), version: 1 } });
    expect(first).toMatchObject({ ok: false });
  });

  it('answer NOT_FOUND for an unknown job and a video that is gone', async () => {
    const { dispatch } = await setup();
    expect(await dispatch('export.cancel', { id: 'nope' })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    const queued = await dispatch('export.enqueue', { job: sampleExportJob() });
    const id = (queued as { value: { id: string } }).value.id;
    expect(await dispatch('export.showFile', { id })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND', message: 'The video is no longer there.' },
    });
    expect(await dispatch('export.playFile', { id })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    expect([...shown, ...played]).toEqual([]);
  });

  it('pause, move, cancel and fail through the queue', async () => {
    const { dispatch } = await setup();
    await dispatch('export.setPaused', { paused: true });
    const a = await dispatch('export.enqueue', { job: sampleExportJob() });
    const b = await dispatch('export.enqueue', { job: sampleExportJob() });
    const idA = (a as { value: { id: string } }).value.id;
    const idB = (b as { value: { id: string } }).value.id;
    expect(await dispatch('exportWorker.next', {})).toEqual({ ok: true, value: null });
    const moved = await dispatch('export.move', { id: idB, index: 0 });
    expect((moved as { value: ExportQueueState }).value.items.map((item) => item.id)).toEqual([
      idB,
      idA,
    ]);
    await dispatch('export.setPaused', { paused: false });
    expect(await dispatch('exportWorker.next', {})).toMatchObject({ value: { id: idB } });
    await dispatch('export.cancel', { id: idB });
    await dispatch('exportWorker.fail', { id: idB, message: 'Cancelled.' });
    const state = await dispatch('export.queue', {});
    expect((state as { value: ExportQueueState }).value.items.map((item) => item.state)).toEqual([
      'cancelled',
      'queued',
    ]);
  });

  it('measure and clear storage', async () => {
    const { dispatch, storage } = await setup();
    expect(await dispatch('storage.usage', {})).toMatchObject({ ok: true, value: { songs: 1 } });
    expect(await dispatch('storage.clear', { kind: 'apiCache' })).toMatchObject({
      ok: true,
      value: { apiCache: 0 },
    });
    expect(storage.clear).toHaveBeenCalledWith('apiCache');
  });
});
