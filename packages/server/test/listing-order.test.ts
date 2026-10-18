// Directory listings come back in whatever order the file system keeps them
// (often sorted, but not on every file system). Lookups must not depend on it,
// so here every listing is returned in reverse.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { DirectoryListings } from '../src/directory-listings.ts';
import { buildFileIndex } from '../src/library/file-index.ts';
import { isCaseSensitiveDir } from './helpers.ts';

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const readdir = (async (...args: Parameters<typeof actual.readdir>) =>
    ((await actual.readdir(...args)) as unknown[]).reverse()) as typeof actual.readdir;
  return { ...actual, default: { ...actual, readdir }, readdir };
});

let base: string;
let caseSensitive: boolean;

beforeAll(async () => {
  base = await mkdtemp(path.join(os.tmpdir(), 'ord-order-test-'));
  caseSensitive = await isCaseSensitiveDir(base);
  if (caseSensitive) {
    await mkdir(path.join(base, 'dir'));
    for (const name of ['A.png', 'a.png', 'B.png']) await writeFile(path.join(base, name), '');
    for (const name of ['Dir', 'dir']) await writeFile(path.join(base, 'dir', `${name}.txt`), '');
  }
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

it('picks the first case variant in sort order when looking a name up', async (context) => {
  if (!caseSensitive) context.skip('needs a case-sensitive file system');
  expect(await new DirectoryListings().find(base, 'A.PNG')).toBe('A.png');
});

it('indexes the first case variant in sort order', async (context) => {
  if (!caseSensitive) context.skip('needs a case-sensitive file system');
  expect({ ...(await buildFileIndex(base)) }).toEqual({
    'a.png': 'A.png',
    'b.png': 'B.png',
    'dir/dir.txt': 'dir/Dir.txt',
  });
});
