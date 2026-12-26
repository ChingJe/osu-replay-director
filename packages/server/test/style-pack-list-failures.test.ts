/** The list of installed packs is made again only when it was read and is not a list. */
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exampleManifest, stylePackZip } from '../../../test-support/style-packs.ts';
import { StylePackService } from '../src/index.ts';
import { settlesWithin, until } from '../../../test-support/timing.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

type Fail = (op: string, target: string, to?: string) => string | null;

const hooks = vi.hoisted(() => ({
  fail: null as Fail | null,
  /** Runs before a rename onto `to`; a promise it gives holds the rename until it settles. */
  beforeRename: null as null | ((to: string) => Promise<void> | undefined),
}));

vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  const failing =
    <A extends unknown[], R>(op: string, run: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      const to = typeof args[1] === 'string' ? args[1] : undefined;
      const code = hooks.fail?.(op, String(args[0]), to) ?? null;
      if (code !== null) throw Object.assign(new Error(`${code}: ${op}`), { code });
      return run(...args);
    };
  return {
    ...actual,
    readFile: failing('readFile', actual.readFile),
    rename: failing('rename', async (from: string, to: string) => {
      await hooks.beforeRename?.(to);
      return actual.rename(from, to);
    }),
    copyFile: failing('copyFile', actual.copyFile),
    stat: failing('stat', actual.stat),
    readdir: failing('readdir', actual.readdir),
    open: failing('open', actual.open),
  };
});

let root: string;
let warnings: string[];

beforeEach(async () => {
  hooks.fail = null;
  hooks.beforeRename = null;
  root = await makeTempRoot();
  warnings = [];
});

afterEach(async () => {
  hooks.fail = null;
  hooks.beforeRename = null;
  await removeTempRoot(root);
});

const styles = () => path.join(root, 'styles');
const indexFile = () => path.join(styles(), 'index.json');

function service(): StylePackService {
  return new StylePackService({
    folder: styles,
    onChange: () => {},
    warn: (message) => warnings.push(message),
  });
}

async function put(name: string, version = '1.0.0', example = 'combo-pop'): Promise<string> {
  const file = path.join(root, name);
  await writeFile(file, stylePackZip(exampleManifest(example as never, version)));
  return file;
}

async function install(packs: StylePackService, file: string) {
  const preview = await packs.preview(file);
  if (!preview.ok) throw new Error(preview.errors.join('; '));
  return packs.install(file, preview.sha256, true);
}

const listed = async (packs = service()) =>
  (await packs.list()).map(({ manifest }) => `${manifest.id}@${manifest.version}`);

/** Version 1.0.0 of a pack installed over its 2.0.0, and another pack installed and removed. */
async function keptOverNewer(): Promise<StylePackService> {
  const packs = service();
  await install(packs, await put('b.ordstyle', '2.0.0'));
  await install(packs, await put('a.ordstyle', '1.0.0'));
  await install(packs, await put('h.ordstyle', '1.0.0', 'hit-error-game'));
  await packs.remove('example:hitError.game');
  return packs;
}

/** What the list of {@link keptOverNewer} is made again as: the newest pack of each id kept. */
const MADE_AGAIN = ['example:combo.pop@2.0.0', 'example:hitError.game@1.0.0'];

const exists = (file: string) =>
  stat(file).then(
    () => true,
    () => false,
  );

describe('a read of the list that fails', () => {
  it.each(['EIO', 'ETIMEDOUT', 'ESTALE', 'UNKNOWN', 'ENOMEM', 'EBUSY', 'EACCES', 'EPERM'])(
    'with %s is told, and the list stays as it is',
    async (code) => {
      const packs = await keptOverNewer();
      const before = await readFile(indexFile(), 'utf-8');
      hooks.fail = (op, target) => (op === 'readFile' && target === indexFile() ? code : null);
      await expect(packs.list()).rejects.toBeDefined();
      hooks.fail = null;
      expect(await readFile(indexFile(), 'utf-8')).toBe(before);
      expect(await listed()).toEqual(['example:combo.pop@1.0.0']);
      expect(await exists(`${indexFile()}.bad`)).toBe(false);
    },
  );

  it('with ENOTDIR every time makes the list again', async () => {
    const packs = service();
    const installed = await install(packs, await put('a.ordstyle'));
    hooks.fail = (op, target) => (op === 'readFile' && target === indexFile() ? 'ENOTDIR' : null);
    expect((await packs.list()).map(({ sha256 }) => sha256)).toEqual([installed.sha256]);
    hooks.fail = null;
    expect(warnings.some((message) => message.includes('index.json.bad'))).toBe(true);
    expect(await exists(`${indexFile()}.bad`)).toBe(true);
  });
});

