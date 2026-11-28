import type { MediaInspection } from '@ord/core';
import type { ImportJobs, MediaService, PeaksStore } from '@ord/server';
import { OrdError } from '@ord/server';
import { describe, expect, it, vi } from 'vitest';
import { nextTurn } from '../../../test-support/timing.ts';
import { isValidRequest } from '../src/ipc/dispatcher.ts';
import { createMediaHandlers, mediaDialogOptions } from '../src/handlers/media-handlers.ts';
import { createOfferedPaths } from '../src/validate/offered-paths.ts';

const PREFS = {
  linkMode: { above: 1024 ** 3 },
  sounds: 'each',
  quality: 'balanced',
} as const;
const KEY = `link-${'a'.repeat(32)}`;
const TOKEN = 'b'.repeat(32);

function inspection(token: string, name: string): MediaInspection {
  return { token, name } as MediaInspection;
}

function setup(chosen: string[] = ['/clips/a.mov', '/clips/b.heic']) {
  const trashItem = vi.fn(async () => {});
  const mediaFiles = {
    removeLink: vi.fn(async () => {}),
    inspect: vi.fn(async (file: string, token: string) => inspection(token, file)),
    setFile: vi.fn(async (url: string) => {
      if (!url.startsWith('ord://imported/songs/')) {
        throw new OrdError('BAD_REQUEST', 'That is not a file of a beatmap.');
      }
      return `/songs/${url.split('/').slice(-2).join('/')}`;
    }),
    status: vi.fn(async (keys: readonly string[]) =>
      keys.map((key) => ({
        key,
        state: 'ok' as const,
        note: null,
        displayPath: null,
        indexed: true,
        version: null,
      })),
    ),
  };
  const imports = { start: vi.fn(() => 'c'.repeat(32)), cancel: vi.fn(() => true), running: 2 };
  const offered = createOfferedPaths(100, 'gone');
  const showOpenDialog = vi.fn(async (..._args: unknown[]) => chosen);
  const handlers = createMediaHandlers(
    {
      peaks: {} as PeaksStore,
      imports: imports as unknown as ImportJobs,
      mediaFiles: mediaFiles as unknown as MediaService,
      showInFolder: vi.fn(),
      showOpenDialog,
      trashItem,
    },
    offered,
  );
  return { handlers, mediaFiles, imports, offered, trashItem, showOpenDialog };
}

describe('the open dialog of Add file', () => {
  it('remembers its folder apart from the one of choosing a file to relink', async () => {
    const { handlers, showOpenDialog } = setup(['/clips/a.mov']);
    await handlers['dialog.pickMedia']({ multiple: true, prefs: PREFS });
    expect(showOpenDialog).toHaveBeenLastCalledWith(mediaDialogOptions(true), 'add-media');
    showOpenDialog.mockResolvedValueOnce([]);
    expect(await handlers['dialog.pickRelink']({ key: KEY })).toBeNull();
    expect(showOpenDialog).toHaveBeenLastCalledWith(mediaDialogOptions(false), 'relink-media');
  });

  it('lists every kind of file the panel takes, several at once when asked', () => {
    const several = mediaDialogOptions(true);
    expect(several.properties).toEqual(['openFile', 'multiSelections']);
    const [media, all] = several.filters;
    for (const extension of [
      'mp4',
      'mov',
      'mkv',
      'm4v',
      'm4a',
      'heic',
      'heif',
      'avif',
      'avi',
      'ts',
      'wav',
      'png',
    ]) {
      expect(media!.extensions, extension).toContain(extension);
    }
    expect(all!.extensions).toEqual(['*']);
    expect(mediaDialogOptions(false).properties).toEqual(['openFile']);
  });
});

