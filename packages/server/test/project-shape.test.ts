import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ProjectMeta } from '@ord/core';
import { ProjectStore } from '../src/projects/store.ts';

const ID = 'aaaaaaaaaaaa';
const META: ProjectMeta = {
  name: 'Song',
  plays: [{ kind: 'auto', md5: 'b'.repeat(32) }],
  title: 'Artist - Song [Hard]',
  subtitle: 'Auto',
  beatmapMd5: null,
  durationMs: 1000,
  mediaCount: 0,
  createdAt: 1000,
};
const WIDE = { timeline: { video: [] } };
const TALL = { timeline: { video: [], shape: 'vertical' } };

let library: string;
let store: ProjectStore;
const fileOf = (id: string): string => path.join(library, 'projects', `${id}.json`);
const headerOf = async (id: string): Promise<string> =>
  (await readFile(fileOf(id), 'utf8')).split('\n')[0]!;
const shapeListed = async (id: string): Promise<string | undefined> =>
  (await store.list()).find((entry) => entry.id === id)!.shape;
/** A file whose first line says `shape`, whatever its time line says. */
async function writeWith(header: Record<string, unknown>, project: unknown): Promise<string> {
  const fields = { format: 'osu-replay-director/project', version: 2, id: ID, meta: META };
  const line = JSON.stringify({ ...fields, ...header }).slice(0, -1);
  const text = `${line},"project":\n${JSON.stringify(project)}}\n`;
  await writeFile(fileOf(ID), text);
  return text;
}

beforeEach(async () => {
  library = await mkdtemp(path.join(os.tmpdir(), 'ord-shape-'));
  await mkdir(path.join(library, 'projects'));
  store = new ProjectStore(
    () => path.join(library, 'projects'),
    () => {},
  );
});
afterEach(() => rm(library, { recursive: true, force: true }));

describe('the shape in the first line of a project file', () => {
  it('is written for a vertical project only, and listed', async () => {
    await store.save(ID, META, WIDE, true);
    expect(await headerOf(ID)).toBe(
      `{"format":"osu-replay-director/project","version":2,"id":"${ID}","meta":${JSON.stringify(META)},"project":`,
    );
    expect(await shapeListed(ID)).toBeUndefined();
    await store.save('bbbbbbbbbbbb', { ...META, name: 'Tall' }, TALL, true);
    expect(await headerOf('bbbbbbbbbbbb')).toMatch(/\},"shape":"vertical","project":$/);
    expect(await shapeListed('bbbbbbbbbbbb')).toBe('vertical');
    expect(await store.get('bbbbbbbbbbbb')).toMatchObject({ status: 'ok', project: TALL });
  });

  it('stays through a rename, a copy and a save', async () => {
    await store.save(ID, META, TALL, true);
    expect((await store.rename(ID, 'Other')).shape).toBe('vertical');
    expect((await store.duplicate(ID, 'Copy', 'cccccccccccc')).shape).toBe('vertical');
    await store.save(ID, META, TALL, false);
    expect(await shapeListed(ID)).toBe('vertical');
  });

  it('is put right from the time line at the next write, and reading changes no file', async () => {
    const lost = await writeWith({}, TALL);
    const { mtimeMs } = await stat(fileOf(ID));
    expect(await shapeListed(ID)).toBeUndefined();
    expect(await store.get(ID)).toMatchObject({ status: 'ok', project: TALL });
    expect(await readFile(fileOf(ID), 'utf8')).toBe(lost);
    expect((await stat(fileOf(ID))).mtimeMs).toBe(mtimeMs);
    expect((await store.rename(ID, 'Renamed')).shape).toBe('vertical');
    await writeWith({ shape: 'vertical' }, WIDE);
    expect((await store.duplicate(ID, 'Copy', 'cccccccccccc')).shape).toBeUndefined();
    expect((await store.rename(ID, 'Renamed')).shape).toBeUndefined();
  });

  it('is told of a file a newer version made', async () => {
    await writeWith({ version: 99, shape: 'vertical' }, TALL);
    expect((await store.list())[0]).toMatchObject({
      damaged: true,
      newer: { plays: META.plays },
      shape: 'vertical',
    });
  });

  it('is nothing when the first line says a shape there is not', async () => {
    await writeWith({ shape: 'square' }, WIDE);
    expect((await store.list())[0]).toMatchObject({ damaged: false, meta: META });
    expect(await shapeListed(ID)).toBeUndefined();
  });
});
