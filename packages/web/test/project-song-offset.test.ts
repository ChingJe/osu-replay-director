/**
 * The online offset of the song in a project (`StudioProject.songOffsetMs`): taken from the library
 * when there is none yet, written without a word, and the project's own from then on.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_STYLES, builtinSceneLooks } from '@ord/core';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import { currentParts, projectFromParts } from '../src/layout-presets/layout-preset-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { createNewProject, flushProjects, writeStatusOf } from '../src/project/project-files.ts';
import type { StudioProject } from '../src/project/project.ts';
import { saveProblem } from '../src/save-problems.ts';
import { ProjectHost } from '../src/studio/versions/project-host.ts';
import { verticalStart } from '../src/studio/versions/vertical-start.ts';
import { contextFor } from './clip-independence-pairs.ts';
import { openSample, sampleJson } from './format-sample-read.ts';
import { V040_FACTS } from './format-sample-v040.ts';
import { ID_A, ID_B, META, OTHER_META, PLAY, page } from './project-files-fake.ts';
import { FACTS, LOAD_LOOK, editContext, withElement } from './project-fixtures.ts';

const toast = vi.hoisted(() => vi.fn(() => ({ dismiss: () => {} })));
vi.mock('../src/ui/toast.ts', () => ({ showToast: toast }));

const FOUND = { ...FACTS, songOffsetMs: 24 };
const MINUTE = 60_000;
const context = () => ({ mediaLengths: new Map(), resolvedRects: new Map() });

let fake: ReturnType<typeof page>;
let hosts: ProjectHost[];

async function open(id: string | undefined, facts = FACTS): Promise<ProjectHost> {
  const made = new ProjectHost(
    { play: PLAY, id },
    builtinSceneLooks(),
    () => DEFAULT_TIMELINE_RULES,
    () => 1000 / 60,
    (opened) => Promise.resolve(opened),
    () => ({ title: 'Song', subtitle: 'Auto', beatmapMd5: null }),
  );
  hosts.push(made);
  await made.ready();
  made.attach(facts, context, LOAD_LOOK);
  return made;
}

const fileOf = (id: string) => fake.files.get(id) as StudioProject;
const saves = () => fake.calls.filter(({ channel }) => channel === 'projects.save');
const offsetOf = (host: ProjectHost) => host.state!.committed.songOffsetMs;

/** Two stored versions of the play without an offset, edited a minute ago. */
beforeEach(async () => {
  vi.useFakeTimers();
  hosts = [];
  toast.mockClear();
  fake = page();
  const draft = (await open(undefined)).state!.committed;
  fake.files.set(ID_A, JSON.parse(JSON.stringify(draft)));
  fake.files.set(ID_B, JSON.parse(JSON.stringify(draft)));
  fake.metas.set(ID_A, META);
  fake.metas.set(ID_B, OTHER_META);
  fake.saved.set(ID_A, Date.now() - MINUTE);
});

afterEach(async () => {
  for (const made of hosts) made.dispose();
  fake.state.fail = false;
  await flushProjects();
  vi.useRealTimers();
  delete (globalThis as unknown as { window?: unknown }).window;
});

describe('a stored project without an offset', () => {
  it('is written with the one the library has, once, as no edit', async () => {
    const before = fileOf(ID_A);
    const time = fake.saved.get(ID_A);
    const host = await open(ID_A, FOUND);
    expect(writeStatusOf(ID_A).edited).toBe(false);
    await flushProjects();
    expect(fileOf(ID_A)).toEqual({ ...before, songOffsetMs: 24 });
    expect(fake.saved.get(ID_A)).toBe(time);
    expect(host.state!.undoLabel).toBeNull();
    host.attach(FOUND, context, LOAD_LOOK);
    await open(ID_A, FOUND);
    await flushProjects();
    expect(saves()).toHaveLength(1);
    expect(toast).not.toHaveBeenCalled();
  });

  it('is not written while the library has none', async () => {
    const before = JSON.stringify(fileOf(ID_A));
    const host = await open(ID_A);
    host.attach(FACTS, context, LOAD_LOOK);
    await flushProjects();
    expect(saves()).toHaveLength(0);
    host.state!.commit({ skipIntro: !host.state!.committed.skipIntro }, 'Edit');
    host.state!.undo();
    await flushProjects();
    expect(JSON.stringify(fileOf(ID_A))).toBe(before);
  });

  it('takes one found while it is open, which is no step and stays through undo and redo', async () => {
    const host = await open(ID_A);
    const state = host.state!;
    state.commit({ timeline: withElement(state.timeline, 'text').timeline }, 'Text');
    host.attach(FOUND, context, LOAD_LOOK);
    expect(state.undoLabel).toBe('Text');
    state.undo();
    expect(state.undoLabel).toBeNull();
    expect(offsetOf(host)).toBe(24);
    await flushProjects();
    expect(fileOf(ID_A).songOffsetMs).toBe(24);
    state.redo();
    expect(offsetOf(host)).toBe(24);
    expect(state.project.songOffsetMs).toBe(24);
  });

  it('is written with one found as the play that is loaded changes', async () => {
    const host = await open(ID_A);
    const longer = { ...FOUND, play: { ...FACTS.play, end: FACTS.play.end + 5000 } };
    expect(host.attach(longer, context, LOAD_LOOK).origin).toBe('fitted');
    expect(offsetOf(host)).toBe(24);
    await flushProjects();
    expect(fileOf(ID_A).songOffsetMs).toBe(24);
    expect(saves().every(({ request }) => request.keepTime === true)).toBe(true);
  });
});