describe('media handlers', () => {
  it('names the files the user picked by tokens and inspects each; the page gets no path', async () => {
    const { handlers, mediaFiles } = setup();
    const found = await handlers['dialog.pickMedia']({ multiple: true, prefs: PREFS });
    expect(found.map((entry) => entry.token)).toHaveLength(2);
    expect(found[0]!.token).toMatch(/^[0-9a-f]{32}$/);
    expect(mediaFiles.inspect).toHaveBeenCalledWith('/clips/a.mov', found[0]!.token, PREFS);
    // The same tokens inspect the files again, and start jobs.
    await handlers['media.inspect']({ tokens: [found[1]!.token], prefs: PREFS });
    expect(mediaFiles.inspect).toHaveBeenLastCalledWith('/clips/b.heic', found[1]!.token, PREFS);
  });

  it('inspects a file of a beatmap set by its URL and names it by a token, never a path', async () => {
    const { handlers, mediaFiles, offered } = setup();
    const found = await handlers['media.inspectSetFile']({
      url: 'ord://imported/songs/set1/video.avi',
      prefs: PREFS,
    });
    expect(found.token).toMatch(/^[0-9a-f]{32}$/);
    expect(mediaFiles.inspect).toHaveBeenCalledWith('/songs/set1/video.avi', found.token, PREFS);
    expect(offered.path(found.token)).toBe('/songs/set1/video.avi');
    await expect(
      handlers['media.inspectSetFile']({ url: `ord://asset/${'a'.repeat(64)}`, prefs: PREFS }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('starts one job for each token, with the choices made, and refuses a token it does not know before starting any', async () => {
    const { handlers, imports } = setup();
    const [first] = await handlers['dialog.pickMedia']({ multiple: false, prefs: PREFS });
    const item = {
      token: first!.token,
      store: 'link',
      quality: 'high',
      size: 'half',
      sounds: { tracks: [1], mix: false },
    } as const;
    const started = await handlers['media.import']({ items: [item] });
    expect(started).toEqual({ jobs: [{ token: first!.token, jobId: 'c'.repeat(32) }] });
    expect(imports.start).toHaveBeenCalledWith({
      file: '/clips/a.mov',
      store: 'link',
      quality: 'high',
      size: 'half',
      sounds: { tracks: [1], mix: false },
    });
    imports.start.mockClear();
    await expect(
      handlers['media.import']({ items: [item, { ...item, token: TOKEN }] }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(imports.start).not.toHaveBeenCalled();
    await expect(
      handlers['media.inspect']({ tokens: [TOKEN], prefs: PREFS }),
    ).rejects.toBeInstanceOf(OrdError);
  });

  it('inspects the files of a drop, and tells those it cannot read on their own', async () => {
    const { handlers, mediaFiles, offered } = setup();
    mediaFiles.inspect.mockImplementation(async (file: string, token: string) => {
      if (file.endsWith('folder')) throw new OrdError('NOT_FOUND', 'A folder is not media.');
      return inspection(token, file);
    });
    const dropped = await handlers['media.dropFiles']({
      paths: ['/clips/a.mov', '/clips/folder', '\\\\nas\\share\\b.mov'],
      prefs: PREFS,
    });
    expect(dropped.map((entry) => entry.outcome)).toEqual([undefined, 'refused', 'refused']);
    expect(dropped[1]).toMatchObject({
      name: 'folder',
      refusal: 'A folder is not media.',
      token: '',
    });
    // A network share is never inspected and gets no token.
    expect(dropped[2]).toMatchObject({ token: '', name: 'b.mov' });
    expect(mediaFiles.inspect).toHaveBeenCalledTimes(2);
    // The token of a dropped file is the one the other channels, and `library.import`, take.
    expect(offered.path(dropped[0]!.token)).toBe('/clips/a.mov');
    await expect(
      handlers['media.inspect']({ tokens: [dropped[0]!.token], prefs: PREFS }),
    ).resolves.toHaveLength(1);
  });

  it('inspects at most four dropped files at a time and answers in the order dropped', async () => {
    const { handlers, mediaFiles } = setup();
    let running = 0;
    let most = 0;
    mediaFiles.inspect.mockImplementation(async (file: string, token: string) => {
      running++;
      most = Math.max(most, running);
      // The first file is the slowest, so that an answer in the order finished would differ.
      for (let turn = file.endsWith('f0.dat') ? 8 : 1; turn > 0; turn--) await nextTurn();
      running--;
      return inspection(token, file);
    });
    const paths = Array.from({ length: 12 }, (_, index) => `/drop/f${index}.dat`);
    const dropped = await handlers['media.dropFiles']({ paths, prefs: PREFS });
    expect(most).toBe(4);
    expect(dropped.map((entry) => entry.name)).toEqual(paths);
  });

  it('removes a link with the system trash for the copy the library made of it', async () => {
    const { handlers, mediaFiles, trashItem } = setup();
    await handlers['media.removeLink']({ key: KEY });
    expect(mediaFiles.removeLink).toHaveBeenCalledWith(KEY, trashItem);
  });

  it('cancels a job and asks for the state of files', async () => {
    const { handlers, imports } = setup();
    expect(await handlers['media.cancelImport']({ jobId: 'c'.repeat(32) })).toBeNull();
    expect(imports.cancel).toHaveBeenCalledWith('c'.repeat(32));
    // What the main process runs, not what any page knows of.
    expect(await handlers['media.importCount']({})).toEqual({ count: 2 });
    expect(await handlers['media.status']({ keys: [KEY] })).toEqual([
      { key: KEY, state: 'ok', note: null, displayPath: null, indexed: true, version: null },
    ]);
  });
});

describe('the checks of the media requests', () => {
  it('accepts a drop of one to 64 paths with the settings, and nothing else', () => {
    const drop = { paths: ['/clips/a.mov'], prefs: PREFS };
    expect(isValidRequest('media.dropFiles', drop)).toBe(true);
    expect(isValidRequest('media.dropFiles', { ...drop, paths: [] })).toBe(false);
    expect(isValidRequest('media.dropFiles', { ...drop, paths: Array(65).fill('/a.mov') })).toBe(
      false,
    );
    expect(isValidRequest('media.dropFiles', { ...drop, paths: [1] })).toBe(false);
    expect(isValidRequest('media.dropFiles', { ...drop, paths: [''] })).toBe(false);
    expect(isValidRequest('media.dropFiles', { paths: drop.paths })).toBe(false);
    expect(isValidRequest('media.dropFiles', { ...drop, extra: 1 })).toBe(false);
  });

  it('takes a link mode of all, never or a whole number of bytes, and nothing else', () => {
    const pick = (linkMode: unknown) =>
      isValidRequest('dialog.pickMedia', { multiple: false, prefs: { ...PREFS, linkMode } });
    expect(pick('all')).toBe(true);
    expect(pick('never')).toBe(true);
    expect(pick({ above: 0 })).toBe(true);
    expect(pick({ above: Number.NaN })).toBe(false);
    expect(pick({ above: -1 })).toBe(false);
    expect(pick({ above: 1.5 })).toBe(false);
    expect(pick({ above: Infinity })).toBe(false);
    expect(pick({ above: 1, extra: 1 })).toBe(false);
    expect(pick({})).toBe(false);
    expect(pick('sometimes')).toBe(false);
  });

  const item = {
    token: TOKEN,
    store: 'copy',
    quality: 'balanced',
    size: 'full',
    sounds: { tracks: [0, 1], mix: false },
  };

  it('takes a beatmap video mark on an import item, and only a whole one', () => {
    const marked = (beatmapVideo: unknown) =>
      isValidRequest('media.import', { items: [{ ...item, beatmapVideo }] });
    expect(marked({ title: 'A - B [C]', source: 'stable' })).toBe(true);
    expect(marked({ title: '', source: 'stable' })).toBe(false);
    expect(marked({ title: 'A - B [C]', source: 'web' })).toBe(false);
    expect(marked({ title: 'A - B [C]' })).toBe(false);
    expect(marked('A - B [C]')).toBe(false);
  });

  it('accepts what the contract describes and nothing else', () => {
    expect(isValidRequest('dialog.pickMedia', { multiple: true, prefs: PREFS })).toBe(true);
    expect(isValidRequest('dialog.pickMedia', { multiple: true })).toBe(false);
    expect(isValidRequest('dialog.pickMedia', { multiple: 1, prefs: PREFS })).toBe(false);
    expect(
      isValidRequest('dialog.pickMedia', { multiple: true, prefs: { ...PREFS, quality: 'best' } }),
    ).toBe(false);
    expect(
      isValidRequest('dialog.pickMedia', {
        multiple: true,
        prefs: { ...PREFS, convertSpeed: 4e6 },
      }),
    ).toBe(false);
    expect(isValidRequest('dialog.pickMedia', { multiple: true, prefs: PREFS })).toBe(true);
    expect(
      isValidRequest('media.inspectSetFile', { url: 'ord://stable/songs/1/a.mp4', prefs: PREFS }),
    ).toBe(true);
    expect(isValidRequest('media.inspectSetFile', { url: 5, prefs: PREFS })).toBe(false);
    expect(
      isValidRequest('media.inspectSetFile', { url: `ord://x/${'a'.repeat(9000)}`, prefs: PREFS }),
    ).toBe(false);
    expect(isValidRequest('media.inspect', { tokens: [TOKEN], prefs: PREFS })).toBe(true);
    expect(isValidRequest('media.inspect', { tokens: ['/etc/passwd'], prefs: PREFS })).toBe(false);
    expect(isValidRequest('media.inspect', { tokens: Array(65).fill(TOKEN), prefs: PREFS })).toBe(
      false,
    );
    expect(isValidRequest('media.import', { items: [item] })).toBe(true);
    expect(isValidRequest('media.import', { items: [] })).toBe(false);
    expect(isValidRequest('media.import', { items: [{ ...item, store: 'move' }] })).toBe(false);
    expect(isValidRequest('media.import', { items: [{ ...item, path: '/x' }] })).toBe(false);
    expect(isValidRequest('media.import', { items: [{ ...item, size: 'quarter' }] })).toBe(false);
    expect(
      isValidRequest('media.import', {
        items: [{ ...item, sounds: { tracks: [16], mix: false } }],
      }),
    ).toBe(false);
    expect(
      isValidRequest('media.import', {
        items: [{ ...item, sounds: { tracks: [15], mix: false } }],
      }),
    ).toBe(true);
    // Tracks come once each, ascending, with a flag that says whether they are mixed.
    for (const sounds of [
      { tracks: [1, 0], mix: false },
      { tracks: [1, 1], mix: false },
      { tracks: [0] },
      { tracks: [0], mix: 'yes' },
      { tracks: [0], mix: true },
      { tracks: [], mix: true },
    ]) {
      expect(isValidRequest('media.import', { items: [{ ...item, sounds }] })).toBe(false);
    }
    expect(
      isValidRequest('media.import', {
        items: [{ ...item, sounds: { tracks: [0, 2], mix: true } }],
      }),
    ).toBe(true);
    expect(isValidRequest('media.cancelImport', { jobId: 'c'.repeat(32) })).toBe(true);
    expect(isValidRequest('media.cancelImport', { jobId: 'nope' })).toBe(false);
    expect(isValidRequest('media.importCount', {})).toBe(true);
    expect(isValidRequest('media.importCount', { extra: 1 })).toBe(false);
    expect(isValidRequest('media.status', { keys: [KEY, 'f'.repeat(64)] })).toBe(true);
    expect(isValidRequest('media.status', { keys: ['link-../../x'] })).toBe(false);
    expect(isValidRequest('media.status', { keys: Array(501).fill(KEY) })).toBe(false);
  });
});