describe('a list a newer version wrote', () => {
  it('is made from the packs kept without unpacking one whose folder is gone', async () => {
    const packs = service();
    const a = await install(packs, await put('a.ordstyle'));
    await install(packs, await put('h.ordstyle', '1.0.0', 'hit-error-game'));
    await rm(path.join(styles(), a.sha256), { recursive: true });
    await writeFile(indexFile(), JSON.stringify({ version: 2, installed: {} }));
    expect(await listed()).toEqual(['example:hitError.game@1.0.0']);
    expect(await exists(path.join(styles(), a.sha256))).toBe(false);
    expect(await readFile(indexFile(), 'utf-8')).toBe(
      JSON.stringify({ version: 2, installed: {} }),
    );
  });

  it('is left as it is, and gives the other packs, when one cannot be read for a moment', async () => {
    const packs = service();
    const a = await install(packs, await put('a.ordstyle'));
    await install(packs, await put('h.ordstyle', '1.0.0', 'hit-error-game'));
    const newer = JSON.stringify({ version: 2, installed: {} });
    await writeFile(indexFile(), newer);
    const locked = path.join(styles(), a.sha256, 'style.json');
    let failures = 2;
    hooks.fail = (op, target) =>
      op === 'readFile' && target === locked && failures-- > 0 ? 'EIO' : null;
    expect(await listed(packs)).toEqual(['example:hitError.game@1.0.0']);
    hooks.fail = null;
    expect(await listed(packs)).toEqual(['example:hitError.game@1.0.0', 'example:combo.pop@1.0.0']);
    expect(await readFile(indexFile(), 'utf-8')).toBe(newer);
    expect(await exists(`${indexFile()}.bad`)).toBe(false);
  });

  it('warns of a pack that cannot be read, and is still not written over', async () => {
    const packs = service();
    const a = await install(packs, await put('a.ordstyle'));
    await install(packs, await put('h.ordstyle', '1.0.0', 'hit-error-game'));
    await writeFile(indexFile(), JSON.stringify({ version: 2, installed: {} }));
    const locked = path.join(styles(), a.sha256, 'style.json');
    hooks.fail = (op, target) => (op === 'readFile' && target === locked ? 'EIO' : null);
    expect(await listed(packs)).toEqual(['example:hitError.game@1.0.0']);
    await expect(packs.remove('example:hitError.game')).rejects.toMatchObject({
      code: 'NEWER_VERSION',
    });
    hooks.fail = null;
    expect(warnings.some((message) => message.includes('the others are used'))).toBe(true);
  });
});

