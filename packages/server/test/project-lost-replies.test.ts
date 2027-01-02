/** A new version or copy whose write is told as failed though it was done, tried again under its id. */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ProjectMeta } from '@ord/core';
import { ProjectStore } from '../src/projects/store.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const injected = vi.hoisted(() => ({
  lostRenames: 0,
  /** Whether the folder cannot be listed once a project file is put in place, as when a drive drops. */
  dropAfterRename: false,
  dropped: false,
}));

// The rename that puts a project file in place is done, and its answer is an I/O error, as a
// network drive answers when the connection drops before the reply.
vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  return {
    ...actual,
    readdir: ((...args: Parameters<typeof actual.readdir>) =>
      injected.dropped
        ? Promise.reject(Object.assign(new Error('EIO: i/o error, scandir'), { code: 'EIO' }))
        : actual.readdir(...args)) as typeof actual.readdir,
    rename: async (from: string, to: string) => {
      await actual.rename(from, to);
      if (to.endsWith('.json') && injected.dropAfterRename) injected.dropped = true;
      if (to.endsWith('.json') && injected.lostRenames > 0) {
        injected.lostRenames--;
        throw Object.assign(new Error('EIO: i/o error, rename'), { code: 'EIO' });
      }
    },
  };
});

const ID = 'aaaaaaaaaaaa';
const COPY = 'bbbbbbbbbbbb';
const OTHER = 'cccccccccccc';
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
let projects: string;
let store: ProjectStore;

beforeEach(async () => {
  root = await makeTempRoot();
  projects = path.join(root, 'library', 'projects');
  await mkdir(path.join(root, 'library'));
  injected.lostRenames = 0;
  injected.dropAfterRename = false;
  injected.dropped = false;
  store = new ProjectStore(
    () => projects,
    () => {},
  );
  await store.save(ID, META, { n: 0 }, true);
});
afterEach(() => removeTempRoot(root));

const projectFiles = (): string[] =>
  readdirSync(projects)
    .filter((name) => !name.endsWith('.tmp'))
    .sort();
const names = async (): Promise<(string | undefined)[]> =>
  (await store.list()).map((entry) => entry.meta?.name).sort();

it('makes one copy when a copy told as failed is asked for again under its id', async () => {
  injected.lostRenames = 1;
  await expect(store.duplicate(ID, 'Final cut 2', COPY)).rejects.toThrow();
  expect(await names()).toEqual(['Final cut', 'Final cut 2']);
  await expect(store.duplicate(ID, 'Final cut 2', COPY)).resolves.toMatchObject({ id: COPY });
  expect(projectFiles()).toEqual([`${ID}.json`, `${COPY}.json`]);
});

it('gives a copy told as failed the name it is asked for again with', async () => {
  injected.lostRenames = 1;
  await expect(store.duplicate(ID, 'Final cut 2', COPY)).rejects.toThrow();
  await expect(store.duplicate(ID, 'Second cut', COPY)).resolves.toMatchObject({
    id: COPY,
    meta: { name: 'Second cut' },
  });
  expect(projectFiles()).toEqual([`${ID}.json`, `${COPY}.json`]);
  expect(await names()).toEqual(['Final cut', 'Second cut']);
});

it('makes one copy when a copy written is asked for again after the folder could not be listed', async () => {
  injected.dropAfterRename = true;
  await expect(store.duplicate(ID, 'Final cut 2', COPY)).rejects.toThrow();
  injected.dropAfterRename = false;
  injected.dropped = false;
  await expect(store.duplicate(ID, 'Second cut', COPY)).resolves.toMatchObject({
    id: COPY,
    meta: { name: 'Second cut' },
  });
  expect(projectFiles()).toEqual([`${ID}.json`, `${COPY}.json`]);
});

it('gives a new version told as failed the name it is saved as again with', async () => {
  injected.lostRenames = 1;
  await expect(
    store.save(COPY, { ...META, name: 'Final cut 2' }, { n: 1 }, true),
  ).rejects.toThrow();
  await store.save(COPY, { ...META, name: 'Second cut' }, { n: 1 }, true);
  expect(projectFiles()).toEqual([`${ID}.json`, `${COPY}.json`]);
  expect(await names()).toEqual(['Final cut', 'Second cut']);
});

it.each([
  ['saved here', () => store.save(OTHER, { ...META, name: 'Other cut' }, { n: 2 }, true)],
  [
    'made elsewhere',
    () => {
      const saved = readFileSync(path.join(projects, `${ID}.json`), 'utf-8');
      writeFileSync(path.join(projects, `${OTHER}.json`), saved.replaceAll(ID, OTHER));
    },
  ],
])(
  'copies nothing into an id that a project %s has, and leaves its file as it is',
  async (_, make) => {
    await make();
    const file = path.join(projects, `${OTHER}.json`);
    const before = readFileSync(file);
    await expect(store.duplicate(ID, 'Third cut', OTHER)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(readFileSync(file).equals(before)).toBe(true);
    expect(projectFiles()).toEqual([`${ID}.json`, `${OTHER}.json`]);
  },
);

it('copies nothing into the id of the project copied', async () => {
  const before = readFileSync(path.join(projects, `${ID}.json`));
  await expect(store.duplicate(ID, 'Third cut', ID)).rejects.toMatchObject({
    code: 'BAD_REQUEST',
  });
  expect(readFileSync(path.join(projects, `${ID}.json`)).equals(before)).toBe(true);
});
