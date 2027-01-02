/** A save that fails half way, meets a locked file, or overlaps another write or an opening. */
import { readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import type { BigIntStats, Stats } from 'node:fs';
import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectMeta } from '@ord/core';
import { ProjectStore } from '../src/projects/store.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const injected = vi.hoisted(() => ({
  /** How many of the next times set on a project file (or its temporary file) fail. */
  failedTimes: 0,
  /** Whether the times of project files are cut to whole 100 ns, as a drive of NTFS keeps them. */
  coarseTimes: false,
  /** How many of the next openings of a project file to read fail as a locked file does. */
  lockedOpens: 0,
  /** Runs once, right after a temporary file of a project file is written. */
  afterTemporary: null as null | (() => void),
  /** Runs once, right after a temporary file of a project file is opened. */
  afterTemporaryOpen: null as null | (() => void),
  /** Runs once, right after a temporary file is renamed onto a project file. */
  afterRename: null as null | (() => void),
  /** Holds the next reading of a project file, once it has read and closed it, until it resolves. */
  holdRead: null as null | { read: () => void; until: Promise<void> },
  /** Holds the next opening of a project file to read, before it opens, until it resolves. */
  holdOpen: null as null | { reached: () => void; until: Promise<void> },
  /** How many of the next reads of a project file fail as a drive that does not answer does. */
  failedReads: 0,
  /** How many of the next openings of a temporary file fail as a locked file does. */
  lockedTemporaries: 0,
  /**
   * How the next renames onto a project file go: `lost` fails once it is done, as a lost reply
   * does; `locked` is done too, but told as a file in use; `failed` leaves the file.
   */
  renames: [] as ('done' | 'lost' | 'locked' | 'failed')[],
  /** How long the waits asked for took in all, ms: none is waited out. */
  slept: 0,
  /** Runs at every listing of the projects folder, before it is read. */
  onReaddir: null as null | (() => Promise<void>),
}));

vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  const isProject = (file: unknown): boolean => /\.json(\.[^.]+\.tmp)?$/.test(String(file));
  const take = (key: 'afterTemporary' | 'afterTemporaryOpen' | 'afterRename'): void => {
    const run = injected[key];
    injected[key] = null;
    run?.();
  };
  const seenAs = (info: Stats, exact: BigIntStats): Stats => {
    if (!injected.coarseTimes) return info;
    const ns = exact.mtimeNs - (exact.mtimeNs % 100n);
    const second = 1_000_000_000n;
    const mtimeMs = Number(ns / second) * 1000 + Number(ns % second) / 1e6;
    return Object.assign(info, { mtimeMs });
  };
  return {
    ...actual,
    stat: async (file: string) =>
      seenAs(await actual.stat(file), await actual.stat(file, { bigint: true })),
    readdir: async (...args: Parameters<typeof actual.readdir>) => {
      if (String(args[0]).endsWith('projects')) await injected.onReaddir?.();
      return actual.readdir(...args);
    },
    utimes: async (...args: Parameters<typeof actual.utimes>) => {
      if (isProject(args[0]) && injected.failedTimes > 0) {
        injected.failedTimes--;
        throw Object.assign(new Error('EIO: i/o error, utime'), { code: 'EIO' });
      }
      return actual.utimes(...args);
    },
    writeFile: async (...args: Parameters<typeof actual.writeFile>) => {
      await actual.writeFile(...args);
      if (String(args[0]).endsWith('.tmp')) take('afterTemporary');
    },
    rename: async (from: string, to: string) => {
      const goes = to.endsWith('.json') ? injected.renames.shift() : 'done';
      const error = Object.assign(new Error('EIO: i/o error, rename'), { code: 'EIO' });
      if (goes === 'failed') throw error;
      await actual.rename(from, to);
      if (to.endsWith('.json')) take('afterRename');
      if (goes === 'lost') throw error;
      if (goes === 'locked') {
        throw Object.assign(new Error('EBUSY: resource busy or locked, rename'), { code: 'EBUSY' });
      }
    },
    open: async (file: string, flags?: string) => {
      const waiting = injected.holdOpen;
      if (waiting !== null && String(file).endsWith('.json') && flags === 'r') {
        injected.holdOpen = null;
        waiting.reached();
        await waiting.until;
      }
      if (String(file).endsWith('.tmp') && injected.lockedTemporaries > 0) {
        injected.lockedTemporaries--;
        throw Object.assign(new Error('EBUSY: resource busy or locked, open'), { code: 'EBUSY' });
      }
      if (String(file).endsWith('.json') && flags === 'r' && injected.lockedOpens > 0) {
        injected.lockedOpens--;
        throw Object.assign(new Error('EBUSY: resource busy or locked, open'), { code: 'EBUSY' });
      }
      const handle = await actual.open(file, flags);
      if (String(file).endsWith('.tmp')) take('afterTemporaryOpen');
      if (injected.coarseTimes) {
        const info = seenAs(await handle.stat(), await handle.stat({ bigint: true }));
        Object.assign(handle, { stat: async () => info });
      }
      if (!String(file).endsWith('.json')) return handle;
      if (injected.failedReads > 0) {
        injected.failedReads--;
        return Object.assign(handle, {
          read: async () => {
            throw Object.assign(new Error('EIO: i/o error, read'), { code: 'EIO' });
          },
        });
      }
      const hold = injected.holdRead;
      if (hold === null) return handle;
      injected.holdRead = null;
      const close = handle.close.bind(handle);
      return Object.assign(handle, {
        // Closed first: Windows does not let a save replace a file that is open.
        close: async () => {
          await close();
          hold.read();
          await hold.until;
        },
      });
    },
  };
});

