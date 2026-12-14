/**
 * Putting a version back while another program (a virus scanner, the file manager) holds a file
 * or a folder open for a moment: the rename, the removal and the folder are tried again, and a
 * file saved to between two tries is not removed.
 */
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { snapshotLookFiles, writeLookInto } from '../src/style-folders/write-version.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

/** How often each call still fails as held open, and what happens meanwhile. */
const held = vi.hoisted(() => ({
  left: { rm: 0, rmdir: 0, rename: 0 },
  meanwhile: null as (() => Promise<void>) | null,
}));

vi.mock('node:fs/promises', async (load) => {
  const actual = await load<typeof import('node:fs/promises')>();
  const busy = async (call: 'rm' | 'rmdir' | 'rename'): Promise<void> => {
    if (held.left[call] === 0) return;
    held.left[call]--;
    await held.meanwhile?.();
    throw Object.assign(new Error('held open'), { code: 'EBUSY' });
  };
  return {
    ...actual,
    rm: async (...args: Parameters<typeof actual.rm>) => {
      await busy('rm');
      return actual.rm(...args);
    },
    rmdir: async (...args: Parameters<typeof actual.rmdir>) => {
      await busy('rmdir');
      return actual.rmdir(...args);
    },
    rename: async (...args: Parameters<typeof actual.rename>) => {
      await busy('rename');
      return actual.rename(...args);
    },
  };
});

let root: string;
let folder: string;
beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'mine');
  const put = async (name: string, text: string): Promise<void> => {
    await mkdir(path.dirname(path.join(folder, name)), { recursive: true });
    await writeFile(path.join(folder, name), text);
  };
  await put('layout.json', 'one');
  await put('styles/combo/style.json', 'combo one');
  await put('styles/combo/images/Glow.png', 'a picture');
  await put('styles/pp/style.json', 'pp one');
});
afterEach(async () => {
  held.left = { rm: 0, rmdir: 0, rename: 0 };
  held.meanwhile = null;
  await removeTempRoot(root);
});

const version = {
  places: new Map([
    [
      'styles/combo',
      new Map<string, Uint8Array>([
        ['style.json', Buffer.from('combo two')],
        ['images/glow.png', Buffer.from('a picture')],
      ]),
    ],
  ]),
  layout: Buffer.from('two'),
};

describe('a file or a folder that is held open for a moment', () => {
  it('is renamed and removed when it is let go', async () => {
    const seen = await snapshotLookFiles(folder, true);
    held.left = { rm: 2, rmdir: 2, rename: 2 };
    expect(await writeLookInto(folder, version, seen, { caseInsensitive: true })).toEqual({
      status: 'written',
    });
    expect(held.left).toEqual({ rm: 0, rmdir: 0, rename: 0 });
    expect(await readdir(path.join(folder, 'styles'))).toEqual(['combo']);
    expect(await readdir(path.join(folder, 'styles', 'combo', 'images'))).toEqual(['glow.png']);
    expect(await readFile(path.join(folder, 'layout.json'), 'utf-8')).toBe('two');
  });

  it('is not removed when it was saved to between two tries', async () => {
    const file = path.join(folder, 'styles', 'pp', 'style.json');
    const seen = await snapshotLookFiles(folder, true);
    held.left = { rm: 1, rmdir: 0, rename: 0 };
    held.meanwhile = () => writeFile(file, 'saved meanwhile');
    const outcome = await writeLookInto(folder, version, seen, { caseInsensitive: true });
    expect(outcome).toEqual({ status: 'changed', file: 'styles/pp/style.json' });
    expect(await readFile(file, 'utf-8')).toBe('saved meanwhile');
    expect((await stat(file)).isFile()).toBe(true);
  });
});
