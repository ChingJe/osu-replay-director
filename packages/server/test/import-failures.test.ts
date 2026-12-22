// Import failures that real file systems produce only under specific
// conditions (a file locked by another program, a failing disk), simulated by
// making selected renames fail.
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { osrFile } from '../../../test-support/osr.ts';
import type { LibraryService } from '../src/index.ts';
import {
  deadProcessId,
  importBytes,
  listTree,
  sampleOsuFile,
  makeTempRoot,
  makeZip,
  openTestLibrary,
  outcome,
  removeTempRoot,
  workDirName,
} from './helpers.ts';

/** Decides whether a rename fails: returns the error to throw, or undefined to let it run. */
type RenameHook = (from: string, to: string) => Error | undefined;

const hooks = vi.hoisted(() => ({
  rename: null as RenameHook | null,
  /** Decides whether reading a file fails (the file a playing beatmap holds open, say). */
  readFile: null as ((file: string) => Error | undefined) | null,
  /** Decides whether removing a folder fails (a virus scanner holds a file in it). */
  rm: null as ((target: string) => Error | undefined) | null,
}));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const rename: typeof actual.rename = async (from, to) => {
    const error = hooks.rename?.(String(from), String(to));
    if (error) throw error;
    return actual.rename(from, to);
  };
  const readFile = (async (file: Parameters<typeof actual.readFile>[0], ...rest: unknown[]) => {
    const error = hooks.readFile?.(String(file));
    if (error) throw error;
    return (actual.readFile as (...args: unknown[]) => unknown)(file, ...rest);
  }) as typeof actual.readFile;
  const rm: typeof actual.rm = async (target, options) => {
    const error = hooks.rm?.(String(target));
    if (error) throw error;
    return actual.rm(target, options);
  };
  return { ...actual, default: { ...actual, rename, readFile, rm }, rename, readFile, rm };
});

const { mkdir, readdir, rename, rm, writeFile } = await import('node:fs/promises');

function fsError(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`${code}: simulated, rename '/secret/path'`), {
    code,
    syscall: 'rename',
  });
}

let tempRoot: string;
let dataDir: string;
let finalDir: string;
let library: LibraryService;

const setArchive = (version: string): Buffer =>
  makeZip([{ name: 'map.osu', data: sampleOsuFile({ version }) }]);

async function importSet(version: string): Promise<unknown> {
  return outcome(await importBytes(library, tempRoot, 'set.osz', setArchive(version)));
}

async function storedVersions(service: LibraryService = library): Promise<string[]> {
  return (await service.listBeatmapSets()).map((set) => set.difficulties[0]!.version);
}

beforeEach(async () => {
  tempRoot = await makeTempRoot();
  dataDir = path.join(tempRoot, 'data');
  finalDir = path.join(dataDir, 'songs', 'set');
  library = (await openTestLibrary(dataDir)).library;
  expect(await importSet('Old')).toMatchObject({ ok: true });
});

afterEach(async () => {
  hooks.rename = null;
  hooks.readFile = null;
  hooks.rm = null;
  await removeTempRoot(tempRoot);
});

describe('importing the same archive again', () => {
  it('is refused as in use when a file of the stored set is held open', async () => {
    hooks.readFile = (file) =>
      file.startsWith(finalDir + path.sep) && file.endsWith('.osu') ? fsError('EBUSY') : undefined;
    expect(await importSet('Old')).toEqual({ ok: false, code: 'IN_USE' });
    hooks.readFile = null;
    expect(await storedVersions()).toEqual(['Old']);
  });
});

describe('replacing an existing entry', () => {
  it('puts the old data back when the new data cannot be moved into place', async () => {
    const before = await listTree(finalDir);
    // The move of the new data and the move back of the old data both end at
    // finalDir; only the first may fail.
    let failed = false;
    hooks.rename = (_from, to) => {
      if (to !== finalDir || failed) return undefined;
      failed = true;
      return fsError('EIO');
    };
    expect(await importSet('New')).toEqual({ ok: false, code: 'INTERNAL' });
    expect(await listTree(finalDir)).toEqual(before);
    expect(await storedVersions()).toEqual(['Old']);
    expect(await readdir(path.join(dataDir, '.ord-import-tmp'))).toEqual([]);
  });

  it('retries while the old data is locked and succeeds once it is released', async () => {
    let attempts = 0;
    hooks.rename = (from) => {
      if (from !== finalDir) return undefined;
      attempts += 1;
      return attempts <= 2 ? fsError('EBUSY') : undefined;
    };
    expect(await importSet('New')).toMatchObject({ ok: true });
    expect(attempts).toBe(3);
    expect(await storedVersions()).toEqual(['New']);
  });

  it('reports IN_USE when the old data stays locked, keeping it', async () => {
    hooks.rename = (from) => (from === finalDir ? fsError('EBUSY') : undefined);
    const result = await importBytes(library, tempRoot, 'set.osz', setArchive('New'));
    expect(result).toMatchObject({ ok: false, error: { code: 'IN_USE' } });
    if (!result.ok) expect(result.error.message).not.toMatch(/secret|simulated/);
    expect(await storedVersions()).toEqual(['Old']);
    expect(await listTree(finalDir)).toContain('map.osu');
    expect(await readdir(path.join(dataDir, '.ord-import-tmp'))).toEqual([]);
  });

  it('keeps parked data for the next start when it cannot be put back either', async () => {
    hooks.rename = (_from, to) => (to === finalDir ? fsError('EIO') : undefined);
    expect(await importSet('New')).toEqual({ ok: false, code: 'INTERNAL' });
    const scratch = path.join(dataDir, '.ord-import-tmp');
    const [kept] = await readdir(scratch);
    expect(await listTree(path.join(scratch, kept!))).toContain('previous/songs/set/map.osu');

    // The next start (once this process is gone) puts it back.
    hooks.rename = null;
    await rename(path.join(scratch, kept!), path.join(scratch, workDirName(await deadProcessId())));
    const restarted = (await openTestLibrary(dataDir)).library;
    expect(await storedVersions(restarted)).toEqual(['Old']);
    expect(await readdir(scratch)).toEqual([]);
  });
});