describe('an offset that cannot be written', () => {
  const REFUSALS: Record<string, () => void> = {
    'the folder is read-only': () => (fake.state.fail = true),
    'another computer wrote the file': () => fake.changedElsewhere.add(ID_A),
    'the file is gone': () => fake.files.delete(ID_A),
  };

  it.each(Object.entries(REFUSALS))('is used and not told when %s', async (_why, refuse) => {
    const before = fileOf(ID_A);
    const opening = open(ID_A, FOUND);
    const host = await opening;
    refuse();
    await flushProjects();
    expect(saves()).toHaveLength(1);
    expect(offsetOf(host)).toBe(24);
    expect(toast).not.toHaveBeenCalled();
    expect(saveProblem()).toBeNull();
    expect(writeStatusOf(ID_A)).toMatchObject({ unwritten: false, edited: false, failed: false });
    expect(host.id).toBe(ID_A);
    await flushProjects();
    expect(saves()).toHaveLength(1);

    fake.state.fail = false;
    fake.changedElsewhere.clear();
    fake.files.set(ID_A, before);
    await open(ID_A, FOUND);
    await flushProjects();
    expect(fileOf(ID_A).songOffsetMs).toBe(24);
  });

  it('is told once an edit waits with it, and written with that edit', async () => {
    const host = await open(ID_A, FOUND);
    fake.state.fail = true;
    await flushProjects();
    host.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
    await flushProjects();
    expect(saveProblem()).not.toBeNull();
    fake.state.fail = false;
    await flushProjects();
    expect(saveProblem()).toBeNull();
    expect(fileOf(ID_A)).toMatchObject({ layoutPresetId: 'edited', songOffsetMs: 24 });
  });

  it('leaves an edit made while it was being written waiting', async () => {
    const host = await open(ID_A, FOUND);
    let answer = (): void => {};
    fake.state.saveGate = new Promise((resolve) => (answer = resolve));
    const writing = flushProjects();
    await vi.waitFor(() => expect(saves()).toHaveLength(1));
    host.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
    fake.state.fail = true;
    fake.state.saveGate = null;
    answer();
    await writing;
    expect(writeStatusOf(ID_A)).toMatchObject({ unwritten: true, edited: true });
    fake.state.fail = false;
    await flushProjects();
    expect(fileOf(ID_A)).toMatchObject({ layoutPresetId: 'edited', songOffsetMs: 24 });
  });
});

