/** A kept pack is never lost to a repair: a failed step puts it back, and a lost folder is unpacked again. */
import { readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exampleManifest, stylePackZip } from '../../../test-support/style-packs.ts';
import { StylePackService } from '../src/index.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

type Fail = (op: string, target: string, to?: string) => string | null;

const hooks = vi.hoisted(() => ({
  fail: null as Fail | null,
  hashFails: null as null | ((file: string) => string | null),
  /** Runs before a rename onto `to`; a promise it gives holds the rename until it settles. */
  beforeRename: null as null | ((to: string) => Promise<void> | undefined),
}));

vi.mock('../src/fs/file-hash.ts', async (original) => {
  const actual = await original<typeof import('../src/fs/file-hash.ts')>();
  return {
    ...actual,
    hashFile: async (file: string) => {
      const code = hooks.hashFails?.(file) ?? null;
      if (code !== null) throw Object.assign(new Error(code), { code });
      return actual.hashFile(file);
    },
  };
});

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
  };
});

let root: string;
let warnings: string[];

beforeEach(async () => {
  hooks.fail = null;
  hooks.hashFails = null;
  hooks.beforeRename = null;
  root = await makeTempRoot();
  warnings = [];
});

afterEach(async () => {
  hooks.fail = null;
  hooks.hashFails = null;
  hooks.beforeRename = null;
  await removeTempRoot(root);
});

const styles = () => path.join(root, 'styles');
const PACK_FOLDER = /^[0-9a-f]{64}$/;

function service(): StylePackService {
  return new StylePackService({
    folder: styles,
    onChange: () => {},
    warn: (message) => warnings.push(message),
  });
}

async function put(name: string, example = 'combo-pop'): Promise<string> {
  const file = path.join(root, name);
  await writeFile(file, stylePackZip(exampleManifest(example as never)));
  return file;
}

async function install(packs: StylePackService, file: string) {
  const preview = await packs.preview(file);
  if (!preview.ok) throw new Error(preview.errors.join('; '));
  return packs.install(file, preview.sha256, true);
}

const listed = async (packs = service()) => (await packs.list()).map(({ sha256 }) => sha256);

const isFolder = (folder: string) =>
  stat(folder).then(
    (info) => info.isDirectory(),
    () => false,
  );

/** A pack installed whose kept folder holds a file the pack has not, so that installing it again repairs it. */
async function keptWithStrayFile() {
  const file = await put('a.ordstyle');
  const installed = await install(service(), file);
  const folder = path.join(styles(), installed.sha256);
  await writeFile(path.join(folder, 'stray.txt'), 'x');
  return { file, sha256: installed.sha256, folder };
}

// The renames fail with EIO here: Windows tries one refused with EPERM again.
describe('repairing a kept pack', () => {
  it('puts the kept folder back when the repaired one cannot take its place', async () => {
    const { file, folder } = await keptWithStrayFile();
    let failed = false;
    hooks.fail = (op, from, to) => {
      if (failed || op !== 'rename' || to !== folder) return null;
      if (!path.basename(from).startsWith('.tmp-')) return null;
      failed = true;
      return 'EIO';
    };
    await expect(install(service(), file)).rejects.toBeDefined();
    expect(await readdir(folder)).toContain('stray.txt');
  });

  it('unpacks the pack again from its file when its folder could not be put back', async () => {
    const { file, sha256, folder } = await keptWithStrayFile();
    hooks.fail = (op, _from, to) => (op === 'rename' && to === folder ? 'EIO' : null);
    await expect(install(service(), file)).rejects.toBeDefined();
    hooks.fail = null;
    expect(await isFolder(folder)).toBe(false);
    expect(await listed()).toEqual([sha256]);
    expect(await isFolder(folder)).toBe(true);
    expect(warnings.some((message) => message.includes('unpacked again'))).toBe(true);
  });

  it('unpacks the pack again when a crash left its folder aside', async () => {
    const { sha256, folder } = await keptWithStrayFile();
    await rename(folder, path.join(styles(), '.tmp-000000000000'));
    expect(await listed()).toEqual([sha256]);
    expect(await readdir(folder)).not.toContain('stray.txt');
  });

  it('leaves a pack whose folder and file are both gone out of the list', async () => {
    const { sha256, folder } = await keptWithStrayFile();
    await rename(folder, path.join(styles(), '.tmp-000000000000'));
    await writeFile(path.join(styles(), `${sha256}.ordstyle`), 'not a style pack');
    expect(await listed()).toEqual([]);
    expect(await isFolder(folder)).toBe(false);
  });
});

describe('a pack whose folder is gone', () => {
  it('is not unpacked from a sound file of another pack kept under its hash', async () => {
    const { sha256, folder } = await keptWithStrayFile();
    await rename(folder, path.join(styles(), '.tmp-000000000000'));
    const other = await readFile(await put('h.ordstyle', 'hit-error-game'));
    await writeFile(path.join(styles(), `${sha256}.ordstyle`), other);
    expect(await listed()).toEqual([]);
    expect(await isFolder(folder)).toBe(false);
  });

  it('is unpacked once and listed by two lists read at the same time', async () => {
    const { sha256, folder } = await keptWithStrayFile();
    await rename(folder, path.join(styles(), '.tmp-000000000000'));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let held = 0;
    hooks.beforeRename = (to) => {
      if (to !== folder) return undefined;
      held += 1;
      // The first unpack waits until the second one is ready to put its folder in place too.
      if (held === 2) release();
      return held === 1 ? gate : undefined;
    };
    const both = await Promise.all([listed(), listed()]);
    // Windows refuses the second one while the folder is there, and it is tried again.
    expect(held).toBeGreaterThanOrEqual(2);
    expect(both).toEqual([[sha256], [sha256]]);
  });
});