vi.mock('node:timers/promises', () => ({
  setTimeout: async (ms?: number, value?: unknown) => {
    injected.slept += ms ?? 0;
    return value;
  },
}));

const ID = 'aaaaaaaaaaaa';
const META: ProjectMeta = {
  name: 'Final cut',
  plays: [{ kind: 'replay', hash: 'a'.repeat(32) }],
  title: 'Artist - Song [Hard]',
  subtitle: 'Replay by Someone',
  beatmapMd5: null,
  durationMs: 1000,
  mediaCount: 0,
  createdAt: 1,
};
const CHANGED = { code: 'CHANGED_ELSEWHERE' };

let root: string;
let projects: string;

beforeEach(async () => {
  root = await makeTempRoot();
  projects = path.join(root, 'library', 'projects');
  await mkdir(path.join(root, 'library'));
  Object.assign(injected, {
    failedTimes: 0,
    coarseTimes: false,
    lockedOpens: 0,
    afterTemporary: null,
    afterTemporaryOpen: null,
    afterRename: null,
    holdRead: null,
    holdOpen: null,
    failedReads: 0,
    lockedTemporaries: 0,
    renames: [],
    slept: 0,
    onReaddir: null,
  });
});
afterEach(() => removeTempRoot(root));

const fileOf = (): string => path.join(projects, `${ID}.json`);

/** Another computer writes the whole file at once. */
const writeElsewhere = (): void => writeFileSync(fileOf(), `{"written":"elsewhere"}\n{}`);

/** Another computer writes as many bytes as the file has, at another time. */
const writeSameSizeElsewhere = (): void => {
  const file = fileOf();
  const before = statSync(file);
  writeFileSync(file, 'x'.repeat(before.size));
  const later = new Date(before.mtimeMs + 5000);
  utimesSync(file, later, later);
};

async function opened(): Promise<ProjectStore> {
  const store = new ProjectStore(
    () => projects,
    () => {},
  );
  await store.save(ID, META, { n: 0 }, true);
  expect(await store.get(ID)).toMatchObject({ status: 'ok' });
  return store;
}

/** Only Windows refuses a rename onto a file in use, so only there is a rename tried again. */
async function onWindows(run: () => Promise<void>): Promise<void> {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  Object.defineProperty(process, 'platform', { value: 'win32' });
  try {
    await run();
  } finally {
    Object.defineProperty(process, 'platform', platform);
  }
}

