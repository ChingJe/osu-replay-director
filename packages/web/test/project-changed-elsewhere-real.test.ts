/**
 * The version open in the studio is written by another computer (an app of its own on the same
 * library folder): this computer's edits become a new version and the file keeps what the other
 * wrote. Real files.
 */
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks, newProjectId } from '@ord/core';
import type { ApiErrorCode } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, MAX_VIDEO_MS } from '@ord/core/edit';
import { anotherComputer, projectFolder } from '../../../test-support/project-folder.ts';
import { createProjectNow, flushProjects } from '../src/project/project-files.ts';
import { saveProblem } from '../src/save-problems.ts';
import { ProjectHost } from '../src/studio/versions/project-host.ts';
import { FACTS, LOAD_LOOK, withElement } from './project-fixtures.ts';
import { ID_A, ID_B, META, OTHER_META, PLAY } from './project-files-fake.ts';

/** How the next writes of project files go: `lost` fails once it is done, `failed` leaves the file. */
const writes = vi.hoisted(() => ({ next: [] as ('lost' | 'failed')[] }));
vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  return {
    ...actual,
    rename: async (from: string, to: string) => {
      const goes = to.endsWith('.json') ? writes.next.shift() : undefined;
      const error = Object.assign(new Error('EIO: i/o error, rename'), { code: 'EIO' });
      if (goes === 'failed') throw error;
      await actual.rename(from, to);
      if (goes === 'lost') throw error;
    },
  };
});

const toasts: string[] = [];
vi.mock('../src/ui/toast.ts', () => ({
  showToast: (message: string) => {
    toasts.push(message);
    return { dismiss: () => {} };
  },
}));

const context = () => ({ mediaLengths: new Map(), resolvedRects: new Map() });
const KEPT_APART =
  '“Song” was changed on another computer, so your changes are saved as a new version, “Song 2”.';

let root: string;
let folder: string;
let fileOf: (id: string) => string;
let before: (channel: string) => Promise<ApiErrorCode | null>;
let host: ProjectHost;
/** The app of the other computer, on the same folder. */
let other: ReturnType<typeof anotherComputer>;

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
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-changed-'));
  folder = path.join(root, 'library', 'projects');
  before = async () => null;
  await mkdir(path.join(root, 'library'));
  const projects = projectFolder(folder, (channel) => before(channel));
  fileOf = projects.fileOf;
  vi.stubGlobal('window', { ord: projects.ord, addEventListener: () => {} });
  const probe = newHost();
  await probe.ready();
  probe.attach(FACTS, context, LOAD_LOOK);
  const project = probe.state!.committed;
  probe.dispose();
  await createProjectNow(ID_A, META, { ...project, layoutPresetId: 'a' });
  await createProjectNow(ID_B, OTHER_META, { ...project, layoutPresetId: 'b' });
  other = anotherComputer(folder);
  host = newHost(ID_A);
  await host.ready();
  host.attach(FACTS, context, LOAD_LOOK);
  toasts.length = 0;
  writes.next = [];
});
afterEach(async () => {
  before = async () => null;
  host.dispose();
  await flushProjects();
  vi.unstubAllGlobals();
  await rm(root, { recursive: true, force: true });
});

const edit = (layoutPresetId: string): void => {
  expect(host.state!.commit({ layoutPresetId }, 'Edit').ok).toBe(true);
};

/** The other computer opens the version and saves its own edit of it; the bytes it wrote. */
async function writtenElsewhere(layoutPresetId = 'theirs'): Promise<string> {
  const stored = await other.get(ID_A);
  if (stored.status !== 'ok') throw new Error('A is not there');
  await other.save(ID_A, stored.meta, { ...(stored.project as object), layoutPresetId }, false);
  return readFile(fileOf(ID_A), 'utf8');
}

const asideFiles = async (): Promise<string[]> =>
  (await readdir(folder)).filter((name) => name.includes('.damaged'));

