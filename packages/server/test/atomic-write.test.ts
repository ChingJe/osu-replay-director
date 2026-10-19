import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeFileAtomic } from '../src/atomic-write.ts';
import { listTree, makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
});

afterEach(async () => {
  await removeTempRoot(root);
});

describe('writeFileAtomic', () => {
  it('replaces the file, leaving no temporary file', async () => {
    const target = path.join(root, 'index.json');
    await writeFile(target, 'old');
    await writeFileAtomic(target, 'new');
    expect(await readFile(target, 'utf-8')).toBe('new');
    expect(await listTree(root)).toEqual(['index.json']);
  });

  it('removes the temporary file when the rename fails', async () => {
    // A folder that is not empty cannot be replaced by a file.
    const target = path.join(root, 'taken');
    await mkdir(target);
    await writeFile(path.join(target, 'inside'), '');
    await expect(writeFileAtomic(target, 'data')).rejects.toThrow();
    expect(await listTree(root)).toEqual(['taken', 'taken/inside']);
  });
});