describe('the offset a project has', () => {
  beforeEach(() => {
    fake.files.set(ID_A, { ...fileOf(ID_A), songOffsetMs: 60 });
  });

  it('stays when the library has another one or none', async () => {
    for (const facts of [FOUND, FACTS]) expect(offsetOf(await open(ID_A, facts))).toBe(60);
    await flushProjects();
    expect(saves()).toHaveLength(0);
  });

  it.each([1001, -5000, 0.5, '60', null, 0])('is none when it is %j', async (songOffsetMs) => {
    fake.files.set(ID_A, { ...fileOf(ID_A), songOffsetMs });
    expect(offsetOf(await open(ID_A))).toBeUndefined();
    expect(offsetOf(await open(ID_A, FOUND))).toBe(24);
  });

  it('is in a version saved as another, and another version keeps its own', async () => {
    const host = await open(ID_A);
    await host.file.saveAs('Second', 'cccccccccccc');
    expect(fileOf(host.id!).songOffsetMs).toBe(60);
    expect(await host.file.switchTo(ID_B)).toBe(true);
    expect(offsetOf(host)).toBeUndefined();
    await flushProjects();
    expect(fileOf(ID_B)).not.toHaveProperty('songOffsetMs');
    expect(await host.file.switchTo(ID_A)).toBe(true);
    expect(offsetOf(host)).toBe(60);
  });

  it('is found and written for a version switched to', async () => {
    const host = await open(ID_A, FOUND);
    expect(await host.file.switchTo(ID_B)).toBe(true);
    expect(offsetOf(host)).toBe(24);
    await flushProjects();
    expect(fileOf(ID_B).songOffsetMs).toBe(24);
    expect(fileOf(ID_A).songOffsetMs).toBe(60);
    expect(saves().map(({ request }) => request.keepTime)).toEqual([true]);
  });

  it('is in a vertical version, and in a new project started from it', async () => {
    const host = await open(ID_A);
    const start = verticalStart(
      { listSkins: async () => [], prefs: () => DEFAULT_PREFS, context: () => editContext() },
      null,
    );
    const made = await host.file.createVertical(start);
    expect(made).toMatchObject({ created: true, opened: true });
    expect(fileOf(host.id!).songOffsetMs).toBe(60);
    expect(offsetOf(host)).toBe(60);
    expect(await host.file.startHorizontal()).toBe(true);
    await host.ready();
    host.attach(FACTS, context, LOAD_LOOK);
    expect(host.id).toBeNull();
    expect(offsetOf(host)).toBe(60);
  });

  it('stays when website data or a layout preset is taken over, and is in no layout preset', async () => {
    const host = await open(ID_A);
    const { state } = host;
    const parts = currentParts({
      project: state!.committed,
      prefs: DEFAULT_PREFS,
      rules: { base: DEFAULT_TIMELINE_RULES, failed: false },
      frameMs: 1000 / 60,
      skinName: null,
    });
    expect(JSON.stringify(parts)).not.toContain('songOffsetMs');
    const look = projectFromParts(
      parts,
      state!.committed,
      DEFAULT_PREFS,
      contextFor(BUILTIN_STYLES, FACTS),
    );
    expect(state!.commit(look, 'Apply').ok).toBe(true);
    const website = { boards: [], avatars: [], pictures: [] };
    expect(state!.commit({ website }, 'Update website data').ok).toBe(true);
    await flushProjects();
    expect(fileOf(ID_A)).toMatchObject({ website, songOffsetMs: 60 });
    state!.undo();
    state!.undo();
    expect(offsetOf(host)).toBe(60);
  });

  it('is that of a time line made again', async () => {
    fake.files.set(ID_A, { ...fileOf(ID_A), timeline: { video: [{ id: 'x' }] } });
    const host = await open(ID_A, FOUND);
    expect(offsetOf(host)).toBe(60);
  });
});

it('is part of a new project, which has no file until it is edited', async () => {
  fake.files.clear();
  const host = await open(undefined, FOUND);
  expect(offsetOf(host)).toBe(24);
  await flushProjects();
  expect(saves()).toHaveLength(0);
  host.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
  await flushProjects();
  expect(fileOf(host.id!).songOffsetMs).toBe(24);
  await createNewProject(ID_A, OTHER_META, host.state!.committed);
  expect(offsetOf(await open(ID_A))).toBe(24);
});

describe.each([
  ['v0.2.2', 'project-stored-by-0-1-0.json', FACTS],
  ['v0.2.2', 'project-two-leaderboards.json', FACTS],
  ['format-2', 'project.json', FACTS],
  ['v0.4.0', 'project-horizontal.json', V040_FACTS],
  ['v0.4.0', 'project-vertical.json', V040_FACTS],
])('the stored sample %s/%s', (folder, name, facts) => {
  it('opens as ever, with the offset the library has', () => {
    const file = sampleJson(folder, name);
    const stored: unknown = file.project ?? file;
    const before = openSample(stored, facts);
    const found = openSample(stored, { ...facts, songOffsetMs: -10 });
    expect(before.project).not.toHaveProperty('songOffsetMs');
    expect(found).toEqual({
      ...before,
      project: { ...before.project, songOffsetMs: -10 },
      ...(found.map ? { map: found.map } : {}),
    });
  });
});
