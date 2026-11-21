import { appendFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OrdError } from '../src/errors.ts';
import { readFileWithin } from '../src/model/capped-read.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
beforeEach(async () => {
  root = await makeTempRoot();
});
afterEach(() => removeTempRoot(root));

const tooLarge = () => new OrdError('FILE_TOO_LARGE', 'too large');

describe('readFileWithin', () => {
  it('reads a file of exactly the limit and refuses one byte more', async () => {
    const file = path.join(root, 'a.bin');
    await writeFile(file, Buffer.alloc(100, 7));
    expect((await readFileWithin(file, 100, tooLarge)).length).toBe(100);
    await writeFile(file, Buffer.alloc(101, 7));
    await expect(readFileWithin(file, 100, tooLarge)).rejects.toMatchObject({
      code: 'FILE_TOO_LARGE',
    });
  });

  it('reads an empty file', async () => {
    const file = path.join(root, 'empty');
    await writeFile(file, '');
    expect((await readFileWithin(file, 10, tooLarge)).length).toBe(0);
  });

  it('rejects a file that is not there', async () => {
    await expect(readFileWithin(path.join(root, 'missing'), 10, tooLarge)).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('reads what the file holds, not more', async () => {
    const file = path.join(root, 'b.txt');
    await writeFile(file, 'hello');
    await appendFile(file, ' world');
    expect(Buffer.from(await readFileWithin(file, 50, tooLarge)).toString()).toBe('hello world');
  });
});
