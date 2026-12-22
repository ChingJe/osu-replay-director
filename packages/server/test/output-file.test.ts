import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OutputFile, UnnamedVideoError } from '../src/export/output-file.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

/** The files opened for writing (`r+`), whether each was closed, and a wait before opening. */
const opened = vi.hoisted(() => ({
  handles: [] as Array<{ closed: boolean }>,
  wait: null as Promise<void> | null,
  /** The error every rename fails with; null when they work. */
  renameError: null as Error | null,
}));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const open: typeof actual.open = async (file, flags, mode) => {
    if (flags !== 'r+') return actual.open(file, flags, mode);
    if (opened.wait) await opened.wait;
    const handle = await actual.open(file, flags, mode);
    const record = { closed: false };
    opened.handles.push(record);
    const close = handle.close.bind(handle);
    handle.close = async () => {
      record.closed = true;
      await close();
    };
    return handle;
  };
  const rename: typeof actual.rename = async (from, to) => {
    if (opened.renameError) throw opened.renameError;
    await actual.rename(from, to);
  };
  return { ...actual, open, rename, default: { ...actual, open, rename } };
});

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
  opened.handles = [];
  opened.wait = null;
  opened.renameError = null;
});

afterEach(async () => {
  await removeTempRoot(root);
});

const sorted = async (folder: string) => (await readdir(folder)).sort();

describe('OutputFile', () => {
  it('writes a .part file and renames it when finished', async () => {
    const folder = path.join(root, 'videos', 'nested');
    const file = await OutputFile.create(folder, 'title');
    expect(file.fileName).toBe('title.mp4');
    expect(file.partPath).toBe(path.join(folder, 'title.mp4.part'));
    expect(await sorted(folder)).toEqual(['title.mp4.part']);

    await file.writeAt(0, new Uint8Array([1, 2, 3, 4]));
    // The muxer goes back to patch a size.
    await file.writeAt(1, new Uint8Array([9, 9]));
    await file.writeAt(6, new Uint8Array([7]));
    expect(await file.finish()).toBe(7);
    expect(await sorted(folder)).toEqual(['title.mp4']);
    expect([...(await readFile(path.join(folder, 'title.mp4')))]).toEqual([1, 9, 9, 4, 0, 0, 7]);
  });

  it('empties what was written when it restarts, so that nothing of the old attempt stays', async () => {
    const folder = path.join(root, 'videos');
    const file = await OutputFile.create(folder, 'title');
    // Nothing written yet: nothing to empty, and no file is opened for it.
    await file.restart();
    expect(opened.handles).toHaveLength(0);
    await file.writeAt(0, new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]));
    await file.restart();
    await file.writeAt(0, new Uint8Array([9, 9]));
    expect(await file.finish()).toBe(2);
    expect([...(await readFile(path.join(folder, 'title.mp4')))]).toEqual([9, 9]);
    expect(opened.handles).toHaveLength(1);
    await expect(file.restart()).rejects.toThrow('closed');
  });

  it('numbers the name when the video or its .part exists', async () => {
    await writeFile(path.join(root, 'title.mp4'), 'old');
    await writeFile(path.join(root, 'title (2).mp4.part'), 'unfinished');
    const file = await OutputFile.create(root, 'title');
    expect(file.fileName).toBe('title (3).mp4');
    expect(await readFile(path.join(root, 'title.mp4'), 'utf8')).toBe('old');
  });

  it('never gives two exports started together the same name', async () => {
    const files = await Promise.all(
      Array.from({ length: 6 }, () => OutputFile.create(root, 'same')),
    );
    const names = files.map((file) => file.fileName).sort();
    expect(new Set(names).size).toBe(6);
    expect(names).toContain('same.mp4');
    expect(names).toContain('same (6).mp4');
  });

  it('takes the next free name when the final name appeared meanwhile', async () => {
    const file = await OutputFile.create(root, 'clip');
    await file.writeAt(0, new Uint8Array([5]));
    await writeFile(path.join(root, 'clip.mp4'), 'the user’s own');
    expect(await file.finish()).toBe(1);
    expect(file.fileName).toBe('clip (2).mp4');
    expect(await sorted(root)).toEqual(['clip (2).mp4', 'clip.mp4']);
    expect(await readFile(path.join(root, 'clip.mp4'), 'utf8')).toBe('the user’s own');
  });

  it('keeps a complete video that cannot be renamed, and says where it is', async () => {
    const file = await OutputFile.create(root, 'clip');
    await file.writeAt(0, new Uint8Array([5]));
    // The name was taken meanwhile: the video is still in the .part file of the first name.
    await writeFile(path.join(root, 'clip.mp4'), 'the user’s own');
    opened.renameError = Object.assign(new Error('refused'), { code: 'EIO' });
    const part = path.join(root, 'clip.mp4.part');
    const error = await file.finish().catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(UnnamedVideoError);
    expect((error as Error).message).toContain('"clip (2).mp4"');
    expect((error as Error).message).toContain('as "clip.mp4.part"');
    expect((error as UnnamedVideoError).bytes).toBe(1);
    expect(file.partPath).toBe(part);
    expect(await sorted(root)).toEqual(['clip.mp4', 'clip.mp4.part']);
    expect([...(await readFile(part))]).toEqual([5]);
    // Given up after all, the file that was written goes.
    await file.abort();
    expect(await sorted(root)).toEqual(['clip.mp4']);
  });

  it('keeps a file ffmpeg wrote to the .part path', async () => {
    const file = await OutputFile.create(root, 'ff');
    await writeFile(file.partPath, 'encoded by ffmpeg');
    expect(await file.finish()).toBe('encoded by ffmpeg'.length);
    expect(await readFile(path.join(root, 'ff.mp4'), 'utf8')).toBe('encoded by ffmpeg');
  });

  it('deletes the .part file when aborted, more than once if need be', async () => {
    const file = await OutputFile.create(root, 'gone');
    await file.writeAt(0, new Uint8Array(10));
    await file.abort();
    await file.abort();
    expect(await sorted(root)).toEqual([]);
    await expect(file.writeAt(0, new Uint8Array(1))).rejects.toThrow();
    await expect(file.finish()).rejects.toThrow();
  });

  it('opens the .part file once for writes made together, and closes it', async () => {
    const file = await OutputFile.create(root, 'together');
    await Promise.all([
      file.writeAt(0, new Uint8Array([1, 2])),
      file.writeAt(2, new Uint8Array([3])),
      file.writeAt(3, new Uint8Array([4])),
    ]);
    expect(opened.handles).toHaveLength(1);
    expect(await file.finish()).toBe(4);
    expect(opened.handles).toEqual([{ closed: true }]);
    expect([...(await readFile(path.join(root, 'together.mp4')))]).toEqual([1, 2, 3, 4]);
  });

  it('closes a file still opening when aborted', async () => {
    let release = () => {};
    opened.wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    const file = await OutputFile.create(root, 'early');
    const write = file.writeAt(0, new Uint8Array(4)).then(
      () => null,
      (error: unknown) => error,
    );
    const aborted = file.abort();
    release();
    await aborted;
    expect(await write).toBeInstanceOf(Error);
    expect(opened.handles).toEqual([{ closed: true }]);
    expect(await sorted(root)).toEqual([]);
  });
});