/** Each version's name and what its project holds, by the files of the folder. */
async function versions(): Promise<{ name: string; edit: unknown }[]> {
  const names = (await readdir(folder)).filter((name) => name.endsWith('.json')).sort();
  const found = await Promise.all(
    names.map(async (name) => {
      const file = JSON.parse(await readFile(path.join(folder, name), 'utf8')) as {
        meta: { name?: string };
        project: { layoutPresetId: unknown };
      };
      return { name: file.meta.name ?? '', edit: file.project.layoutPresetId };
    }),
  );
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

async function leave(): Promise<void> {
  await flushProjects();
  host.dispose();
  await flushProjects();
}

describe('a version written on another computer while an edit waits', () => {
  it('keeps both: the file as the other wrote it, the edits as a new version written at once', async () => {
    const theirs = await writtenElsewhere();
    edit('mine');
    // Not left: the autosave finds it, and writes the new version right after.
    await vi.waitFor(() => expect(host.id).not.toBe(ID_A), { timeout: 5000 });
    await vi.waitFor(() => expect(toasts).toEqual([KEPT_APART]), { timeout: 5000 });
    expect(host.name).toBe('Song 2');
    expect(await readFile(fileOf(ID_A), 'utf8')).toBe(theirs);
    expect(await versions()).toEqual([
      { name: 'Other cut', edit: 'b' },
      { name: 'Song', edit: 'theirs' },
      { name: 'Song 2', edit: 'mine' },
    ]);
    expect(saveProblem()).toBeNull();
    // The undo history goes on in the new version, whose next edits are its own.
    expect(host.state!.undo()).not.toBeNull();
    expect(host.state!.committed.layoutPresetId).toBe('a');
    await leave();
    expect(await readFile(fileOf(ID_A), 'utf8')).toBe(theirs);
    expect(await versions()).toContainEqual({ name: 'Song 2', edit: 'a' });
    expect(toasts).toEqual([KEPT_APART]);
  });

  it('keeps both when it is found as the studio is left', async () => {
    edit('mine');
    const theirs = await writtenElsewhere();
    await leave();
    expect(await readFile(fileOf(ID_A), 'utf8')).toBe(theirs);
    expect(await versions()).toContainEqual({ name: 'Song 2', edit: 'mine' });
    expect(toasts).toEqual([KEPT_APART]);
  });

  it('keeps both when it is found once the studio is taken down', async () => {
    edit('mine');
    const theirs = await writtenElsewhere();
    host.dispose();
    await flushProjects();
    expect(await readFile(fileOf(ID_A), 'utf8')).toBe(theirs);
    expect(await versions()).toContainEqual({ name: 'Song 2', edit: 'mine' });
    expect(toasts).toEqual([KEPT_APART]);
  });

  it('keeps both when another version is opened, and opens that one', async () => {
    edit('mine');
    const theirs = await writtenElsewhere();
    await host.file.switchTo(ID_B);
    expect(host.id).toBe(ID_B);
    expect(await readFile(fileOf(ID_A), 'utf8')).toBe(theirs);
    expect(await versions()).toContainEqual({ name: 'Song 2', edit: 'mine' });
    expect(toasts).toEqual([KEPT_APART]);
  });

  it('keeps both, and says nothing of “Not saved”, when a newer version of the app wrote it', async () => {
    const newer = `{"format":"osu-replay-director/project","version":4,"id":"${ID_A}","meta":{},"project":\n{}}\n`;
    await writeFile(fileOf(ID_A), newer);
    edit('mine');
    await leave();
    expect(saveProblem()).toBeNull();
    expect(await readFile(fileOf(ID_A), 'utf8')).toBe(newer);
    expect(await versions()).toContainEqual({ name: 'Song 2', edit: 'mine' });
    expect(toasts).toEqual([KEPT_APART]);
  });

  it('keeps the edits only in the version a Save as makes when that finds it', async () => {
    edit('mine');
    const theirs = await writtenElsewhere();
    await host.file.saveAs('Mine', newProjectId());
    await leave();
    expect(await readFile(fileOf(ID_A), 'utf8')).toBe(theirs);
    expect(await versions()).toEqual([
      { name: 'Mine', edit: 'mine' },
      { name: 'Other cut', edit: 'b' },
      { name: 'Song', edit: 'theirs' },
    ]);
    expect(toasts).toEqual([
      '“Song” was changed on another computer, so your changes are saved as a new version, “Mine”.',
    ]);
  });

  it('takes the next free name when the other computer made “Song 2” meanwhile', async () => {
    await other.save('cccccccccccc', { ...META, name: 'Song 2', createdAt: 9 }, {}, true);
    const theirs = await writtenElsewhere();
    edit('mine');
    await leave();
    expect(await readFile(fileOf(ID_A), 'utf8')).toBe(theirs);
    expect(await versions()).toContainEqual({ name: 'Song 3', edit: 'mine' });
    expect(toasts).toEqual([
      '“Song” was changed on another computer, so your changes are saved as a new version, “Song 3”.',
    ]);
  });
});

/** The version holds a text that a play at half the speed moves past the longest video. */
async function remade(): Promise<void> {
  const state = host.state!;
  const { timeline } = withElement(state.committed.timeline, 'text', null, MAX_VIDEO_MS - 6000);
  expect(state.commit({ timeline }, 'Add a text').ok).toBe(true);
  await flushProjects();
  const slower = { ...FACTS, play: { ...FACTS.play, clockRate: 0.5 } };
  expect(host.attach(slower, context, LOAD_LOOK).instead).toBe('timeline');
}

describe('a version whose time line was made again at opening, written elsewhere before its first edit', () => {
  const NEWER = `{"format":"osu-replay-director/project","version":4,"id":"${ID_A}","meta":{},"project":\n{}}\n`;

  it.each([
    ['saved there', () => writtenElsewhere()],
    ['written by a newer version', () => writeFile(fileOf(ID_A), NEWER).then(() => NEWER)],
  ])('keeps the file %s byte for byte, and the edit as a new version', async (_, change) => {
    await remade();
    const theirs = await change();
    edit('mine');
    await leave();
    expect(saveProblem()).toBeNull();
    expect(await readFile(fileOf(ID_A), 'utf8')).toBe(theirs);
    expect(await asideFiles()).toEqual([]);
    expect(await versions()).toContainEqual({ name: 'Song 2', edit: 'mine' });
    expect(toasts).toEqual([KEPT_APART]);
  });
});

describe('a version written on another computer while only a measure waits', () => {
  const MEASURE = { key: 'e'.repeat(64), lufs: -16, peak: 0.5 };

  it('drops the measure, and the next edit makes the new version', async () => {
    const theirs = await writtenElsewhere();
    host.state!.setLoudness(MEASURE);
    await flushProjects();
    expect(host.id).toBe(ID_A);
    expect(toasts).toEqual([]);
    expect(await readFile(fileOf(ID_A), 'utf8')).toBe(theirs);
    expect(await versions()).toHaveLength(2);
    edit('mine');
    await leave();
    expect(await readFile(fileOf(ID_A), 'utf8')).toBe(theirs);
    expect(await versions()).toContainEqual({ name: 'Song 2', edit: 'mine' });
    expect(toasts).toEqual([KEPT_APART]);
  });
});

describe('the library folder taken away while an edit waits', () => {
  /** The folder goes, the edit is not saved, the folder comes back. */
  async function awayAndBack(): Promise<void> {
    const away = path.join(root, 'away');
    await rename(path.join(root, 'library'), away);
    edit('mine');
    await flushProjects();
    expect(saveProblem()?.short).toBe('Not saved — its folder cannot be reached.');
    await rename(away, path.join(root, 'library'));
  }

  it('writes the version as ever when it comes back unchanged', async () => {
    await awayAndBack();
    await flushProjects();
    expect(saveProblem()).toBeNull();
    expect(host.id).toBe(ID_A);
    expect(await versions()).toEqual([
      { name: 'Other cut', edit: 'b' },
      { name: 'Song', edit: 'mine' },
    ]);
    // The next change elsewhere is still caught.
    const theirs = await writtenElsewhere();
    edit('mine again');
    await leave();
    expect(await readFile(fileOf(ID_A), 'utf8')).toBe(theirs);
    expect(await versions()).toContainEqual({ name: 'Song 2', edit: 'mine again' });
  });

  it('keeps both when the other computer wrote it meanwhile', async () => {
    await awayAndBack();
    const theirs = await writtenElsewhere();
    await flushProjects();
    expect(saveProblem()).toBeNull();
    expect(await readFile(fileOf(ID_A), 'utf8')).toBe(theirs);
    expect(await versions()).toContainEqual({ name: 'Song 2', edit: 'mine' });
    expect(toasts).toEqual([KEPT_APART]);
  });

  it('keeps the edits in memory when the new version cannot be written either, and writes it later', async () => {
    const theirs = await writtenElsewhere();
    edit('mine');
    let saves = 0;
    before = async (channel) =>
      channel === 'projects.save' && ++saves > 1 ? 'WRITE_FAILED' : null;
    await flushProjects();
    expect(saveProblem()?.short).toBe('Not saved — a file cannot be written.');
    expect(await versions()).toHaveLength(2);
    before = async () => null;
    await leave();
    expect(saveProblem()).toBeNull();
    expect(await readFile(fileOf(ID_A), 'utf8')).toBe(theirs);
    expect(await versions()).toContainEqual({ name: 'Song 2', edit: 'mine' });
    expect(toasts).toEqual([KEPT_APART]);
  });
});

describe('writes told as failed', () => {
  const NOT_SAVED = 'Not saved — its folder cannot be reached.';

  /** An edit whose write goes as `goes` says. */
  async function told(goes: 'lost' | 'failed', layoutPresetId: string): Promise<void> {
    writes.next = [goes];
    edit(layoutPresetId);
    await flushProjects();
    expect(saveProblem()?.short).toBe(NOT_SAVED);
  }

  it('writes on in the new version whose first write was done all the same', async () => {
    const theirs = await writtenElsewhere();
    await told('lost', 'mine');
    expect(await versions()).toContainEqual({ name: 'Song 2', edit: 'mine' });
    edit('mine later');
    await leave();
    expect(saveProblem()).toBeNull();
    expect(await readFile(fileOf(ID_A), 'utf8')).toBe(theirs);
    expect(await versions()).toEqual([
      { name: 'Other cut', edit: 'b' },
      { name: 'Song', edit: 'theirs' },
      { name: 'Song 2', edit: 'mine later' },
    ]);
    expect(toasts).toEqual([KEPT_APART]);
  });

  it('keeps both when the other computer goes on in that new version meanwhile', async () => {
    await writtenElsewhere();
    await told('lost', 'mine');
    const made = (await other.list()).find((entry) => entry.meta?.name === 'Song 2')!;
    const stored = await other.get(made.id);
    if (stored.status !== 'ok') throw new Error('Song 2 is not there');
    const project = { ...(stored.project as object), layoutPresetId: 'theirs on mine' };
    await other.save(made.id, stored.meta, project, false);
    edit('mine later');
    await leave();
    expect(saveProblem()).toBeNull();
    expect(await versions()).toEqual([
      { name: 'Other cut', edit: 'b' },
      { name: 'Song', edit: 'theirs' },
      { name: 'Song 2', edit: 'theirs on mine' },
      { name: 'Song 3', edit: 'mine later' },
    ]);
  });

  it.each([
    ['done, then a rename', () => told('lost', 'mine').then(() => host.file.rename('Renamed'))],
    ['done, then one not done', () => told('lost', 'mine').then(() => told('failed', 'mine 2'))],
    ['not done, then one done', () => told('failed', 'mine').then(() => told('lost', 'mine 2'))],
  ])('makes no version and says nothing with one computer: a write %s', async (_, fail) => {
    await fail();
    edit('mine at last');
    await leave();
    expect(saveProblem()).toBeNull();
    expect(host.id).toBe(ID_A);
    expect(await versions()).toEqual([
      { name: 'Other cut', edit: 'b' },
      { name: host.name, edit: 'mine at last' },
    ]);
    expect(toasts).toEqual([]);
  });

  it.each(['lost', 'failed'] as const)(
    'makes the new project with the name it is given after its first write was %s',
    async (goes) => {
      host.dispose();
      await rm(fileOf(ID_A));
      await rm(fileOf(ID_B));
      host = newHost();
      await host.ready();
      host.attach(FACTS, context, LOAD_LOOK);
      await told(goes, 'mine');
      await host.file.rename('Renamed');
      edit('mine later');
      await leave();
      expect(await versions()).toEqual([{ name: 'Renamed', edit: 'mine later' }]);
      expect(toasts).toEqual([]);
    },
  );

  it('keeps the file that comes back after the old one was set aside, and the edit as a new version', async () => {
    await remade();
    await told('failed', 'mine');
    const [aside] = await asideFiles();
    const theirs = (await readFile(path.join(folder, aside!), 'utf8')).replace(
      '"layoutPresetId":"a"',
      '"layoutPresetId":"theirs"',
    );
    await writeFile(fileOf(ID_A), theirs);
    await leave();
    expect(saveProblem()).toBeNull();
    expect(await readFile(fileOf(ID_A), 'utf8')).toBe(theirs);
    expect(await asideFiles()).toEqual([aside]);
    expect(await versions()).toContainEqual({ name: 'Song 2', edit: 'mine' });
    expect(toasts).toEqual([KEPT_APART]);
  });
});
