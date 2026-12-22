/** Another version is opened after the file of the one that was edited was deleted elsewhere: real files. */
import { mkdtemp, readFile, readdir, rm, stat, utimes } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { ApiErrorCode } from '@ord/core';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import { projectFolder } from '../../../test-support/project-folder.ts';
import { createProjectNow, flushProjects } from '../src/project/project-files.ts';
import { ProjectHost } from '../src/studio/versions/project-host.ts';
import { FACTS, LOAD_LOOK } from './project-fixtures.ts';
import { ID_A, ID_B, META, OTHER_META, PLAY } from './project-files-fake.ts';

vi.mock('../src/ui/toast.ts', () => ({ showToast: () => ({ dismiss: () => {} }) }));

const context = () => ({ mediaLengths: new Map(), resolvedRects: new Map() });
const LONG_AGO = new Date('2026-01-02T03:04:05Z');

let folder: string;
let fileOf: (id: string) => string;
let before: (channel: string) => Promise<ApiErrorCode | null>;
let host: ProjectHost;

function newHost(id?: string): ProjectHost {
  return new ProjectHost(
    { play: PLAY, id },
    builtinSceneLooks(),
    () => DEFAULT_TIMELINE_RULES,
    () => 1000 / 60,
    (opened) => Promise.resolve(opened),
    () => ({ title: 'Song', subtitle: 'Auto', beatmapMd5: null }),
  );
}

beforeEach(async () => {
  folder = await mkdtemp(path.join(os.tmpdir(), 'ord-switch-'));
  before = async () => null;
  const projects = projectFolder(path.join(folder, 'projects'), (channel) => before(channel));
  fileOf = projects.fileOf;
  vi.stubGlobal('window', { ord: projects.ord, addEventListener: () => {} });
  const probe = newHost();
  await probe.ready();
  probe.attach(FACTS, context, LOAD_LOOK);
  const project = probe.state!.committed;
  probe.dispose();
  await createProjectNow(ID_A, META, { ...project, layoutPresetId: 'a' });
  await createProjectNow(ID_B, OTHER_META, { ...project, layoutPresetId: 'b' });
  await utimes(fileOf(ID_B), LONG_AGO, LONG_AGO);
  host = newHost(ID_A);
  await host.ready();
  host.attach(FACTS, context, LOAD_LOOK);
});
afterEach(async () => {
  before = async () => null;
  host.dispose();
  await flushProjects();
  vi.unstubAllGlobals();
  await rm(folder, { recursive: true, force: true });
});

const edit = (layoutPresetId: string): void => {
  expect(host.state!.commit({ layoutPresetId }, 'Edit').ok).toBe(true);
};
/** What the files besides B's hold of the edits made. */
async function editsKept(): Promise<unknown[]> {
  const names = (await readdir(path.dirname(fileOf(ID_B)))).filter((name) =>
    name.endsWith('.json'),
  );
  const others = names.filter((name) => name !== path.basename(fileOf(ID_B)));
  return Promise.all(
    others.map(async (name) => {
      const text = await readFile(path.join(path.dirname(fileOf(ID_B)), name), 'utf8');
      return (JSON.parse(text) as { project: { layoutPresetId: unknown } }).project.layoutPresetId;
    }),
  );
}
const ofB = async () => ({
  bytes: await readFile(fileOf(ID_B), 'utf8'),
  time: (await stat(fileOf(ID_B))).mtimeMs,
});
/** All that leaving the studio writes. */
async function leave(): Promise<void> {
  await flushProjects();
  host.dispose();
  await flushProjects();
}

describe('opening another version when the file of this one is gone', () => {
  it('keeps the edits in a new file and leaves the other version’s file as it was', async () => {
    const b = await ofB();
    edit('edited');
    await rm(fileOf(ID_A));
    await host.file.switchTo(ID_B);
    expect(host.id).toBe(ID_B);
    expect(host.state!.committed.layoutPresetId).toBe('b');
    expect(await editsKept()).toEqual(['edited']);
    await leave();
    expect(await editsKept()).toEqual(['edited']);
    expect(await ofB()).toEqual(b);
  });

  it('keeps what was edited while the other one was read, though the new file was deleted too', async () => {
    const b = await ofB();
    edit('edited');
    await rm(fileOf(ID_A));
    before = async (channel) => {
      if (channel !== 'projects.get') return null;
      before = async () => null;
      edit('edited again');
      await rm(fileOf(host.id!));
      return null;
    };
    await host.file.switchTo(ID_B);
    expect(host.id).toBe(ID_B);
    expect(await editsKept()).toEqual(['edited again']);
    await leave();
    expect(await ofB()).toEqual(b);
  });

  it('writes the edits later when the new file could not be made', async () => {
    const b = await ofB();
    edit('edited');
    await rm(fileOf(ID_A));
    let saves = 0;
    before = async (channel) =>
      channel === 'projects.save' && ++saves > 1 ? 'WRITE_FAILED' : null;
    await host.file.switchTo(ID_B);
    expect(host.id).toBe(ID_B);
    expect(await editsKept()).toEqual([]);
    before = async () => null;
    await leave();
    expect(await editsKept()).toEqual(['edited']);
    expect(await ofB()).toEqual(b);
  });

  it('brings nothing back when nothing was edited', async () => {
    const b = await ofB();
    await rm(fileOf(ID_A));
    await host.file.switchTo(ID_B);
    await leave();
    expect(await editsKept()).toEqual([]);
    expect(await ofB()).toEqual(b);
  });
});

describe('saving as a new version when the file of this one is gone', () => {
  it('writes the edits once, to the new version', async () => {
    edit('edited');
    await rm(fileOf(ID_A));
    await host.file.saveAs('Mine');
    const { mtimeMs } = await stat(fileOf(host.id!));
    await leave();
    expect(await editsKept()).toEqual(['edited']);
    expect((await stat(fileOf(host.id!))).mtimeMs).toBe(mtimeMs);
  });
});
