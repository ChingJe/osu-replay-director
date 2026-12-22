/**
 * What is done with files let go on the studio: which go straight in and which through the import
 * panel, the places held while they import, the placing once every import has ended (at the place
 * and time of the drop, and never into a studio that was left), what Undo of its notice takes back,
 * and what is told of files that are not media.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { quietFor } from '../../../test-support/timing.ts';
import type { AssetInfo, MediaImportItem, MediaInspection } from '@ord/core';

const dropMediaFiles = vi.hoisted(() => vi.fn());
const placeFiles = vi.hoisted(() => vi.fn());
const putInProject = vi.hoisted(() => vi.fn());
const showNotPlacedNotice = vi.hoisted(() => vi.fn());
const showPlacedNotice = vi.hoisted(() => vi.fn());
const showLibraryCard = vi.hoisted(() => vi.fn());
const openImportPanel = vi.hoisted(() => vi.fn());
const startImports = vi.hoisted(() => vi.fn());
const copyIntoLibrary = vi.hoisted(() => vi.fn());

vi.mock('../src/ipc.ts', () => ({ dropMediaFiles, call: vi.fn() }));
vi.mock('../src/studio/library/place-file.ts', () => ({ placeFiles }));
vi.mock('../src/studio/library/place-notice.ts', () => ({ showPlacedNotice, showNotPlacedNotice }));
vi.mock('../src/project/media-list.ts', () => ({ putInProject, putInProjectLater: vi.fn() }));
vi.mock('../src/studio/media/media-links.ts', () => ({ copyIntoLibrary }));
vi.mock('../src/studio/drop/library-card.ts', () => ({ showLibraryCard }));
vi.mock('../src/studio/media/import/import-panel.ts', () => ({ openImportPanel }));
vi.mock('../src/studio/media/import/add-files.ts', () => ({ startImports }));
vi.mock('../src/assets/asset-catalogue.ts', () => ({ rememberAsset: vi.fn() }));
vi.mock('../src/studio/drop/drop-placeholders.ts', () => ({
  placeholderBlocks: (_s: unknown, _p: unknown, files: unknown[]) => files.map(() => []),
}));

const { handleDroppedFiles, placingOf } = await import('../src/studio/drop/dropped-files.ts');
const { PendingPlacements } = await import('../src/studio/drop/pending-placements.ts');

const PREFS = {
  linkMode: 'all',
  askOnDrop: false,
  sounds: 'each',
  quality: 'balanced',
  pictureSeconds: 5,
} as const;
const SOUNDS = { tracks: [0], mix: false };

function inspection(name: string, patch: Partial<MediaInspection> = {}): MediaInspection {
  return {
    token: name.padEnd(32, 'a').slice(0, 32),
    name,
    displayPath: `/in/${name}`,
    bytes: 10,
    kind: 'video',
    libraryKind: null,
    durationMs: 2000,
    shown: { width: 320, height: 180 },
    sounds: [],
    facts: [],
    outcome: 'ready',
    blockedBy: null,
    refusal: null,
    conversion: null,
    linkable: true,
    stillWriting: false,
    defaults: { store: 'copy', sounds: SOUNDS, quality: 'balanced' },
    freeBytes: 0,
    existing: null,
    ...patch,
  };
}

const item = (file: MediaInspection): MediaImportItem => ({
  token: file.token,
  store: 'copy',
  quality: 'balanced',
  size: 'full',
  sounds: SOUNDS,
});

const asset = (name: string): AssetInfo =>
  ({ sha256: name.padEnd(64, 'b').slice(0, 64), type: 'mp4', name }) as AssetInfo;

const STEP = { step: 'placing' };

/** A host whose screen can be left and whose playhead can move. */
function setup(prefs: Record<string, unknown> = {}) {
  const project = {};
  const state = {
    committed: project,
    undoStep: STEP as object | null,
    undo: vi.fn(),
    lineage: {},
    step: {},
    selected: {},
    dragging: false,
    closed: false,
  };
  const toasts: [string, string | undefined][] = [];
  const pending = PendingPlacements.of(state as never);
  const now = { playhead: 3000 };
  const host = {
    state,
    pending,
    prefs: () => ({ ...PREFS, ...prefs }),
    params: () => ({}),
    playhead: () => now.playhead,
    toast: (message: string, kind?: string) => toasts.push([message, kind]),
    openSettings: vi.fn(),
    fit: vi.fn(),
    openLibrary: vi.fn(),
  };
  return { host: host as never, state, toasts, pending, now };
}

