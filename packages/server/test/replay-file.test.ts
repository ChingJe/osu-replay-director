/**
 * `readReplayFile` with the file handle observed: how much it reads, and what
 * happens when the file grows between the size check and the read.
 */
import { writeFile } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OrdError } from '../src/errors.ts';
import { readReplayFile } from '../src/import/replay-file.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

/** How the opened handles behave: the size `stat` reports, and the reads made. */
const handles = vi.hoisted(() => ({ reportedSize: null as number | null, reads: 0 }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const open = async (...args: Parameters<typeof actual.open>): Promise<FileHandle> => {
    const handle = await actual.open(...args);
    return new Proxy(handle, {
      get(target, property) {
        if (property === 'stat') {
          return async () => {
            const stats = await target.stat();
            if (handles.reportedSize !== null) stats.size = handles.reportedSize;
            return stats;
          };
        }
        if (property === 'read') {
          return (...readArgs: unknown[]) => {
            handles.reads++;
            return (target.read as (...a: unknown[]) => unknown)(...readArgs);
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  };
  return { ...actual, open, default: { ...actual, open } };
});

let tempRoot: string;
let file: string;
const CONTENT = new Uint8Array(100).fill(7);

beforeEach(async () => {
  tempRoot = await makeTempRoot();
  file = path.join(tempRoot, 'r.osr');
  await writeFile(file, CONTENT);
  handles.reportedSize = null;
  handles.reads = 0;
});

afterEach(async () => {
  await removeTempRoot(tempRoot);
});

async function code(promise: Promise<unknown>): Promise<string> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  if (!(error instanceof OrdError)) throw new Error(`expected an OrdError, got ${String(error)}`);
  return error.code;
}

describe('readReplayFile', () => {
  it('reads a file within the limit', async () => {
    expect(await readReplayFile(file, CONTENT.length)).toEqual(CONTENT);
  });

  it('refuses a file larger than the limit without reading it', async () => {
    expect(await code(readReplayFile(file, CONTENT.length - 1))).toBe('FILE_TOO_LARGE');
    expect(handles.reads).toBe(0);
  });

  it('refuses a file that grew after its size was taken', async () => {
    // The file is 100 bytes, but was 60 when it was opened.
    handles.reportedSize = 60;
    expect(await code(readReplayFile(file, 1000))).toBe('BAD_REQUEST');
  });
});
