import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { saveCapture } from '../src/files/capture-files.ts';

let root = '';
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-capture-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('saveCapture', () => {
  it('writes the files into a new folder under the logs folder', async () => {
    const folder = await saveCapture(
      root,
      [
        { name: 'a.txt', data: new TextEncoder().encode('hello') },
        { name: 'b.bin', data: new Uint8Array([1, 2, 3]).buffer },
      ],
      new Date('2026-11-27T01:02:03.456Z'),
    );
    expect(folder).toBe(path.join(root, 'audio-captures', '2026-11-27T01-02-03-456Z'));
    expect((await readdir(folder)).sort()).toEqual(['a.txt', 'b.bin']);
    expect(await readFile(path.join(folder, 'a.txt'), 'utf8')).toBe('hello');
    expect([...(await readFile(path.join(folder, 'b.bin')))]).toEqual([1, 2, 3]);
  });

  it('never writes outside the folder, whatever the name says', async () => {
    const folder = await saveCapture(root, [
      { name: '../../escape.txt', data: new Uint8Array([1]) },
    ]);
    expect(await readdir(folder)).toEqual(['escape.txt']);
  });

  it('keeps two captures of the same millisecond apart', async () => {
    const now = new Date('2026-11-27T01:02:03.456Z');
    const first = await saveCapture(root, [{ name: 'a.txt', data: new Uint8Array([1]) }], now);
    const second = await saveCapture(root, [{ name: 'a.txt', data: new Uint8Array([2]) }], now);
    expect(second).not.toBe(first);
    expect([...(await readFile(path.join(first, 'a.txt')))]).toEqual([1]);
    expect([...(await readFile(path.join(second, 'a.txt')))]).toEqual([2]);
  });
});
