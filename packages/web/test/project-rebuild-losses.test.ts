/** Edits made before the time line is made again, when other rare things happen at the same moment. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks, newProjectId } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, MAX_VIDEO_MS } from '@ord/core/edit';
import { flushProjects } from '../src/project/project-files.ts';
import type { StudioProject } from '../src/project/project.ts';
import { ProjectHost } from '../src/studio/versions/project-host.ts';
import { FACTS, LOAD_LOOK, withElement } from './project-fixtures.ts';
import { ID_B, OTHER_META, PLAY, page } from './project-files-fake.ts';

const toasts: string[] = [];
vi.mock('../src/ui/toast.ts', () => ({
  showToast: (message: string) => {
    toasts.push(message);
    return { dismiss: () => {} };
  },
}));

const hosts: ProjectHost[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  toasts.length = 0;
});
afterEach(async () => {
  for (const made of hosts.splice(0)) made.dispose();
  await flushProjects();
  vi.useRealTimers();
  delete (globalThis as unknown as { window?: unknown }).window;
});

const context = () => ({ mediaLengths: new Map(), resolvedRects: new Map() });
const SLOWER = { ...FACTS, play: { ...FACTS.play, clockRate: 0.5 } };

/** A saved version open in the studio, beside another version of the play. */
async function opened() {
  const fake = page();
  const projects = new ProjectHost(
    { play: PLAY },
    builtinSceneLooks(),
    () => DEFAULT_TIMELINE_RULES,
    () => 1000 / 60,
    (start) => Promise.resolve(start),
    () => ({ title: 'Song', subtitle: 'Auto', beatmapMd5: null }),
  );
  hosts.push(projects);
  await projects.ready();
  const { state } = projects.attach(FACTS, context, LOAD_LOOK);
  fake.files.set(ID_B, JSON.parse(JSON.stringify(state.committed)));
  fake.metas.set(ID_B, OTHER_META);
  state.commit({ layoutPresetId: 'first' }, 'Edit');
  await flushProjects();
  // A text so near the longest a video may be that the play at half the speed moves it past that.
  const { timeline } = withElement(state.committed.timeline, 'text', null, MAX_VIDEO_MS - 6000);
  const { state: main, ...rest } = fake;
  const onDisk = () =>
    [...fake.files.values(), ...fake.aside].map((project) => (project as StudioProject).timeline);
  const leave = async () => {
    projects.dispose();
    await flushProjects();
  };
  return { ...rest, main, projects, state, timeline, onDisk, leave };
}

function held(): { gate: Promise<void>; release: () => void } {
  let release = (): void => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  return { gate, release };
}

it.each([
  ['it makes the new version', 'Another'],
  ['it is refused', OTHER_META.name],
])(
  'keeps an edit made during a Save as when the time line is made again before %s',
  async (_, name) => {
    const { projects, state, timeline, onDisk, main, files, aside, leave } = await opened();
    const before = projects.id!;
    const write = held();
    main.saveGate = write.gate;
    const saving = projects.file.saveAs(name, newProjectId());
    await vi.advanceTimersByTimeAsync(5);
    expect(state.commit({ timeline }, 'Add a text').ok).toBe(true);
    expect(projects.attach(SLOWER, context, LOAD_LOOK).origin).toBe('rebuilt');
    main.saveGate = null;
    write.release();
    const made = await saving.then(
      () => true,
      () => false,
    );
    await leave();
    expect(made).toBe(name === 'Another');
    expect(onDisk()).toContainEqual(timeline);
    expect(aside).toEqual([expect.objectContaining({ timeline })]);
    expect((files.get(before) as StudioProject).timeline).not.toEqual(timeline);
    expect(projects.id === before).toBe(!made);
  },
);

it.each([
  ['waits', 'leaves'],
  ['is on its way', 'leaves'],
  ['waits', 'edits again'],
] as const)(
  'keeps the edits made before the time line is made again when their version was deleted elsewhere and the write %s, then %s',
  async (write, then) => {
    const { projects, state, timeline, onDisk, main, files, metas, aside, leave } = await opened();
    const deleted = projects.id!;
    files.delete(deleted);
    metas.delete(deleted);
    expect(state.commit({ timeline }, 'Add a text').ok).toBe(true);
    const sending = held();
    if (write === 'is on its way') {
      main.saveGate = sending.gate;
      await vi.advanceTimersByTimeAsync(1100);
    }
    expect(projects.attach(SLOWER, context, LOAD_LOOK).instead).toBe('timeline');
    main.saveGate = null;
    sending.release();
    await flushProjects();
    expect(projects.id).not.toBe(deleted);
    expect(files.get(projects.id!)).toMatchObject({ timeline });
    if (then === 'edits again') {
      state.commit({ layoutPresetId: 'later' }, 'Edit');
      await flushProjects();
      expect(files.get(projects.id!)).toMatchObject({ layoutPresetId: 'later' });
      expect(aside).toEqual([expect.objectContaining({ timeline })]);
    }
    await leave();
    expect(onDisk()).toContainEqual(timeline);
    expect(projects.name).toBe('Song 2');
    expect(toasts).toEqual([
      'The version “Song” was deleted. Your changes to it are saved as a new version, “Song 2”.',
    ]);
  },
);