async function anotherOpened(): Promise<ProjectStore> {
  const store = new ProjectStore(
    () => projects,
    () => {},
  );
  expect(await store.get(ID)).toMatchObject({ status: 'ok' });
  return store;
}

it('saves on as ever after a save whose time could not be kept failed', async () => {
  const store = await opened();
  injected.failedTimes = 1;
  await expect(store.save(ID, META, { n: 1 }, false, true)).rejects.toThrow();
  expect(injected.failedTimes).toBe(0);
  await store.save(ID, META, { n: 2 }, false);
  expect(await store.get(ID, true)).toMatchObject({ project: { n: 2 } });
});

it.each([1_712_433_364_074, 1_717_062_062_495, 1_797_592_375_985])(
  'keeps the time %i to the millisecond on a drive that cuts times to 100 ns',
  async (ms) => {
    const store = await opened();
    injected.coarseTimes = true;
    utimesSync(fileOf(), (ms + 0.25) / 1000, (ms + 0.25) / 1000);
    expect(await store.get(ID)).toMatchObject({ modifiedAt: ms });
    await store.save(ID, META, { n: 1 }, false, true);
    expect(await store.get(ID)).toMatchObject({ modifiedAt: ms });
    expect(await store.rename(ID, 'Renamed')).toMatchObject({ modifiedAt: ms });
  },
);

it('waits out a project file another program holds for a moment', async () => {
  const store = await opened();
  injected.lockedOpens = 2;
  await store.save(ID, META, { n: 1 }, false);
  expect(injected.lockedOpens).toBe(0);
  expect(await store.get(ID, true)).toMatchObject({ project: { n: 1 } });
});

it('fails, to be tried again, when the first line cannot be read, and then keeps its name and the version 1 file', async () => {
  const text = `${JSON.stringify({ format: 'osu-replay-director/project', version: 1, id: ID, meta: META }).slice(0, -1)},"project":\n{"old":true}}\n`;
  await mkdir(projects);
  writeFileSync(fileOf(), text.replace('Final cut', 'Renamed elsewhere'));
  const store = await anotherOpened();
  injected.failedReads = 1;
  await expect(store.save(ID, META, { n: 1 }, false)).rejects.toMatchObject({
    code: 'FOLDER_UNREACHABLE',
  });
  expect(injected.failedReads).toBe(0);
  await store.save(ID, META, { n: 1 }, false);
  expect(await store.get(ID, true)).toMatchObject({
    meta: { name: 'Renamed elsewhere' },
    project: { n: 1 },
  });
  expect(readdirSync(projects)).toContain(`${ID}.json.v1-backup`);
});

it('gives up on a file locked at the last look before the time the page waits for its writes', async () => {
  const store = await opened();
  await onWindows(async () => {
    injected.afterTemporary = () => {
      injected.lockedOpens = Number.POSITIVE_INFINITY;
    };
    await expect(store.save(ID, META, { n: 1 }, false)).rejects.toThrow();
  });
  injected.lockedOpens = 0;
  expect(injected.slept).toBeGreaterThan(0);
  expect(injected.slept).toBeLessThan(5000);
  expect(await store.get(ID, true)).toMatchObject({ project: { n: 0 } });
});

it('refuses a save when the file is written elsewhere while the save writes, and leaves it', async () => {
  const store = await opened();
  injected.afterTemporary = writeElsewhere;
  await expect(store.save(ID, META, { n: 1 }, false)).rejects.toMatchObject(CHANGED);
  expect(injected.afterTemporary).toBeNull();
  expect(await readFile(fileOf(), 'utf-8')).toBe(`{"written":"elsewhere"}\n{}`);
  expect(readdirSync(projects)).toEqual([`${ID}.json`]);
});

