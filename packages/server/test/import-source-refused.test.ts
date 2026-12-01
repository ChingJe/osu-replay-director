import { chmod, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeTempRoot, openTestLibrary, removeTempRoot } from './helpers.ts';

let root: string;
beforeEach(async () => {
  root = await makeTempRoot();
});
afterEach(async () => {
  await chmod(path.join(root, 'closed'), 0o755).catch(() => {});
  await removeTempRoot(root);
});

// A folder's permission bits mean nothing on Windows, and the superuser ignores them.
const posixIt = process.platform === 'win32' || process.getuid?.() === 0 ? it.skip : it;

describe('importing a file that may not be looked at', () => {
  posixIt('words the refusal like every other file system failure', async () => {
    const { library } = await openTestLibrary(path.join(root, 'library'));
    const closed = path.join(root, 'closed');
    await mkdir(closed);
    const file = path.join(closed, 'play.osr');
    await writeFile(file, 'x');
    await chmod(closed, 0o000);
    const [result] = await library.importPaths([file]);
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: 'WRITE_FAILED',
        message: 'A file could not be read (permission denied); nothing was imported.',
      },
    });
  });
});
