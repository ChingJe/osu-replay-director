/** The names of the media files survive a `names.json` that cannot be read. */
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { solidPng } from '../../../test-support/images.ts';
import { AssetLibrary } from '../src/assets/asset-library.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

/** Stands for a program that holds a file: reading it fails while `error` gives one. */
const held = vi.hoisted(() => ({ error: null as ((file: string) => Error | undefined) | null }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const read = (async (file: Parameters<typeof actual.readFile>[0], ...rest: unknown[]) => {
    const error = held.error?.(String(file));
    if (error) throw error;
    return (actual.readFile as (...args: unknown[]) => unknown)(file, ...rest);
  }) as typeof actual.readFile;
  return { ...actual, default: { ...actual, readFile: read }, readFile: read };
});

let root: string;
let folder: string;
let library: AssetLibrary;
let warnings: string[];

beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'assets');
  await mkdir(folder);
  warnings = [];
  library = new AssetLibrary({
    folder: () => folder,
    inUse: async () => [],
    warn: (message) => warnings.push(message),
  });
  await add('logo.png', 1);
});
afterEach(async () => {
  held.error = null;
  await removeTempRoot(root);
});

async function add(name: string, colour: number): Promise<unknown> {
  const file = path.join(root, name);
  await writeFile(file, solidPng(4, 4, [colour, 2, 3, 255]));
  return library.addFile(file, ['png']);
}

function failing(code: string, times = Number.POSITIVE_INFINITY): () => number {
  let calls = 0;
  held.error = (file) =>
    path.basename(file) === 'names.json' && calls++ < times
      ? Object.assign(new Error(code), { code, syscall: 'open' })
      : undefined;
  return () => calls;
}

const names = async () => (await library.list()).map((asset) => asset.name);

it('waits for a program that holds the file for a moment', async () => {
  const calls = failing('EBUSY', 2);
  await add('second.png', 9);
  expect(calls()).toBeGreaterThan(2);
  expect(await names()).toEqual(['logo.png', 'second.png']);
});

it.each([
  ['EBUSY', 'IN_USE'],
  ['EACCES', process.platform === 'win32' ? 'IN_USE' : 'WRITE_FAILED'],
])('changes no name while the file cannot be read (%s)', async (code, refusal) => {
  failing(code);
  await expect(add('second.png', 9)).rejects.toMatchObject({ code: refusal });
  held.error = null;
  expect(await names()).toContain('logo.png');
  // Added again, the file is named.
  await add('second.png', 9);
  expect(await names()).toEqual(['logo.png', 'second.png']);
});

it('keeps a damaged file beside the new one', async () => {
  const file = path.join(folder, 'names.json');
  await writeFile(file, '{ "half');
  await add('second.png', 9);
  expect(await readFile(`${file}.damaged`, 'utf8')).toBe('{ "half');
  expect(await names()).toContain('second.png');
  expect(warnings.join()).toContain('names.json.damaged');
  expect(await readdir(folder)).toHaveLength(4);
});