it('keeps the edits made before and after the time line is made again when their version was deleted elsewhere', async () => {
  const { projects, state, timeline, files, metas, aside, leave } = await opened();
  const deleted = projects.id!;
  files.delete(deleted);
  metas.delete(deleted);
  expect(state.commit({ timeline }, 'Add a text').ok).toBe(true);
  expect(projects.attach(SLOWER, context, LOAD_LOOK).instead).toBe('timeline');
  state.commit({ layoutPresetId: 'later' }, 'Edit');
  await flushProjects();
  await leave();
  expect(files.get(projects.id!)).toMatchObject({ layoutPresetId: 'later' });
  expect(aside).toEqual([expect.objectContaining({ timeline })]);
  expect(toasts).toEqual([
    'The version “Song” was deleted. Your changes to it are saved as a new version, “Song 2”. Those made before its timeline was made again are kept beside it, with “.damaged” at the end of the file’s name.',
  ]);
});

it.each(['leaves', 'edits again'] as const)(
  'keeps the edits made before the time line is made again when their version was written elsewhere, then %s',
  async (then) => {
    const { projects, state, timeline, onDisk, files, changedElsewhere, aside, leave } =
      await opened();
    const theirs = projects.id!;
    const before = files.get(theirs);
    changedElsewhere.add(theirs);
    expect(state.commit({ timeline }, 'Add a text').ok).toBe(true);
    expect(projects.attach(SLOWER, context, LOAD_LOOK).instead).toBe('timeline');
    if (then === 'edits again') state.commit({ layoutPresetId: 'later' }, 'Edit');
    await flushProjects();
    await leave();
    expect(files.get(theirs)).toBe(before);
    expect(projects.id).not.toBe(theirs);
    expect(projects.name).toBe('Song 2');
    expect(onDisk()).toContainEqual(timeline);
    if (then === 'edits again') {
      expect(files.get(projects.id!)).toMatchObject({ layoutPresetId: 'later' });
      expect(aside).toEqual([expect.objectContaining({ timeline })]);
    } else {
      expect(files.get(projects.id!)).toMatchObject({ timeline });
    }
    const besides =
      then === 'edits again'
        ? ' Those made before its timeline was made again are kept beside it, with “.damaged” at the end of the file’s name.'
        : '';
    expect(toasts).toEqual([
      `“Song” was changed on another computer, so your changes are saved as a new version, “Song 2”.${besides}`,
    ]);
  },
);

it('only renames the file of a version whose writes failed when its time line was made again', async () => {
  const { projects, state, timeline, refuse, files, metas, aside, leave } = await opened();
  const id = projects.id!;
  refuse.add(id);
  expect(state.commit({ timeline }, 'Add a text').ok).toBe(true);
  await vi.advanceTimersByTimeAsync(1100);
  expect(projects.attach(SLOWER, context, LOAD_LOOK).instead).toBe('timeline');
  await projects.file.rename('Renamed');
  refuse.delete(id);
  await leave();
  expect(aside).toEqual([]);
  expect(files.get(id)).toMatchObject({ timeline });
  expect(metas.get(id)!.name).toBe('Renamed');
});

