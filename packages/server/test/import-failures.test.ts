// Import failures that real file systems produce only under specific
// conditions (a file locked by another program, a failing disk), simulated by
// making selected renames fail.
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  return { ...actual, default: { ...actual, rename, readFile }, rename, readFile };
});

const { readdir, rename } = await import('node:fs/promises');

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