describe('installing a kept pack again', () => {
  it('leaves a sound kept pack alone while one of its files cannot be read', async () => {
    const file = await put('a.ordstyle');
    const packs = service();
    const installed = await install(packs, file);
    const folder = path.join(styles(), installed.sha256);
    const preview = await packs.preview(file);
    if (!preview.ok) throw new Error('bad');
    hooks.fail = (op, target, to) => {
      if (op === 'readFile' && target.startsWith(folder + path.sep)) return 'EBUSY';
      if (op === 'rename' && (target === folder || to === folder)) return 'EIO';
      return null;
    };
    expect((await packs.install(file, preview.sha256, true)).sha256).toBe(installed.sha256);
    hooks.fail = null;
    expect(await listed()).toEqual([installed.sha256]);
  });

  it('repairs a kept folder that holds a file more while one of its files cannot be read', async () => {
    const { file, sha256, folder } = await keptWithStrayFile();
    expect(await listed()).toEqual([]);
    const json = path.join(folder, 'style.json');
    hooks.fail = (op, target) => (op === 'readFile' && target === json ? 'EBUSY' : null);
    await install(service(), file);
    hooks.fail = null;
    expect(await readdir(folder)).not.toContain('stray.txt');
    expect(await listed()).toEqual([sha256]);
  });

  it('repairs a kept file damaged to bytes of the same length', async () => {
    const file = await put('a.ordstyle');
    const installed = await install(service(), file);
    const json = path.join(styles(), installed.sha256, 'style.json');
    const text = await readFile(json, 'utf-8');
    await writeFile(json, `[${text.slice(1)}`);
    expect(await listed()).toEqual([]);
    await install(service(), file);
    expect(await readFile(json, 'utf-8')).toBe(text);
    expect(await listed()).toEqual([installed.sha256]);
  });
});

describe('the file a pack was installed from', () => {
  const kept = (sha256: string) => path.join(styles(), `${sha256}.ordstyle`);
  const indexWriteFails: Fail = (op, _from, to) =>
    op === 'rename' && to === path.join(styles(), 'index.json') ? 'ENOSPC' : null;

  it('stays repaired when the list cannot be written after the repair', async () => {
    const file = await put('a.ordstyle');
    const { sha256 } = await install(service(), file);
    await writeFile(kept(sha256), 'not a style pack');
    hooks.fail = indexWriteFails;
    await expect(install(service(), file)).rejects.toBeDefined();
    hooks.fail = null;
    expect(await readFile(kept(sha256))).toEqual(await readFile(file));
  });

  it('stays when it could not be read and the list cannot be written', async () => {
    const file = await put('a.ordstyle');
    const { sha256 } = await install(service(), file);
    hooks.hashFails = (hashed) => (hashed === kept(sha256) ? 'EBUSY' : null);
    hooks.fail = indexWriteFails;
    await expect(install(service(), file)).rejects.toBeDefined();
    hooks.fail = null;
    hooks.hashFails = null;
    expect(await readFile(kept(sha256))).toEqual(await readFile(file));
  });

  it('repairs the file it keeps first, so that the folder can be unpacked again from it', async () => {
    const { file, sha256, folder } = await keptWithStrayFile();
    await writeFile(path.join(styles(), `${sha256}.ordstyle`), 'not a style pack');
    hooks.fail = (op, _from, to) => (op === 'rename' && to === folder ? 'EIO' : null);
    await expect(install(service(), file)).rejects.toBeDefined();
    hooks.fail = null;
    expect(await listed()).toEqual([sha256]);
  });
});

describe('a rename that Windows refuses for a moment', () => {
  const platform = process.platform;
  const onWindows = (value: NodeJS.Platform) =>
    Object.defineProperty(process, 'platform', { value, configurable: true });
  afterEach(() => onWindows(platform));

  /** Fails the first rename that `matches` with EPERM, as Windows does while a file is open. */
  const refusedOnce = (matches: (from: string, to: string) => boolean): Fail => {
    let refused = false;
    return (op, from, to) => {
      if (refused || op !== 'rename' || to === undefined || !matches(from, to)) return null;
      refused = true;
      return 'EPERM';
    };
  };
  const scratch = (file: string) => path.basename(file).startsWith('.tmp-');

  it.each([
    ['moving the kept folder aside', (folder: string) => (from: string) => from === folder],
    [
      'moving the repaired folder into place',
      (folder: string) => (from: string, to: string) => scratch(from) && to === folder,
    ],
  ])('is tried again when %s', async (_, matching) => {
    const { file, sha256, folder } = await keptWithStrayFile();
    onWindows('win32');
    hooks.fail = refusedOnce(matching(folder));
    await install(service(), file);
    hooks.fail = null;
    expect(await readdir(folder)).not.toContain('stray.txt');
    expect(await listed()).toEqual([sha256]);
  });

  it('is tried again when a new pack is moved into place', async () => {
    const file = await put('a.ordstyle');
    onWindows('win32');
    hooks.fail = refusedOnce((from, to) => scratch(from) && PACK_FOLDER.test(path.basename(to)));
    const { sha256 } = await install(service(), file);
    hooks.fail = null;
    expect(await listed()).toEqual([sha256]);
  });

  it('is tried again when a pack whose folder is gone is unpacked again', async () => {
    const { sha256, folder } = await keptWithStrayFile();
    await rename(folder, path.join(styles(), '.tmp-000000000000'));
    onWindows('win32');
    hooks.fail = refusedOnce((from, to) => scratch(from) && to === folder);
    expect(await listed()).toEqual([sha256]);
    hooks.fail = null;
    expect(await isFolder(folder)).toBe(true);
  });
});
