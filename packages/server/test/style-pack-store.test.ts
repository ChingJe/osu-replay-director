/**
 * The store of style packs on its own: putting a pack's files in place by their hash, reading them
 * back, and what a damaged or missing file leaves behind. Two stores on two folders share nothing.
 */
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { exampleManifest, stylePackZip } from '../../../test-support/style-packs.ts';
import { readStylePackArchive } from '../src/style-packs/archive.ts';
import { PackStore } from '../src/style-packs/store.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
let warnings: string[];

beforeEach(async () => {
  root = await makeTempRoot();
  warnings = [];
});

afterEach(() => removeTempRoot(root));

function storeIn(name: string): PackStore {
  return new PackStore({
    folder: () => path.join(root, name),
    warn: (message) => warnings.push(message),
  });
}

/** Writes the archive `name` and unpacks it into a stage of its own; resolves to what `place` takes. */
async function staged(
  name: string,
  bytes: Uint8Array = stylePackZip(exampleManifest('combo-pop')),
) {
  const file = path.join(root, name);
  await writeFile(file, bytes);
  const stage = path.join(root, `stage-${name}`);
  await mkdir(stage, { recursive: true });
  const read = await readStylePackArchive(file, stage);
  if (!read.ok) throw new Error('The test archive is not a pack.');
  return { file, stage, sha256: read.sha256 };
}

/** The names in the folder of a store (none when it has not been made). */
async function names(store: PackStore): Promise<string[]> {
  return (await readdir(store.folder).catch(() => [] as string[])).sort();
}

describe('placing a pack', () => {
  it('puts the files and the archive under the hash, and reads the pack back', async () => {
    const store = storeIn('a');
    await mkdir(store.folder, { recursive: true });
    const { file, stage, sha256 } = await staged('one.ordstyle');
    await store.place(stage, file, sha256);
    expect(await names(store)).toEqual([sha256, `${sha256}.ordstyle`]);
    expect(await readFile(store.archiveFile(sha256))).toEqual(await readFile(file));
    expect(store.directory(sha256)).toBe(path.join(store.folder, sha256));
    const pack = await store.load(sha256);
    expect(pack?.manifest.id).toBe('example:combo.pop');
    expect(pack?.sha256).toBe(sha256);
    expect(warnings).toEqual([]);
  });

  it('keeps the first copy when the same archive is placed twice, and undoes only what a call made', async () => {
    const store = storeIn('a');
    await mkdir(store.folder, { recursive: true });
    const first = await staged('one.ordstyle');
    const undoFirst = await store.place(first.stage, first.file, first.sha256);
    const copy = await staged('two.ordstyle');
    expect(copy.sha256).toBe(first.sha256);
    const undoSecond = await store.place(copy.stage, copy.file, copy.sha256);
    // The second call found both there and made nothing: its undo takes nothing away.
    await undoSecond();
    expect(await names(store)).toEqual([first.sha256, `${first.sha256}.ordstyle`]);
    expect((await store.load(first.sha256))?.sha256).toBe(first.sha256);
    // The first call made them: its undo takes them away.
    await undoFirst();
    expect(await names(store)).toEqual([]);
  });

  it('shares nothing between two stores on two folders', async () => {
    const a = storeIn('a');
    const b = storeIn('b');
    await mkdir(a.folder, { recursive: true });
    await mkdir(b.folder, { recursive: true });
    const { file, stage, sha256 } = await staged('one.ordstyle');
    const undo = await a.place(stage, file, sha256);
    expect(await names(b)).toEqual([]);
    expect(await b.load(sha256)).toBeNull();
    expect(b.directory(sha256)).not.toBe(a.directory(sha256));
    // The same pack placed in the other store is its own copy.
    const again = await staged('two.ordstyle');
    await b.place(again.stage, again.file, again.sha256);
    expect((await b.load(sha256))?.sha256).toBe(sha256);
    // Taking it away from one leaves the other.
    await undo();
    expect(await a.load(sha256)).toBeNull();
    expect((await b.load(sha256))?.sha256).toBe(sha256);
  });

  it('leaves nothing when the archive is gone', async () => {
    const store = storeIn('a');
    await mkdir(store.folder, { recursive: true });
    const { file, stage, sha256 } = await staged('one.ordstyle');
    await rm(file);
    await expect(store.place(stage, file, sha256)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await names(store)).toEqual([]);
  });

  it('leaves nothing when the archive is not the one that was checked', async () => {
    const store = storeIn('a');
    await mkdir(store.folder, { recursive: true });
    const { file, stage, sha256 } = await staged('one.ordstyle');
    await writeFile(file, 'changed after it was read');
    await expect(store.place(stage, file, sha256)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(await names(store)).toEqual([]);
  });

  it('refuses a name that is not a hash', () => {
    const store = storeIn('a');
    for (const name of ['', '../x', 'A'.repeat(64), 'a'.repeat(63)]) {
      expect(() => store.directory(name)).toThrow('not a style pack hash');
      expect(() => store.archiveFile(name)).toThrow('not a style pack hash');
    }
  });
});

describe('reading a pack back', () => {
  async function placed(store: PackStore): Promise<string> {
    await mkdir(store.folder, { recursive: true });
    const { file, stage, sha256 } = await staged('one.ordstyle');
    await store.place(stage, file, sha256);
    return sha256;
  }

  it('is null, saying so, for a pack that was never placed', async () => {
    const store = storeIn('a');
    expect(await store.load('c'.repeat(64))).toBeNull();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('could not be read');
  });

  it('is null, saying so, when style.json is not readable', async () => {
    const store = storeIn('a');
    const sha256 = await placed(store);
    await writeFile(path.join(store.directory(sha256), 'style.json'), '{ not json');
    expect(await store.load(sha256)).toBeNull();
    expect(warnings[0]).toContain(`${sha256.slice(0, 12)} could not be read`);
  });

  it('is null, saying so, when the pack no longer passes its checks', async () => {
    const store = storeIn('a');
    const sha256 = await placed(store);
    await writeFile(path.join(store.directory(sha256), 'style.json'), '{}');
    expect(await store.load(sha256)).toBeNull();
    expect(warnings[0]).toContain('is no longer sound');
  });

  it('unpacks the pack again when its folder is gone but its archive is not', async () => {
    const store = storeIn('a');
    const sha256 = await placed(store);
    await rm(store.directory(sha256), { recursive: true });
    expect((await store.load(sha256))?.manifest.id).toBe(exampleManifest('combo-pop').id);
    expect((await stat(path.join(store.directory(sha256), 'style.json'))).isFile()).toBe(true);
    expect(warnings).toEqual([expect.stringContaining('unpacked again')]);
  });

  it('is null when the folder of the pack and its archive are gone', async () => {
    const store = storeIn('a');
    const sha256 = await placed(store);
    await rm(store.directory(sha256), { recursive: true });
    await rm(store.archiveFile(sha256));
    expect(await store.load(sha256)).toBeNull();
  });
});