describe('the name of a version whose time line was made again, when the file is set aside', () => {
  const remade = async () => {
    const made = await opened();
    const { projects, state, timeline } = made;
    expect(state.commit({ timeline }, 'Add a text').ok).toBe(true);
    await flushProjects();
    expect(projects.attach(SLOWER, context, LOAD_LOOK).instead).toBe('timeline');
    state.commit({ layoutPresetId: 'later' }, 'Edit');
    return { ...made, id: projects.id! };
  };

  it('is the one it was given elsewhere while the write waited', async () => {
    const { projects, metas, files, aside, timeline, id, leave } = await remade();
    metas.set(id, { ...metas.get(id)!, name: 'Renamed elsewhere' });
    await flushProjects();
    expect(aside).toEqual([expect.objectContaining({ timeline })]);
    expect(files.get(id)).toMatchObject({ layoutPresetId: 'later' });
    expect(metas.get(id)!.name).toBe('Renamed elsewhere');
    expect(projects.name).toBe('Renamed elsewhere');
    await leave();
  });

  it.each([
    ['before it is set aside', ['failAside']],
    ['after it was set aside', ['fail']],
    ['while the write and the rename both fail', ['failAside', 'fail']],
  ] as const)('is the one it is given here %s', async (_, failing) => {
    const { projects, main, metas, id, leave } = await remade();
    for (const flag of failing) main[flag] = true;
    await vi.advanceTimersByTimeAsync(1100);
    await projects.file.rename('Renamed here');
    expect(projects.name).toBe('Renamed here');
    for (const flag of failing) main[flag] = false;
    await flushProjects();
    expect(metas.get(id)!.name).toBe('Renamed here');
    expect(projects.name).toBe('Renamed here');
    await leave();
  });

  it('is the next free one after the name it was given elsewhere when another version took that', async () => {
    const { projects, metas, files, id, leave } = await remade();
    metas.set(id, { ...metas.get(id)!, name: 'Renamed elsewhere' });
    files.set('cccccccccccc', {});
    metas.set('cccccccccccc', { ...OTHER_META, name: 'Renamed elsewhere' });
    await flushProjects();
    expect(metas.get(id)!.name).toBe('Renamed elsewhere 2');
    expect(projects.name).toBe('Renamed elsewhere 2');
    await leave();
  });

  it.each([
    ['is taken by another version', OTHER_META.name, null, 'failAside'],
    ['is not a name', 'Renamed here', 'BAD_REQUEST', 'failAside'],
    ['is not a name, after the file was set aside', 'Renamed here', 'BAD_REQUEST', 'fail'],
    ['fails in a way no write does', 'Renamed here', 'INTERNAL', 'failAside'],
  ] as const)('stays when the name %s', async (_, name, code, failing) => {
    const { projects, main, metas, id, leave } = await remade();
    main[failing] = true;
    main.renameError = code;
    await vi.advanceTimersByTimeAsync(1100);
    await expect(projects.file.rename(name)).rejects.toMatchObject({
      code: code ?? 'CONFLICT',
    });
    expect(projects.name).toBe('Song');
    main[failing] = false;
    main.renameError = null;
    await flushProjects();
    expect(metas.get(id)!.name).toBe('Song');
    expect(projects.name).toBe('Song');
    await leave();
  });

  it('is the one it has when its file is set aside again, after it was given one here', async () => {
    const { projects, main, metas, state, id, leave } = await remade();
    main.failAside = true;
    main.fail = true;
    await vi.advanceTimersByTimeAsync(1100);
    await projects.file.rename('Renamed here');
    main.failAside = false;
    main.fail = false;
    await flushProjects();
    expect(metas.get(id)!.name).toBe('Renamed here');
    const again = withElement(state.committed.timeline, 'text', null, MAX_VIDEO_MS - 6000);
    expect(state.commit({ timeline: again.timeline }, 'Add a text').ok).toBe(true);
    await flushProjects();
    const slowest = { ...FACTS, play: { ...FACTS.play, clockRate: 0.25 } };
    expect(projects.attach(slowest, context, LOAD_LOOK).instead).toBe('timeline');
    state.commit({ layoutPresetId: 'last' }, 'Edit');
    metas.set(id, { ...metas.get(id)!, name: 'Renamed elsewhere' });
    await flushProjects();
    expect(metas.get(id)!.name).toBe('Renamed elsewhere');
    await leave();
  });
});

it('says once that the edits of a deleted version are kept beside the new one', async () => {
  const { projects, state, timeline, files, metas, changedElsewhere, leave } = await opened();
  const deleted = projects.id!;
  files.delete(deleted);
  metas.delete(deleted);
  expect(state.commit({ timeline }, 'Add a text').ok).toBe(true);
  expect(projects.attach(SLOWER, context, LOAD_LOOK).instead).toBe('timeline');
  state.commit({ layoutPresetId: 'later' }, 'Edit');
  await flushProjects();
  expect(toasts).toHaveLength(1);
  changedElsewhere.add(projects.id!);
  state.commit({ layoutPresetId: 'last' }, 'Edit');
  await flushProjects();
  await leave();
  expect(files.get(projects.id!)).toMatchObject({ layoutPresetId: 'last' });
  expect(toasts.slice(1)).toEqual([
    '“Song 2” was changed on another computer, so your changes are saved as a new version, “Song 3”.',
  ]);
});

it.each(['by a step', 'twice'] as const)(
  'keeps the edits of a version deleted elsewhere when the play changes %s before they are sent',
  async (how) => {
    const { projects, state, timeline, onDisk, files, metas, leave } = await opened();
    const deleted = projects.id!;
    files.delete(deleted);
    metas.delete(deleted);
    expect(state.commit({ timeline }, 'Add a text').ok).toBe(true);
    if (how === 'by a step') {
      const skipIntro = !state.committed.skipIntro;
      state.commit({ skipIntro }, 'Skip intro');
      expect(projects.attach(SLOWER, context, { ...LOAD_LOOK, skipIntro }).instead).toBe('step');
    } else {
      expect(projects.attach(SLOWER, context, LOAD_LOOK).instead).toBe('timeline');
      const again = withElement(state.committed.timeline, 'text', null, MAX_VIDEO_MS - 6000);
      expect(state.commit({ timeline: again.timeline }, 'Add a text').ok).toBe(true);
      const slowest = { ...FACTS, play: { ...FACTS.play, clockRate: 0.25 } };
      expect(projects.attach(slowest, context, LOAD_LOOK).instead).toBe('timeline');
      await leave();
      expect(onDisk()).toContainEqual(again.timeline);
    }
    await leave();
    expect(onDisk()).toContainEqual(timeline);
    expect(toasts).toEqual([
      expect.stringMatching(
        /^The version “.+” was deleted\. Your changes to it are saved as a new version/,
      ),
    ]);
  },
);