/** The end of the job `jobId` of the file: its asset, or none (it failed). */
const end = (jobId: string, done: AssetInfo | null) =>
  ({ job: { jobId }, asset: done, error: null, speed: null }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  placeFiles.mockResolvedValue({
    ok: true,
    name: 'x',
    step: STEP,
    notes: {},
    longerTo: null,
  });
});

describe('placing the files of a drop once every import has ended', () => {
  const where = { kind: 'timeline', at: 12_000, track: 'v1' } as const;

  it('holds a place for each file and gives it back when its job ends, placing the arrivals in order', async () => {
    const { host, pending } = setup();
    const [a, b] = [inspection('a.mp4'), inspection('b.mp4')];
    const placing = placingOf(host, where, [a!, b!], [item(a!), item(b!)]);
    placing.started(a!, 'job-a');
    placing.started(b!, 'job-b');
    expect(pending.all.map((entry) => entry.jobId)).toEqual(['job-a', 'job-b']);
    // The second ends first: nothing is placed until both have ended.
    placing.ended(b!.token, end('job-b', asset('b.mp4')));
    expect(pending.all.map((entry) => entry.jobId)).toEqual(['job-a']);
    expect(placeFiles).not.toHaveBeenCalled();
    placing.ended(a!.token, end('job-a', asset('a.mp4')));
    expect(pending.all).toEqual([]);
    await vi.waitFor(() => expect(placeFiles).toHaveBeenCalledTimes(1));
    const [, shas, options] = placeFiles.mock.calls[0]!;
    expect(shas).toEqual([asset('a.mp4').sha256, asset('b.mp4').sha256]);
    expect(options).toMatchObject({ drop: { track: 'v1', at: 12_000 } });
  });

  it('leaves out a file whose import failed or was cancelled, and places nothing when none arrived', async () => {
    const { host } = setup();
    const [a, b] = [inspection('a.mp4'), inspection('b.mp4')];
    const placing = placingOf(host, where, [a!, b!], [item(a!), item(b!)]);
    placing.ended(a!.token, end('1', null));
    placing.ended(b!.token, end('2', asset('b.mp4')));
    await vi.waitFor(() => expect(placeFiles).toHaveBeenCalledTimes(1));
    expect(placeFiles.mock.calls[0]![1]).toEqual([asset('b.mp4').sha256]);
    placeFiles.mockClear();
    const again = placingOf(host, where, [a!], [item(a!)]);
    again.ended(a!.token, end('3', null));
    await quietFor(50);
    expect(placeFiles).not.toHaveBeenCalled();
  });

  it('places nothing, and says nothing, once the studio was left', async () => {
    const { host, state, toasts } = setup();
    const a = inspection('a.mp4');
    const placing = placingOf(host, where, [a], [item(a)]);
    state.closed = true;
    placing.ended(a.token, end('1', asset('a.mp4')));
    await quietFor(50);
    expect(placeFiles).not.toHaveBeenCalled();
    expect(putInProject).not.toHaveBeenCalled();
    expect(toasts).toEqual([]);
  });

  it('does not tell or notice a placing that finishes after the studio was left', async () => {
    const { host, state, toasts } = setup();
    // The studio is left while the files are being read.
    placeFiles.mockImplementation(async () => {
      state.closed = true;
      return { ok: false, problem: 'Not placed.' };
    });
    const a = inspection('a.mp4');
    const placing = placingOf(host, where, [a], [item(a)]);
    placing.ended(a.token, end('1', asset('a.mp4')));
    await vi.waitFor(() => expect(placeFiles).toHaveBeenCalledTimes(1));
    await quietFor(50);
    expect(showPlacedNotice).not.toHaveBeenCalled();
    expect(toasts).toEqual([]);
  });

  it('puts a monitor drop at the playhead of the moment of the drop', async () => {
    const { host, now } = setup();
    const a = inspection('a.mp4');
    const placing = placingOf(host, { kind: 'monitor', point: { x: 960, y: 540 } }, [a], [item(a)]);
    // The playhead moved while the file imported.
    now.playhead = 20_000;
    placing.ended(a.token, end('1', asset('a.mp4')));
    await vi.waitFor(() => expect(placeFiles).toHaveBeenCalledTimes(1));
    expect(placeFiles.mock.calls[0]![2]).toMatchObject({
      playhead: 3000,
      drop: null,
      arrangement: 'each',
    });
  });

  it('steps the boxes of a monitor drop by the file’s place in the drop, also when an earlier one failed', async () => {
    const { host } = setup();
    const [a, b] = [inspection('a.mp4'), inspection('b.mp4')];
    const placing = placingOf(
      host,
      { kind: 'monitor', point: { x: 960, y: 540 } },
      [a!, b!],
      [item(a!), item(b!)],
    );
    placing.ended(a!.token, end('1', null));
    placing.ended(b!.token, end('2', asset('b.mp4')));
    await vi.waitFor(() => expect(placeFiles).toHaveBeenCalledTimes(1));
    const boxOf = placeFiles.mock.calls[0]![2].boxOf as (
      shape: { width: number; height: number } | null,
      index: number,
    ) => { x: number; y: number };
    // The second file of the drop is 48 px down and to the right of where the first would be.
    expect(boxOf({ width: 16, height: 9 }, 0)).toMatchObject({ x: 640 + 48, y: 360 + 48 });
  });

  it('only imports a sound dropped on the monitor, and says it arrived', async () => {
    const { host, toasts } = setup();
    const sound = inspection('voice.wav', { kind: 'audio' });
    const picture = inspection('p.png', { kind: 'image' });
    const placing = placingOf(
      host,
      { kind: 'monitor', point: { x: 960, y: 540 } },
      [sound, picture],
      [item(sound), item(picture)],
    );
    placing.ended(sound.token, end('1', asset('voice.wav')));
    placing.ended(picture.token, end('2', asset('p.png')));
    await vi.waitFor(() => expect(placeFiles).toHaveBeenCalledTimes(1));
    expect(placeFiles.mock.calls[0]![1]).toEqual([asset('p.png').sha256]);
    expect(putInProject).toHaveBeenCalledWith(
      expect.anything(),
      asset('voice.wav'),
      expect.anything(),
    );
    expect(toasts).toContainEqual(['voice.wav was added to the library.', 'success']);
  });

  it('keeps the files that arrived in the project’s media list when they cannot be placed', async () => {
    const { host, toasts } = setup();
    placeFiles.mockResolvedValue({ ok: false, problem: 'No room.' });
    const a = inspection('a.mp4');
    const placing = placingOf(host, where, [a], [item(a)]);
    placing.ended(a.token, end('1', asset('a.mp4')));
    await vi.waitFor(() => expect(toasts).toContainEqual(['No room.', 'error']));
    expect(putInProject).toHaveBeenCalledWith(expect.anything(), asset('a.mp4'), expect.anything());
    expect(showPlacedNotice).not.toHaveBeenCalled();
  });

  it('lets Undo take the placing back only while it is still the last step', async () => {
    const { host, state, toasts } = setup();
    const a = inspection('a.mp4');
    const placing = placingOf(host, where, [a], [item(a)]);
    placing.ended(a.token, end('1', asset('a.mp4')));
    await vi.waitFor(() => expect(showPlacedNotice).toHaveBeenCalled());
    const undo = showPlacedNotice.mock.calls[0]![5].undo as () => void;
    // Something else was done after it: Undo would take that back instead.
    state.undoStep = { step: 'another step with the same label' };
    undo();
    expect(state.undo).not.toHaveBeenCalled();
    expect(toasts.at(-1)![0]).toMatch(/not the last one/);
  });

  it('offers Copy into library only for the files that were linked', async () => {
    const { host } = setup();
    const [a, b] = [inspection('a.mp4'), inspection('b.mp4')];
    const linked = { ...item(a!), store: 'link' as const };
    const placing = placingOf(host, where, [a!, b!], [linked, item(b!)]);
    placing.ended(a!.token, end('1', asset('a.mp4')));
    placing.ended(b!.token, end('2', asset('b.mp4')));
    await vi.waitFor(() => expect(showPlacedNotice).toHaveBeenCalled());
    const dropped = showPlacedNotice.mock.calls[0]![5];
    expect(dropped.how).toEqual(['linked and copied']);
    (dropped.copy as () => void)();
    expect(copyIntoLibrary).toHaveBeenCalledTimes(1);
    expect(copyIntoLibrary.mock.calls[0]![1]).toBe(asset('a.mp4').sha256);
    // Pressed again, it starts no second copy.
    (dropped.copy as () => void)();
    expect(copyIntoLibrary).toHaveBeenCalledTimes(1);
  });

  it('offers only Undo when every file was copied', async () => {
    const { host } = setup();
    const a = inspection('a.mp4');
    const placing = placingOf(host, where, [a], [item(a)]);
    placing.ended(a.token, end('1', asset('a.mp4')));
    await vi.waitFor(() => expect(showPlacedNotice).toHaveBeenCalled());
    const dropped = showPlacedNotice.mock.calls[0]![5];
    expect(dropped.how).toEqual(['copied']);
    expect(dropped.copy).toBeUndefined();
  });

  it('lets Undo take the placing back when it is the last step', async () => {
    const { host, state } = setup();
    const a = inspection('a.mp4');
    const placing = placingOf(host, where, [a], [item(a)]);
    placing.ended(a.token, end('1', asset('a.mp4')));
    await vi.waitFor(() => expect(showPlacedNotice).toHaveBeenCalled());
    (showPlacedNotice.mock.calls[0]![5].undo as () => void)();
    expect(state.undo).toHaveBeenCalledTimes(1);
  });
});