it('does not bring back a file that is deleted elsewhere while the save writes', async () => {
  const store = await opened();
  injected.afterTemporary = () => rmSync(fileOf());
  await expect(store.save(ID, META, { n: 1 }, false)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(injected.afterTemporary).toBeNull();
  expect(readdirSync(projects)).toEqual([]);
});

it('looks at the file last of all before replacing it, after the new file was looked at', async () => {
  const store = await opened();
  injected.afterTemporaryOpen = writeElsewhere;
  await expect(store.save(ID, META, { n: 1 }, false)).rejects.toMatchObject(CHANGED);
  expect(injected.afterTemporaryOpen).toBeNull();
  expect(await readFile(fileOf(), 'utf-8')).toBe(`{"written":"elsewhere"}\n{}`);
});

it('refuses a save when the file is written elsewhere to the same size while the save writes', async () => {
  const store = await opened();
  const size = statSync(fileOf()).size;
  injected.afterTemporary = writeSameSizeElsewhere;
  await expect(store.save(ID, META, { n: 1 }, false)).rejects.toMatchObject(CHANGED);
  expect(injected.afterTemporary).toBeNull();
  expect(await readFile(fileOf(), 'utf-8')).toBe('x'.repeat(size));
});

it('saves over a file whose time alone was moved while the save wrote, and still catches a change', async () => {
  const store = await opened();
  const text = await readFile(fileOf(), 'utf-8');
  injected.afterTemporary = () => utimesSync(fileOf(), 1_700_000_000, 1_700_000_000);
  await store.save(ID, META, { n: 1 }, false);
  expect(injected.afterTemporary).toBeNull();
  expect(await readFile(fileOf(), 'utf-8')).not.toBe(text);
  injected.afterTemporary = writeElsewhere;
  await expect(store.save(ID, META, { n: 2 }, false)).rejects.toMatchObject(CHANGED);
});

it('still catches a change elsewhere after a save whose new file could not be looked at', async () => {
  const store = await opened();
  injected.lockedTemporaries = 1;
  await store.save(ID, META, { n: 1 }, false);
  expect(injected.lockedTemporaries).toBe(0);
  await store.save(ID, META, { n: 2 }, false);
  injected.lockedTemporaries = 1;
  await store.save(ID, META, { n: 3 }, false);
  writeElsewhere();
  await expect(store.save(ID, META, { n: 4 }, false)).rejects.toMatchObject(CHANGED);
  expect(await readFile(fileOf(), 'utf-8')).toBe(`{"written":"elsewhere"}\n{}`);
});

it('takes the file a save reported failed after it replaced it as its own, and still catches a change', async () => {
  const store = await opened();
  injected.renames = ['lost'];
  await expect(store.save(ID, META, { n: 1 }, false)).rejects.toThrow();
  expect(await store.get(ID, true)).toMatchObject({ project: { n: 1 } });
  await store.save(ID, META, { n: 1 }, false);
  await store.save(ID, META, { n: 2 }, false);
  writeElsewhere();
  await expect(store.save(ID, META, { n: 3 }, false)).rejects.toMatchObject(CHANGED);
});

describe('one computer whose writes fail, some of them after they were done', () => {
  const save = (store: ProjectStore, n: unknown, create = false): Promise<unknown> =>
    store.save(ID, META, { n }, create).then(
      () => 'saved',
      (error: { code?: string }) => error.code,
    );
  const REPORTED = 'FOLDER_UNREACHABLE';

  it.each([
    [['failed']],
    [['lost']],
    [['lost', 'failed']],
    [['lost', 'lost', 'failed', 'failed']],
    [['failed', 'lost', 'failed']],
  ] as const)('saves on as ever after %j, and still catches a change elsewhere', async (goes) => {
    for (const create of [false, true]) {
      const store = await opened();
      if (create) await store.delete(ID, (file) => rm(file));
      injected.renames = [...goes];
      for (const n of goes.keys()) {
        // Of other lengths, so that no two are the same file by size and time.
        expect(await save(store, 'x'.repeat(n + 2), create)).toBe(REPORTED);
      }
      expect(await save(store, 'saved', create)).toBe('saved');
      expect(await store.get(ID, true)).toMatchObject({ project: { n: 'saved' } });
      writeElsewhere();
      expect(await save(store, 'more')).toBe('CHANGED_ELSEWHERE');
      await rm(projects, { recursive: true });
    }
  });

  it('renames a file whose last save was told as failed, and saves on', async () => {
    for (const goes of ['lost', 'failed'] as const) {
      const store = await opened();
      injected.renames = [goes];
      expect(await save(store, 'tried')).toBe(REPORTED);
      await store.rename(ID, 'Renamed');
      expect(await save(store, 'saved')).toBe('saved');
      expect(await store.get(ID, true)).toMatchObject({
        meta: { name: 'Renamed' },
        project: { n: 'saved' },
      });
      await rm(projects, { recursive: true });
    }
  });

  it('saves on after an opening that began before a save told as failed ended after it', async () => {
    const store = await opened();
    let release = (): void => {};
    const until = new Promise<void>((resolve) => {
      release = resolve;
    });
    const isRead = new Promise<void>((resolve) => {
      injected.holdRead = { read: resolve, until };
    });
    const opening = store.get(ID);
    await isRead;
    injected.renames = ['lost'];
    expect(await save(store, 'tried')).toBe(REPORTED);
    release();
    await opening;
    expect(await save(store, 'saved')).toBe('saved');
  });

  it('knows its own file at the last look of a rename tried again after it was done', async () => {
    const store = await opened();
    await onWindows(async () => {
      injected.renames = ['locked'];
      // The new file is in place, so there is none left to rename: a failed write, not a change.
      expect(await save(store, 'tried')).toBe(REPORTED);
    });
    expect(injected.slept).toBeGreaterThan(0);
    expect(await store.get(ID, true)).toMatchObject({ project: { n: 'tried' } });
    expect(await save(store, 'saved')).toBe('saved');
  });

  it('makes a new file though that of a try told as failed comes only while it is written', async () => {
    const store = await opened();
    await store.delete(ID, (file) => rm(file));
    injected.renames = ['lost'];
    expect(await save(store, 'tried', true)).toBe(REPORTED);
    const late = await readFile(fileOf(), 'utf-8');
    await rm(fileOf());
    injected.afterTemporary = () => writeFileSync(fileOf(), late);
    expect(await save(store, 'saved', true)).toBe('saved');
    expect(injected.afterTemporary).toBeNull();
    expect(await store.get(ID, true)).toMatchObject({ project: { n: 'saved' } });
  });

  it('gives a new file the name asked for last, though a try told as failed made it', async () => {
    const store = await opened();
    await store.delete(ID, (file) => rm(file));
    injected.renames = ['lost'];
    expect(await save(store, 'tried', true)).toBe(REPORTED);
    await store.save(ID, { ...META, name: 'Renamed' }, { n: 1 }, true);
    expect(await store.get(ID, true)).toMatchObject({
      meta: { name: 'Renamed' },
      project: { n: 1 },
    });
  });
});

it('refuses a new file over one that another computer saved after a try told as failed, a failed rename or not', async () => {
  const store = await opened();
  await store.delete(ID, (file) => rm(file));
  injected.renames = ['lost'];
  await expect(store.save(ID, META, { n: 1 }, true)).rejects.toThrow();
  const other = await anotherOpened();
  await other.save(ID, META, { n: 'on the other' }, false);
  await expect(store.save(ID, META, { n: 2 }, true)).rejects.toMatchObject(CHANGED);
  // A rename that is told as failed does not make the other's text this computer's own.
  injected.renames = ['lost'];
  await expect(store.rename(ID, 'Renamed')).rejects.toThrow();
  await expect(store.save(ID, META, { n: 2 }, false)).rejects.toMatchObject(CHANGED);
  expect(await other.get(ID, true)).toMatchObject({ project: { n: 'on the other' } });
});

it('refuses a new project whose id another project has, and leaves that byte for byte', async () => {
  const store = await opened();
  const text = await readFile(fileOf(), 'utf-8');
  const fresh = new ProjectStore(
    () => projects,
    () => {},
  );
  for (const one of [store, fresh]) {
    await expect(
      one.save(ID, { ...META, name: 'Another' }, { n: 'another' }, true),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await readFile(fileOf(), 'utf-8')).toBe(text);
  }
});

it('refuses a new file when another is put in its place while it is written', async () => {
  const store = await opened();
  await store.delete(ID, (file) => rm(file));
  injected.afterTemporary = writeElsewhere;
  await expect(store.save(ID, META, { n: 1 }, true)).rejects.toMatchObject(CHANGED);
  expect(await readFile(fileOf(), 'utf-8')).toBe(`{"written":"elsewhere"}\n{}`);
});

it('refuses a copy when another file is put under its id while it is written', async () => {
  const store = await opened();
  const copy = path.join(projects, 'bbbbbbbbbbbb.json');
  injected.afterTemporary = () => writeFileSync(copy, `{"written":"elsewhere"}\n{}`);
  await expect(store.duplicate(ID, 'Final cut 2', 'bbbbbbbbbbbb')).rejects.toMatchObject(CHANGED);
  expect(await readFile(copy, 'utf-8')).toBe(`{"written":"elsewhere"}\n{}`);
});

it('catches a change made right after a save, at the next save', async () => {
  const store = await opened();
  injected.afterRename = writeElsewhere;
  await store.save(ID, META, { n: 1 }, false);
  expect(injected.afterRename).toBeNull();
  await expect(store.save(ID, META, { n: 2 }, false)).rejects.toMatchObject(CHANGED);
  expect(await readFile(fileOf(), 'utf-8')).toBe(`{"written":"elsewhere"}\n{}`);
});

it('takes a save, not an opening it overlaps that read the file before it, as what the file is', async () => {
  const store = await opened();
  let release = (): void => {};
  const until = new Promise<void>((resolve) => {
    release = resolve;
  });
  const isRead = new Promise<void>((resolve) => {
    injected.holdRead = { read: resolve, until };
  });
  const opening = store.get(ID);
  await isRead;
  await store.save(ID, META, { n: 1, more: 'text' }, false);
  release();
  expect(await opening).toMatchObject({ status: 'ok' });
  await store.save(ID, META, { n: 2 }, false);
  expect(await store.get(ID, true)).toMatchObject({ project: { n: 2 } });
});

it('keeps what the later of two overlapping openings read, a file saved elsewhere between', async () => {
  const store = await opened();
  let release = (): void => {};
  const until = new Promise<void>((resolve) => {
    release = resolve;
  });
  const reached = new Promise<void>((resolve) => {
    injected.holdOpen = { reached: resolve, until };
  });
  const later = store.get(ID);
  await reached;
  expect(await store.get(ID)).toMatchObject({ status: 'ok', project: { n: 0 } });
  await new ProjectStore(
    () => projects,
    () => {},
  ).save(ID, META, { n: 'on the other' }, false);
  release();
  expect(await later).toMatchObject({ status: 'ok', project: { n: 'on the other' } });
  await store.save(ID, META, { n: 6 }, false);
  expect(await store.get(ID, true)).toMatchObject({ project: { n: 6 } });
});

describe('a rename while another computer saves the file', () => {
  const elsewhere = (project: unknown): Promise<void> =>
    new ProjectStore(
      () => projects,
      () => {},
    ).save(ID, META, project, false);

  it('takes the name on what was saved there, and the next save here still finds it changed', async () => {
    const store = await opened();
    let once = true;
    injected.onReaddir = async () => {
      if (once) await elsewhere({ n: 'elsewhere' });
      once = false;
    };
    await store.rename(ID, 'Renamed');
    injected.onReaddir = null;
    expect(await store.get(ID, true)).toMatchObject({
      meta: { name: 'Renamed' },
      project: { n: 'elsewhere' },
    });
    await expect(store.save(ID, META, { n: 1 }, false)).rejects.toMatchObject(CHANGED);
  });

  it('is refused as changed elsewhere, leaving the file, when it is saved there at every try', async () => {
    const store = await opened();
    let saves = 0;
    // Longer each time: a file's time may not move on between two writes.
    injected.onReaddir = () => elsewhere({ n: 'x'.repeat(++saves) });
    await expect(store.rename(ID, 'Renamed')).rejects.toMatchObject(CHANGED);
    injected.onReaddir = null;
    expect(saves).toBe(3);
    expect(await store.get(ID, true)).toMatchObject({
      meta: { name: 'Final cut' },
      project: { n: 'xxx' },
    });
  });
});
