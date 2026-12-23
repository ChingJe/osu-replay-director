import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushFile, flushFolder } from '../src/fs/flush-file.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const failures = vi.hoisted(() => ({ codes: [] as string[] }));
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    open: async (...args: Parameters<typeof actual.open>) => {
      const handle = await actual.open(...args);
      const sync = handle.sync.bind(handle);
      handle.sync = async () => {
        const code = failures.codes.shift();
        if (code !== undefined) throw Object.assign(new Error(code), { code });
        await sync();
      };
      return handle;
    },
  };
});

let root: string;
let file: string;
beforeEach(async () => {
  root = await makeTempRoot();
  file = path.join(root, 'a');
  await writeFile(file, 'x');
});
afterEach(() => removeTempRoot(root));

it('tries again while another program looks at the file', async () => {
  failures.codes = ['EBUSY', 'EBUSY'];
  expect(await flushFile(file)).toBe(true);
  expect(failures.codes).toEqual([]);
});

it.each(['EISDIR', 'EINVAL', 'ENOTSUP', 'ENOSYS'])(
  'says that a drive cannot (%s)',
  async (code) => {
    failures.codes = [code];
    expect(await flushFile(file)).toBe(false);
  },
);

it.each(['EIO', 'ENOSPC'])('fails when the disk does (%s)', async (code) => {
  failures.codes = [code];
  await expect(flushFile(file)).rejects.toMatchObject({ code });
});

it.each(['EISDIR', 'EINVAL', 'EPERM', 'EACCES', 'EBADF', 'UNKNOWN'])(
  'says without waiting that a folder cannot be flushed (%s)',
  async (code) => {
    failures.codes = [code, code];
    expect(await flushFolder(root)).toBe(false);
    expect(failures.codes).toEqual([code]);
    failures.codes = [];
  },
);

it('flushes a folder, and fails when the disk does', async () => {
  expect(await flushFolder(root)).toBe(true);
  for (const code of ['EIO', 'ENOSPC']) {
    failures.codes = [code];
    await expect(flushFolder(root)).rejects.toMatchObject({ code });
  }
});