describe('making a list that is not a list again', () => {
  it.each([
    ['the folder cannot be read', 'readdir', styles],
    ['the old list cannot be kept beside', 'copyFile', indexFile],
  ] as const)('changes nothing when %s', async (_, failing, at) => {
    const packs = await keptOverNewer();
    await writeFile(indexFile(), 'garbage');
    hooks.fail = (op, target) => (op === failing && target === at() ? 'EIO' : null);
    await expect(packs.remove('example:combo.pop')).rejects.toBeDefined();
    const read = packs.list();
    await (failing === 'readdir' ? expect(read).rejects.toBeDefined() : read);
    hooks.fail = null;
    expect(await readFile(indexFile(), 'utf-8')).toBe('garbage');
    expect(await exists(`${indexFile()}.bad`)).toBe(false);
    expect((await listed()).sort()).toEqual(MADE_AGAIN);
  });

  it('is read from the packs kept, changing nothing, when the old list cannot be kept beside', async () => {
    const packs = await keptOverNewer();
    await writeFile(indexFile(), 'garbage');
    hooks.fail = (op, target) => (op === 'copyFile' && target === indexFile() ? 'EIO' : null);
    expect((await listed(packs)).sort()).toEqual(MADE_AGAIN);
    expect(await readFile(indexFile(), 'utf-8')).toBe('garbage');
    expect(warnings.some((message) => message.includes('could not be made again'))).toBe(true);
  });

  it('changes nothing when the folder in its place cannot be moved aside', async () => {
    const packs = await keptOverNewer();
    await rm(indexFile());
    await mkdir(indexFile());
    hooks.fail = (op, target) => (op === 'rename' && target === indexFile() ? 'EIO' : null);
    await expect(packs.remove('example:combo.pop')).rejects.toBeDefined();
    expect((await listed(packs)).sort()).toEqual(MADE_AGAIN);
    hooks.fail = null;
    expect((await stat(indexFile())).isDirectory()).toBe(true);
    expect((await listed()).sort()).toEqual(MADE_AGAIN);
  });

  it('puts the folder in its place back when the new list cannot be written', async () => {
    const packs = await keptOverNewer();
    await rm(indexFile());
    await mkdir(indexFile());
    const bad = `${indexFile()}.bad`;
    hooks.fail = (op, from, to) =>
      op === 'rename' && to === indexFile() && from !== bad ? 'EIO' : null;
    expect((await listed(packs)).sort()).toEqual(MADE_AGAIN);
    hooks.fail = null;
    expect((await stat(indexFile())).isDirectory()).toBe(true);
    expect(await exists(bad)).toBe(false);
  });

  it('is made again when a crash came between keeping it beside and writing the new one', async () => {
    const packs = await keptOverNewer();
    await rm(indexFile());
    await mkdir(`${indexFile()}.bad`);
    await writeFile(`${indexFile()}.repairing`, '');
    expect((await listed(packs)).sort()).toEqual(MADE_AGAIN);
    expect((await stat(indexFile())).isFile()).toBe(true);
    expect((await stat(`${indexFile()}.bad`)).isDirectory()).toBe(true);
    expect(await exists(`${indexFile()}.repairing`)).toBe(false);
  });

  it('is made again after a crash, when the first try to make it again fails', async () => {
    const packs = await keptOverNewer();
    await rm(indexFile());
    await mkdir(`${indexFile()}.bad`);
    await writeFile(`${indexFile()}.repairing`, '');
    let failures = 1;
    hooks.fail = (op, target) =>
      op === 'stat' && target === indexFile() && failures-- > 0 ? 'EIO' : null;
    await expect(packs.remove('example:combo.pop')).rejects.toBeDefined();
    hooks.fail = null;
    expect((await listed(packs)).sort()).toEqual(MADE_AGAIN);
    expect((await stat(indexFile())).isFile()).toBe(true);
  });

  it('is marked as being made again until the new list is in its place', async () => {
    const packs = await keptOverNewer();
    await rm(indexFile());
    await mkdir(indexFile());
    let marked: boolean | null = null;
    hooks.beforeRename = async (to) => {
      if (to === indexFile()) marked = await exists(`${indexFile()}.repairing`);
    };
    expect((await listed(packs)).sort()).toEqual(MADE_AGAIN);
    expect(marked).toBe(true);
    expect(await exists(`${indexFile()}.repairing`)).toBe(false);
  });

  it('is not made again from the packs kept when one kept beside long ago is all there is', async () => {
    const packs = await keptOverNewer();
    await writeFile(indexFile(), 'garbage');
    expect((await listed(packs)).sort()).toEqual(MADE_AGAIN);
    await packs.remove('example:combo.pop');
    await rm(indexFile());
    expect(await listed(service())).toEqual([]);
    expect(await readFile(`${indexFile()}.bad`, 'utf-8')).toBe('garbage');
  });

  it('does not bring a removed pack back by a mark that a repair left', async () => {
    const packs = await keptOverNewer();
    await writeFile(`${indexFile()}.repairing`, '');
    await packs.remove('example:combo.pop');
    await rm(indexFile());
    expect(await listed(service())).toEqual([]);
  });

  it('keeps a pack that cannot be read for a moment, and makes the list again later', async () => {
    const packs = service();
    const a = await install(packs, await put('a.ordstyle'));
    await install(packs, await put('h.ordstyle', '1.0.0', 'hit-error-game'));
    await writeFile(indexFile(), '');
    const locked = path.join(styles(), a.sha256, 'style.json');
    hooks.fail = (op, target) => (op === 'readFile' && target === locked ? 'EBUSY' : null);
    expect(await listed(packs)).toEqual(['example:hitError.game@1.0.0']);
    hooks.fail = null;
    expect(await readFile(indexFile(), 'utf-8')).toBe('');
    expect((await listed()).sort()).toEqual([
      'example:combo.pop@1.0.0',
      'example:hitError.game@1.0.0',
    ]);
  });

  it('keeps a pack whose folder a crash in its repair left aside', async () => {
    const packs = service();
    const a = await install(packs, await put('a.ordstyle'));
    await install(packs, await put('h.ordstyle', '1.0.0', 'hit-error-game'));
    await rename(path.join(styles(), a.sha256), path.join(styles(), '.tmp-000000000000'));
    await writeFile(indexFile(), '{');
    expect((await listed()).sort()).toEqual([
      'example:combo.pop@1.0.0',
      'example:hitError.game@1.0.0',
    ]);
    expect(await exists(path.join(styles(), a.sha256, 'style.json'))).toBe(true);
  });

  it('changes nothing when the file of a pack whose folder is gone cannot be read', async () => {
    const packs = service();
    const a = await install(packs, await put('a.ordstyle'));
    await install(packs, await put('h.ordstyle', '1.0.0', 'hit-error-game'));
    await rename(path.join(styles(), a.sha256), path.join(styles(), '.tmp-000000000000'));
    await writeFile(indexFile(), '{');
    const archive = path.join(styles(), `${a.sha256}.ordstyle`);
    hooks.fail = (op, target) => (op === 'stat' && target === archive ? 'EIO' : null);
    expect(await listed(packs)).toEqual(['example:hitError.game@1.0.0']);
    hooks.fail = null;
    expect(await readFile(indexFile(), 'utf-8')).toBe('{');
    expect((await listed()).sort()).toEqual([
      'example:combo.pop@1.0.0',
      'example:hitError.game@1.0.0',
    ]);
  });

  it.each([
    ['ENOSPC', 'NO_SPACE'],
    ['EBUSY', 'IN_USE'],
    ['EACCES', 'WRITE_FAILED'],
    ['EIO', 'FOLDER_UNREACHABLE'],
  ])('says the list was not made when %s stops a pack being unpacked again', async (fail, code) => {
    const packs = service();
    const a = await install(packs, await put('a.ordstyle'));
    await rename(path.join(styles(), a.sha256), path.join(styles(), '.tmp-000000000000'));
    await writeFile(indexFile(), '{');
    hooks.fail = (op, _, flags) => (op === 'open' && flags === 'wx' ? fail : null);
    expect(await listed(packs)).toEqual([]);
    const failure = await packs.remove('example:combo.pop').then(
      () => new Error('removed'),
      (error: unknown) => error as Error,
    );
    hooks.fail = null;
    expect(failure).toMatchObject({ code });
    if (code !== 'NO_SPACE') expect(failure.message).toContain(`The style pack folder ${a.sha256}`);
    expect(failure.message).toContain('the list of installed style packs was not made again');
    expect(failure.message).not.toContain('nothing was installed');
    expect(await readFile(indexFile(), 'utf-8')).toBe('{');
  });

  it.each(['EACCES', 'EIO'])(
    'lists the other packs, and changes no file, while a pack kept gives %s',
    async (fail) => {
      const packs = service();
      await install(packs, await put('b.ordstyle', '2.0.0'));
      await install(packs, await put('a.ordstyle', '1.0.0'));
      const gone = await install(packs, await put('h.ordstyle', '1.0.0', 'hit-error-game'));
      await packs.remove('example:hitError.game');
      await writeFile(indexFile(), 'garbage');
      const locked = path.join(styles(), gone.sha256, 'style.json');
      hooks.fail = (op, target) => (op === 'readFile' && target === locked ? fail : null);
      expect(await listed(packs)).toEqual(['example:combo.pop@2.0.0']);
      expect(await listed(packs)).toEqual(['example:combo.pop@2.0.0']);
      expect(warnings.some((message) => message.includes('could not be made again'))).toBe(true);
      for (const change of [
        () => packs.remove('example:combo.pop'),
        async () => install(packs, await put('c.ordstyle', '3.0.0')),
      ]) {
        await expect(change()).rejects.toThrow(`The style pack folder ${gone.sha256}`);
      }
      hooks.fail = null;
      expect(await readFile(indexFile(), 'utf-8')).toBe('garbage');
      expect(await exists(`${indexFile()}.bad`)).toBe(false);
      expect(await exists(`${indexFile()}.repairing`)).toBe(false);
    },
  );

  it('waits for an install under way, which puts a sound list in its place', async () => {
    const packs = service();
    await install(packs, await put('a.ordstyle'));
    const other = await put('h.ordstyle', '1.0.0', 'hit-error-game');
    const preview = await packs.preview(other);
    if (!preview.ok) throw new Error('bad');
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let held = false;
    hooks.beforeRename = (to) => {
      if (to !== indexFile()) return undefined;
      hooks.beforeRename = null;
      held = true;
      return gate;
    };
    const installing = packs.install(other, preview.sha256, false);
    await until(() => held);
    await writeFile(indexFile(), 'garbage');
    const reading = packs.list();
    expect(await settlesWithin(reading, 200)).toBe(false);
    release();
    await Promise.all([reading, installing]);
    expect((await listed()).sort()).toEqual([
      'example:combo.pop@1.0.0',
      'example:hitError.game@1.0.0',
    ]);
    expect(warnings.filter((message) => message.includes('index.json.bad'))).toEqual([]);
  });

  it('is done once when two reads find it broken at the same time', async () => {
    const packs = await keptOverNewer();
    await writeFile(indexFile(), 'garbage');
    await Promise.all([packs.list(), packs.list()]);
    expect(await readFile(`${indexFile()}.bad`, 'utf-8')).toBe('garbage');
    expect(warnings.filter((message) => message.includes('index.json.bad'))).toHaveLength(1);
  });
});
