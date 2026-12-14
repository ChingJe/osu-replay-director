import { link, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isAtomicTemporaryOf, writeFileAtomic } from '../src/fs/atomic-write.ts';
import { listTree, makeTempRoot, removeTempRoot } from './helpers.ts';
import { quietFor } from '../../../test-support/timing.ts';

/**
 * Renames fail with `code` this many times before they go through; `lastFrom` is the last source.
 * With `windowsLike`, a rename takes a few milliseconds and is refused with EPERM while another
 * rename onto the same file (in any case) is under way, as Windows does; `refused` counts those.
 */
const blocked = vi.hoisted(() => ({
  renames: 0,
  failures: 0,
  code: 'EPERM',
  lastFrom: '',
  windowsLike: false,
  refused: 0,
  inFlight: new Set<string>(),
}));

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs/promises')>();
  const rename = (async (...args: Parameters<typeof original.rename>) => {
    blocked.renames++;
    blocked.lastFrom = String(args[0]);
    if (blocked.renames <= blocked.failures) {
      throw Object.assign(new Error('operation not permitted'), { code: blocked.code });
    }
    if (!blocked.windowsLike) return original.rename(...args);
    const target = String(args[1]).toLowerCase();
    if (blocked.inFlight.has(target)) {
      blocked.refused++;
      throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
    }
    blocked.inFlight.add(target);
    try {
      // The rename stays open for a while: no other rename onto this target may start meanwhile,
      // and one that is not kept apart by the queue reaches its rename within this time.
      await quietFor(5);
      return await original.rename(...args);
    } finally {
      blocked.inFlight.delete(target);
    }
  }) as typeof original.rename;
  return { ...original, default: { ...original, rename }, rename };
});

let root: string;
const realPlatform = process.platform;

beforeEach(async () => {
  root = await makeTempRoot();
  blocked.renames = 0;
  blocked.failures = 0;
  blocked.windowsLike = false;
  blocked.refused = 0;
  blocked.inFlight.clear();
});

afterEach(async () => {
  Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true });
  await removeTempRoot(root);
});

function pretendPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
}