describe('what is done with the files of a drop', () => {
  const files = (count: number) => Array.from({ length: count }, () => ({}) as File);

  it('imports a single ready file with at most one sound track at once, without the panel', async () => {
    const { host } = setup();
    const only = inspection('a.mp4', { sounds: [{ index: 0 }] as never });
    dropMediaFiles.mockResolvedValue([only]);
    await handleDroppedFiles(host, files(1), { kind: 'timeline', at: 0, track: null });
    expect(openImportPanel).not.toHaveBeenCalled();
    expect(startImports).toHaveBeenCalledTimes(1);
    expect(startImports.mock.calls[0]![2]).toEqual([item(only)]);
    // A timeline drop places; the Media tab's only imports.
    expect(startImports.mock.calls[0]![3]).not.toBeNull();
    await handleDroppedFiles(host, files(1), { kind: 'media' });
    expect(startImports.mock.calls[1]![3]).toBeNull();
  });

  it('opens the panel for a single ready file when the setting asks to be asked', async () => {
    const { host } = setup({ askOnDrop: true });
    dropMediaFiles.mockResolvedValue([inspection('a.mp4')]);
    openImportPanel.mockResolvedValue(null);
    await handleDroppedFiles(host, files(1), { kind: 'window' });
    expect(openImportPanel).toHaveBeenCalledTimes(1);
    expect(startImports).not.toHaveBeenCalled();
  });

  it.each([
    ['a file that has to be converted', [inspection('a.mp4', { outcome: 'convert' })]],
    [
      'a file with several sound tracks',
      [inspection('a.mp4', { sounds: [{ index: 0 }, { index: 1 }] as never })],
    ],
    ['several files', [inspection('a.mp4'), inspection('b.mp4')]],
    [
      'a file with a file of the library',
      [inspection('a.mp4'), inspection('a.osr', { kind: 'library', libraryKind: 'replay' })],
    ],
  ])('opens the panel for %s', async (_name, found) => {
    const { host } = setup();
    dropMediaFiles.mockResolvedValue(found);
    openImportPanel.mockResolvedValue(null);
    await handleDroppedFiles(host, files(found.length), { kind: 'window' });
    expect(openImportPanel).toHaveBeenCalledTimes(1);
    expect(startImports).not.toHaveBeenCalled();
  });

  it('takes the first 64 files and says the rest were left out', async () => {
    const { host, toasts } = setup();
    dropMediaFiles.mockResolvedValue([]);
    await handleDroppedFiles(host, files(70), { kind: 'window' });
    expect(dropMediaFiles.mock.calls[0]![0]).toHaveLength(64);
    expect(toasts[0]![0]).toBe('Only the first 64 files were taken; 6 more were left out.');
    // None of them had a path: that is told too.
    expect(toasts[1]![0]).toMatch(/not files on this computer/);
  });

  it('says why a file could not be looked at, skips real non-media, and points the library’s files to it', async () => {
    const { host, toasts } = setup();
    dropMediaFiles.mockResolvedValue([
      inspection('big.mkv', {
        token: '',
        outcome: 'refused',
        kind: 'other',
        refusal: 'Files on a network share cannot be imported; copy them to this computer first.',
      }),
      inspection('notes.txt', { kind: 'other', outcome: 'refused', refusal: 'Not media.' }),
      inspection('a.osr', { kind: 'library', libraryKind: 'replay', outcome: 'refused' }),
    ]);
    await handleDroppedFiles(host, files(3), { kind: 'timeline', at: 0, track: null });
    expect(toasts).toContainEqual([
      'big.mkv: Files on a network share cannot be imported; copy them to this computer first.',
      'error',
    ]);
    expect(toasts).toContainEqual(['notes.txt: not a picture, video or sound · skipped.', 'info']);
    expect(showLibraryCard).toHaveBeenCalledTimes(1);
    expect(showLibraryCard.mock.calls[0]![0].map((entry: MediaInspection) => entry.name)).toEqual([
      'a.osr',
    ]);
    expect(openImportPanel).not.toHaveBeenCalled();
  });
});