describe('an import the drive refuses', () => {
  it.each([
    ['ENOSPC', 'NO_SPACE', /ran out of space; nothing was imported/],
    ['EROFS', 'WRITE_FAILED', /could not be read or written .*; nothing was imported/],
  ])('says so (%s)', async (code, reported, message) => {
    const replay = osrFile({ beatmapMd5: 'a'.repeat(32) });
    hooks.rename = (_from, to) => (to.startsWith(dataDir) ? fsError(code) : undefined);
    for (const [name, bytes] of [
      ['set.osz', setArchive('New')],
      ['play.osr', replay],
    ] as const) {
      const result = await importBytes(library, tempRoot, name, bytes);
      expect(result).toMatchObject({ ok: false, error: { code: reported } });
      if (!result.ok) expect(result.error.message).toMatch(message);
    }
    expect(
      await library.importDownloadedReplay(replay, { fileName: 'play.osr', apiScoreId: 1 }),
    ).toMatchObject({
      ok: false,
      error: { code: reported },
    });
    hooks.rename = null;
    expect(await storedVersions()).toEqual(['Old']);
  });
});

describe('the work folders of interrupted imports', () => {
  const scratch = (): string => path.join(dataDir, '.ord-import-tmp');

  /** A work folder a crash left, with the set `name` parked in it. */
  async function crashed(name: string): Promise<string> {
    const workDir = path.join(scratch(), workDirName(await deadProcessId()));
    const parked = path.join(workDir, 'previous', 'songs', name);
    await mkdir(parked, { recursive: true });
    await writeFile(path.join(parked, 'map.osu'), sampleOsuFile({ version: name }));
    return workDir;
  }

  it('do not keep the library from opening when one cannot be removed', async () => {
    const stuck = await crashed('First');
    const other = await crashed('Second');
    hooks.rm = (target) => (target === stuck ? fsError('EBUSY') : undefined);
    const { library: opened, logs } = await openTestLibrary(dataDir);
    expect((await storedVersions(opened)).sort()).toEqual(['First', 'Old', 'Second']);
    expect(await readdir(scratch())).toEqual([path.basename(stuck)]);
    expect(other).not.toBe(stuck);
    expect(logs.map((entry) => entry.message).join()).toContain('could not be removed');
    // A later start removes it.
    hooks.rm = null;
    await openTestLibrary(dataDir);
    expect(await readdir(scratch())).toEqual([]);
  });

  it('keep the data that cannot be put back, for a later start', async () => {
    const stuck = await crashed('First');
    await crashed('Second');
    const target = path.join(dataDir, 'songs', 'First');
    hooks.rename = (_from, to) => (to === target ? fsError('EIO') : undefined);
    const { library: opened, logs } = await openTestLibrary(dataDir);
    expect((await storedVersions(opened)).sort()).toEqual(['Old', 'Second']);
    expect(await listTree(stuck)).toContain('previous/songs/First/map.osu');
    expect(logs.map((entry) => entry.message).join()).toContain('could not be put back');
    hooks.rename = null;
    const again = (await openTestLibrary(dataDir)).library;
    expect((await storedVersions(again)).sort()).toEqual(['First', 'Old', 'Second']);
  });

  it('do not bring a replaced set back after it was deleted', async () => {
    // The import that replaced "Old" cannot remove its work folder.
    hooks.rm = (target) => (target.startsWith(scratch()) ? fsError('EBUSY') : undefined);
    expect(await importSet('New')).toMatchObject({ ok: true });
    // It is still stuck at the next start, by when its process has ended.
    const [left] = await readdir(scratch());
    const ended = workDirName(await deadProcessId());
    await rename(path.join(scratch(), left!), path.join(scratch(), ended));
    expect(await listTree(path.join(scratch(), ended))).toContain('previous/songs/set/map.osu');
    await openTestLibrary(dataDir);
    // Nor does one a start had put back.
    await crashed('First');
    expect((await storedVersions((await openTestLibrary(dataDir)).library)).sort()).toEqual([
      'First',
      'New',
    ]);
    hooks.rm = null;
    for (const name of ['set', 'First']) {
      await rm(path.join(dataDir, 'songs', name), { recursive: true });
    }
    expect(await storedVersions((await openTestLibrary(dataDir)).library)).toEqual([]);
    expect(await readdir(scratch())).toEqual([]);
  });

  it('do not turn a finished import into a failure when one cannot be removed', async () => {
    hooks.rm = (target) => (target.startsWith(scratch()) ? fsError('EBUSY') : undefined);
    expect(await importSet('New')).toMatchObject({ ok: true });
    expect(await storedVersions()).toEqual(['New']);
  });
});
