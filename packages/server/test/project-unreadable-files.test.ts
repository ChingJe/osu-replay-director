/** A project file that cannot be read, as one still being synced is, stays where it is as it is. */
import {
  closeSync,
  ftruncateSync,
  openSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { ProjectMeta } from '@ord/core';
import { ProjectStore } from '../src/projects/store.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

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
let projects: string;
let file: string;
let store: ProjectStore;
let whole: Buffer;

beforeEach(async () => {
  root = await makeTempRoot();
  projects = path.join(root, 'library', 'projects');
  file = path.join(projects, `${ID}.json`);
  await mkdir(path.join(root, 'library'));
  store = new ProjectStore(
    () => projects,
    () => {},
  );
  await store.save(ID, META, { n: 0, text: 'x'.repeat(200) }, true);
  whole = readFileSync(file);
});
afterEach(() => removeTempRoot(root));

const UNREADABLE: [string, () => Buffer][] = [
  ['cut short', () => whole.subarray(0, Math.floor(whole.length * 0.6))],
  // Some sync programs make the file at its full size first and fill it in later.
  [
    'ending in zero bytes',
    () => Buffer.concat([whole.subarray(0, 120), Buffer.alloc(whole.length - 120)]),
  ],
  ['not JSON at all', () => Buffer.from('not a project\n')],
];

it.each(UNREADABLE)('is left byte for byte where it is when it is %s', async (_, bytesOf) => {
  const bytes = bytesOf();
  writeFileSync(file, bytes);
  for (const peek of [false, true]) {
    expect(await store.get(ID, peek)).toEqual({ status: 'damaged' });
    expect(readdirSync(projects)).toEqual([`${ID}.json`]);
    expect(readFileSync(file).equals(bytes)).toBe(true);
  }
});

it.each(UNREADABLE)('opens as it was once it is whole again after being %s', async (_, bytesOf) => {
  writeFileSync(file, bytesOf());
  // The program that syncs the file goes on writing to the file it has open.
  const syncing = openSync(file, 'r+');
  try {
    expect(await store.get(ID)).toEqual({ status: 'damaged' });
    writeSync(syncing, whole, 0, whole.length, 0);
    ftruncateSync(syncing, whole.length);
  } finally {
    closeSync(syncing);
  }
  expect(await store.get(ID)).toMatchObject({ status: 'ok', project: { n: 0 } });
  await store.save(ID, META, { n: 1 }, false);
  expect(await store.get(ID)).toMatchObject({ status: 'ok', project: { n: 1 } });
  expect(readdirSync(projects)).toEqual([`${ID}.json`]);
});
