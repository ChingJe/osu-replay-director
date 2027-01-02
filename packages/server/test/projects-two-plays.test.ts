import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ProjectMeta, ProjectPlay } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ProjectStore } from '../src/projects/store.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const ID = 'aaaaaaaaaaaa';
const FIRST: ProjectPlay = { kind: 'replay', hash: 'a'.repeat(32) };
const SECOND: ProjectPlay = { kind: 'replay', hash: 'b'.repeat(32) };
const meta = (...plays: ProjectPlay[]): ProjectMeta => ({
  name: 'Both',
  plays,
  ...(plays.length > 1 ? { players: plays.map((_, index) => `Player ${index + 1}`) } : {}),
  title: 'Made Up - Song [Hard]',
  subtitle: 'Replay by Someone',
  beatmapMd5: null,
  durationMs: 1000,
  mediaCount: 0,
  createdAt: 1,
});
const ALONE = { timeline: { clockRate: 1 } };
const BOTH = {
  timeline: {
    clockRate: 1,
    others: [{ play: 2, replay: SECOND, playExtent: { start: 0, end: 1000 } }],
  },
};

let root: string;
let store: ProjectStore;
const warnings: string[] = [];

beforeEach(async () => {
  warnings.length = 0;
  root = await makeTempRoot();
  await mkdir(path.join(root, 'library'));
  store = newStore();
});
afterEach(() => removeTempRoot(root));

const folder = () => path.join(root, 'library', 'projects');
const fileOf = (id = ID) => path.join(folder(), `${id}.json`);
const newStore = () => new ProjectStore(folder, (message) => void warnings.push(message));
const written = async (id = ID) =>
  JSON.parse(await readFile(fileOf(id), 'utf-8')) as { version: number; meta: ProjectMeta };

describe('a project with a second play', () => {
  it('is a file of version 3 that names both, the first play first', async () => {
    await store.save(ID, meta(FIRST, SECOND), BOTH, true);
    expect(await written()).toMatchObject({ version: 3, meta: { plays: [FIRST, SECOND] } });
    expect(await store.get(ID)).toMatchObject({
      status: 'ok',
      version: 3,
      project: BOTH,
      meta: { plays: [FIRST, SECOND] },
    });
    expect((await newStore().list())[0]).toMatchObject({ meta: { plays: [FIRST, SECOND] } });
  });

  it('is version 2 again, naming one, once the second play is gone, and 3 when it is back', async () => {
    await store.save(ID, meta(FIRST), ALONE, true);
    const alone = await readFile(fileOf(), 'utf-8');
    await store.save(ID, meta(FIRST, SECOND), BOTH, false);
    expect(await written()).toMatchObject({ version: 3, meta: { plays: [FIRST, SECOND] } });
    await store.save(ID, meta(FIRST), ALONE, false);
    expect(await readFile(fileOf(), 'utf-8')).toBe(alone);
    await store.save(ID, meta(FIRST, SECOND), BOTH, false);
    expect(await written()).toMatchObject({ version: 3 });
  });

  it('keeps the first play the file has, and its version through a rename and a copy', async () => {
    await store.save(ID, meta(FIRST, SECOND), BOTH, true);
    const third: ProjectPlay = { kind: 'replay', hash: 'c'.repeat(32) };
    await store.save(ID, meta(third, SECOND), BOTH, false);
    expect(await written()).toMatchObject({ meta: { plays: [FIRST, SECOND] } });
    await store.rename(ID, 'Renamed');
    expect(await written()).toMatchObject({ version: 3, meta: { name: 'Renamed' } });
    const copy = await store.duplicate(ID, 'Copy', 'cccccccccccc');
    expect(await written(copy.id)).toMatchObject({
      version: 3,
      meta: { name: 'Copy', plays: [FIRST, SECOND] },
    });
    expect(await store.get(copy.id)).toMatchObject({ status: 'ok', project: BOTH });
  });

  it('takes its name among the versions of the first play', async () => {
    await store.save(ID, meta(FIRST), ALONE, true);
    await expect(store.save('bbbbbbbbbbbb', meta(FIRST, SECOND), BOTH, true)).rejects.toMatchObject(
      { code: 'CONFLICT' },
    );
    await store.save('cccccccccccc', meta(SECOND, FIRST), of(FIRST), true);
  });

  it.each([
    ['a meta that lists the second play the time line lacks', meta(FIRST, SECOND), ALONE],
    ['a time line whose second play the meta lacks', meta(FIRST), BOTH],
    [
      'another second play in each',
      meta(FIRST, SECOND),
      of({ kind: 'replay', hash: 'c'.repeat(32) }),
    ],
    ['the same replay twice', meta(FIRST), of(FIRST)],
  ])('is not written with %s', async (_, described, project) => {
    await expect(store.save(ID, described, project, true)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect(await readdir(folder()).catch(() => [])).toEqual([]);
  });

  it.each([
    ['version 2', (text: string) => text.replace('"version":3', '"version":2')],
    [
      'one play in the first line',
      (text: string) => text.replace(`,${JSON.stringify(SECOND)}`, ''),
    ],
    [
      'another replay in the time line',
      (text: string) =>
        text.replace(/("others":.*?)b{32}/, (_all, before: string) => before + 'c'.repeat(32)),
    ],
    ['no second play in the time line', (text: string) => text.replace(/,"others":\[.*?\]/, '')],
  ])('is told with its reason and left as it is when the file has %s', async (_, change) => {
    await store.save(ID, meta(FIRST, SECOND), BOTH, true);
    const text = await readFile(fileOf(), 'utf-8');
    const changed = change(text);
    expect(changed).not.toBe(text);
    await writeFile(fileOf(), changed);
    expect(await newStore().get(ID)).toEqual({ status: 'damaged' });
    expect(await readFile(fileOf(), 'utf-8')).toBe(changed);
    expect(warnings).toHaveLength(1);
  });
});

function of(replay: ProjectPlay) {
  return { timeline: { others: [{ play: 2, replay, playExtent: { start: 0, end: 1000 } }] } };
}
