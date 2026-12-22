import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appendResult, writeResult } from './shots.ts';

let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(path.join(os.tmpdir(), 'ord-results-'));
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe('what a test leaves in the results', () => {
  it('is written where no folder is yet', async () => {
    const file = path.join(folder, 'sets', 'a.txt');
    expect(await writeResult(file, 'one')).toBe(file);
    expect(await readFile(file, 'utf8')).toBe('one');
  });

  it('is added to a file where no folder is yet, line after line', async () => {
    const file = path.join(folder, 'notes', 'differences.txt');
    await appendResult(file, 'first');
    await appendResult(file, 'second');
    expect(await readFile(file, 'utf8')).toBe('first\nsecond\n');
  });
});
