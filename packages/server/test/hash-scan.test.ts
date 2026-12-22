import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { scanHashes, scanHashesIfThere } from '../src/fs/hash-scan.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
});

afterEach(async () => {
  await removeTempRoot(root);
});

const HASH = 'ab'.repeat(32);
const LINK = `link-${'0123456789abcdef'.repeat(2)}`;

it('finds the SHA-256 of a copy and the key of a linked file, wherever they are written', async () => {
  const file = path.join(root, 'project.json');
  await writeFile(
    file,
    JSON.stringify({ media: [{ sha256: HASH }, { sha256: LINK }], options: { file: LINK } }),
  );
  const found = new Set<string>();
  await scanHashes(file, found);
  expect([...found].sort()).toEqual([HASH, LINK].sort());
});

it('finds a key that the reading cuts in two pieces, of either kind', async () => {
  // A stream reads 64 KiB at a time: put each key across the first boundary.
  const first = path.join(root, 'link.json');
  await writeFile(first, `${' '.repeat(65_536 - 17)}${LINK}${' '.repeat(100)}`);
  const second = path.join(root, 'hash.json');
  await writeFile(second, `${' '.repeat(65_536 - 30)}${HASH}${' '.repeat(100)}`);
  const found = new Set<string>();
  await scanHashes(first, found);
  await scanHashes(second, found);
  expect([...found].sort()).toEqual([HASH, LINK].sort());
});

it('finds nothing in a file that is gone, when asked to be easy about it', async () => {
  const found = new Set<string>();
  await scanHashesIfThere(path.join(root, 'gone.json'), found, async () => {});
  expect(found.size).toBe(0);
});
