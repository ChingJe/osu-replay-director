/** What a save reads of a project file that only this computer writes: its first line, once. */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ProjectMeta } from '@ord/core';
import { ProjectStore } from '../src/projects/store.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const counted = vi.hoisted(() => ({ opens: 0, bytesRead: 0, looks: 0, temporaryOpens: 0 }));

vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  const isProject = (file: unknown): boolean => String(file).endsWith('.json');
  return {
    ...actual,
    stat: async (file: string) => {
      if (isProject(file)) counted.looks++;
      return actual.stat(file);
    },
    readFile: async (file: string, options?: BufferEncoding) => {
      const text = await actual.readFile(file, options ?? null);
      if (isProject(file)) counted.bytesRead += text.length;
      return text;
    },
    open: async (file: string, flags?: string) => {
      const handle = await actual.open(file, flags);
      if (String(file).endsWith('.tmp')) counted.temporaryOpens++;
      if (!isProject(file)) return handle;
      counted.opens++;
      const read = handle.read.bind(handle) as (
        ...args: unknown[]
      ) => Promise<{ bytesRead: number }>;
      return Object.assign(handle, {
        read: async (...args: unknown[]) => {
          const done = await read(...args);
          counted.bytesRead += done.bytesRead;
          return done;
        },
      });
    },
  };
});

const ID = 'aaaaaaaaaaaa';
const META: ProjectMeta = {
  name: 'Final cut',
  plays: [{ kind: 'replay', hash: 'a'.repeat(32) }],
  title: 'Artist - Song [Hard]',
  subtitle: 'Replay by Someone',
  beatmapMd5: null,
  durationMs: 1000,
  mediaCount: 0,
  createdAt: 1,
};

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
  await mkdir(path.join(root, 'library'));
});
afterEach(() => removeTempRoot(root));

it.each([
  ['an edit', false],
  ['a measure', true],
])('reads one first line and looks again only at the open files, for %s', async (_, keepTime) => {
  const store = new ProjectStore(
    () => path.join(root, 'library', 'projects'),
    () => {},
  );
  const big = { text: 'x'.repeat(1024 * 1024) };
  await store.save(ID, META, big, true);
  expect(await store.get(ID)).toMatchObject({ status: 'ok' });
  for (let n = 0; n < 5; n++) {
    Object.assign(counted, { opens: 0, bytesRead: 0, looks: 0, temporaryOpens: 0 });
    await store.save(ID, META, { ...big, n }, false, keepTime);
    // Opened to check it, and again right before it is replaced; the new file is looked at open.
    expect(counted).toEqual({ opens: 2, bytesRead: 16 * 1024, looks: 0, temporaryOpens: 1 });
  }
  await store.rename(ID, 'Renamed');
  counted.bytesRead = 0;
  await store.save(ID, META, big, false, keepTime);
  expect(counted.bytesRead).toBe(16 * 1024);
});