describe('writeFileAtomic', () => {
  it('replaces the file, leaving no temporary file', async () => {
    const target = path.join(root, 'index.json');
    await writeFile(target, 'old');
    await writeFileAtomic(target, 'new');
    expect(await readFile(target, 'utf-8')).toBe('new');
    expect(await listTree(root)).toEqual(['index.json']);
  });

  it('puts a new file in place instead of writing into the old one', async () => {
    // A second name for the old file keeps the old contents only when the
    // target is replaced by another file (a rename), not rewritten in place.
    const target = path.join(root, 'index.json');
    await writeFile(target, 'old');
    await link(target, path.join(root, 'old-link'));
    await writeFileAtomic(target, 'new');
    expect(await readFile(target, 'utf-8')).toBe('new');
    expect(await readFile(path.join(root, 'old-link'), 'utf-8')).toBe('old');
  });

  it('lets concurrent writes to one file all succeed', async () => {
    const target = path.join(root, 'index.json');
    const contents = Array.from({ length: 20 }, (_, i) => `write ${i}`);
    await Promise.all(contents.map((data) => writeFileAtomic(target, data)));
    expect(contents).toContain(await readFile(target, 'utf-8'));
    expect(await listTree(root)).toEqual(['index.json']);
  });

  it('writes one file one write at a time, the last call winning, where renames collide', async () => {
    pretendPlatform('win32');
    blocked.windowsLike = true;
    const target = path.join(root, 'index.json');
    const contents = Array.from({ length: 20 }, (_, i) => `write ${i}`);
    await Promise.all(contents.map((data) => writeFileAtomic(target, data)));
    expect(blocked.refused).toBe(0);
    expect(await readFile(target, 'utf-8')).toBe('write 19');
    expect(await listTree(root)).toEqual(['index.json']);
  });

  it('takes names that differ only in case for one file on Windows', async () => {
    pretendPlatform('win32');
    blocked.windowsLike = true;
    // The second spelling is in another folder here (the test runs on any file system), so
    // only the queue, which folds the case, keeps the two renames apart.
    await mkdir(path.join(root, 'Data'));
    await mkdir(path.join(root, 'data'), { recursive: true });
    await Promise.all([
      writeFileAtomic(path.join(root, 'Data', 'index.json'), 'first'),
      writeFileAtomic(path.join(root, 'data', 'INDEX.json'), 'second'),
      writeFileAtomic(path.join(root, 'Data', 'index.json'), 'third'),
    ]);
    expect(blocked.refused).toBe(0);
  });

  it('does not let a failed write block the later writes to its file', async () => {
    pretendPlatform('linux');
    blocked.failures = 1;
    const target = path.join(root, 'index.json');
    const results = await Promise.allSettled([
      writeFileAtomic(target, 'lost'),
      writeFileAtomic(target, 'kept'),
    ]);
    expect(results.map((result) => result.status)).toEqual(['rejected', 'fulfilled']);
    expect(await readFile(target, 'utf-8')).toBe('kept');
  });

  it('removes the temporary file when the rename fails', async () => {
    // A folder that is not empty cannot be replaced by a file.
    const target = path.join(root, 'taken');
    await mkdir(target);
    await writeFile(path.join(target, 'inside'), '');
    await expect(writeFileAtomic(target, 'data')).rejects.toThrow();
    expect(await listTree(root)).toEqual(['taken', 'taken/inside']);
  });

  it.each(['EPERM', 'EACCES', 'EBUSY'])(
    'retries a rename blocked with %s on Windows',
    async (code) => {
      pretendPlatform('win32');
      blocked.code = code;
      blocked.failures = 2;
      const target = path.join(root, 'index.json');
      await writeFileAtomic(target, 'data');
      expect(blocked.renames).toBe(3);
      expect(await readFile(target, 'utf-8')).toBe('data');
    },
  );

  it('asks before every attempt whether it may still replace the file', async () => {
    pretendPlatform('win32');
    const file = path.join(root, 'style.json');
    await writeFile(file, 'old');
    // The target is in use at the first two attempts, and whoever held it saves it meanwhile.
    blocked.failures = 2;
    let asked = 0;
    const write = writeFileAtomic(file, 'new', {
      beforeRename: async () => {
        asked++;
        if (asked === 2) await writeFile(file, 'saved meanwhile');
        if ((await readFile(file, 'utf-8')) !== 'old') throw new Error('changed');
      },
    });
    await expect(write).rejects.toThrow('changed');
    expect(asked).toBe(2);
    expect(await readFile(file, 'utf-8')).toBe('saved meanwhile');
    expect(await listTree(root)).toEqual(['style.json']);
  });

  it('gives up on a blocked rename after a few attempts', async () => {
    pretendPlatform('win32');
    blocked.failures = 100;
    await expect(writeFileAtomic(path.join(root, 'index.json'), 'data')).rejects.toThrow(
      'operation not permitted',
    );
    expect(blocked.renames).toBe(8);
    expect(await listTree(root)).toEqual([]);
  });

  it('does not retry elsewhere, where EPERM is a real error', async () => {
    pretendPlatform('linux');
    blocked.failures = 1;
    await expect(writeFileAtomic(path.join(root, 'index.json'), 'data')).rejects.toThrow();
    expect(blocked.renames).toBe(1);
    expect(await listTree(root)).toEqual([]);
  });
});

describe('isAtomicTemporaryOf', () => {
  it('recognises the temporary files of one target only', () => {
    const id = '0f8b4c1e-5a2d-4e3b-9c7a-1d2e3f4a5b6c';
    expect(isAtomicTemporaryOf(`meta.json.${id}.tmp`, 'meta.json')).toBe(true);
    expect(isAtomicTemporaryOf(`index.json.${id}.tmp`, 'meta.json')).toBe(false);
    expect(isAtomicTemporaryOf(`sub/meta.json.${id}.tmp`, 'meta.json')).toBe(false);
    expect(isAtomicTemporaryOf('meta.json.tmp', 'meta.json')).toBe(false);
    expect(isAtomicTemporaryOf('meta.json', 'meta.json')).toBe(false);
  });

  it('matches the names writeFileAtomic uses', async () => {
    await writeFileAtomic(path.join(root, 'meta.json'), 'x');
    expect(isAtomicTemporaryOf(path.basename(blocked.lastFrom), 'meta.json')).toBe(true);
  });
});
