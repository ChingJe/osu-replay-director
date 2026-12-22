/** A version whose file holds a time line that cannot be used: the file stays until an edit is written over it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, MAX_VIDEO_MS } from '@ord/core/edit';
import {
  flushProjects,
  pendingProjects,
  saveProject,
  writeStatusOf,
} from '../src/project/project-files.ts';
import type { StudioProject } from '../src/project/project.ts';
import { saveProblem } from '../src/save-problems.ts';
import { ProjectHost } from '../src/studio/versions/project-host.ts';
import { FACTS, LOAD_LOOK, withElement } from './project-fixtures.ts';
import { ID_A, ID_B, META, OTHER_META, PLAY, page } from './project-files-fake.ts';
import type { Call } from './project-files-fake.ts';

const toasts: string[] = [];
vi.mock('../src/ui/toast.ts', () => ({
  showToast: (message: string) => {
    toasts.push(message);
    return { dismiss: () => {} };
  },
}));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(async () => {
  await flushProjects();
  vi.useRealTimers();
  delete (globalThis as unknown as { window?: unknown }).window;
});

const saves = (calls: Call[]) => calls.filter((call) => call.channel === 'projects.save');

const hosts: ProjectHost[] = [];
afterEach(() => {
  for (const made of hosts.splice(0)) made.dispose();
});
const host = (id?: string) => {
  const made = new ProjectHost(
    { play: PLAY, id },
    builtinSceneLooks(),
    () => DEFAULT_TIMELINE_RULES,
    () => 1000 / 60,
    (opened) => Promise.resolve(opened),
    () => ({ title: 'Song', subtitle: 'Auto', beatmapMd5: null }),
  );
  hosts.push(made);
  return made;
};
const context = () => ({ mediaLengths: new Map(), resolvedRects: new Map() });

describe('a version whose time line could not be used', () => {
  /** The version ID_A of the play, with a time line the studio cannot use, and the usable ID_B. */
  const unusable = async () => {
    const fake = page();
    toasts.length = 0;
    const made = host();
    await made.ready();
    made.attach(FACTS, context, LOAD_LOOK);
    const project = JSON.parse(JSON.stringify(made.state!.committed)) as { timeline: unknown };
    fake.files.set(ID_A, { ...project, timeline: { video: [{ id: 'x' }] } });
    fake.metas.set(ID_A, { ...META, name: 'Mine' });
    fake.files.set(ID_B, project);
    fake.metas.set(ID_B, OTHER_META);
    const before = JSON.stringify(fake.files.get(ID_A));
    const kept = () => JSON.stringify(fake.files.get(ID_A)) === before;
    const changes = () =>
      fake.calls
        .map((call) => call.channel)
        .filter((channel) => channel !== 'projects.list' && channel !== 'projects.get');
    return { ...fake, kept, changes };
  };

  const opened = async (id: string) => {
    const projects = host(id);
    await projects.ready();
    const { origin, instead } = projects.attach(FACTS, context, LOAD_LOOK);
    return { projects, origin, instead };
  };

  it('stays in its file and in the list when it is only opened and left', async () => {
    const { kept, changes } = await unusable();
    const { projects, origin, instead } = await opened(ID_A);
    expect({ origin, instead }).toEqual({ origin: 'rebuilt', instead: 'timeline' });
    // A measure of the sound is no edit.
    projects.state!.setLoudness({ key: 'mix', lufs: -14, peak: -1 });
    projects.dispose();
    await flushProjects();
    expect(changes()).toEqual([]);
    expect(kept()).toBe(true);
  });

  it('is set aside for the first edit, which makes the file, and later edits replace that', async () => {
    const { files, calls, changes } = await unusable();
    const { projects } = await opened(ID_A);
    projects.state!.setLoudness({ key: 'mix', lufs: -14, peak: -1 });
    projects.state!.commit({ layoutPresetId: 'one' }, 'Edit');
    await flushProjects();
    expect(files.get(ID_A)).toMatchObject({ layoutPresetId: 'one', loudness: { key: 'mix' } });
    projects.state!.commit({ layoutPresetId: 'two' }, 'Edit');
    await flushProjects();
    expect(changes().filter((channel) => channel === 'projects.setAside')).toHaveLength(1);
    expect(changes()[0]).toBe('projects.setAside');
    expect(saves(calls)[0]!.request).toMatchObject({ create: true, meta: { name: 'Mine' } });
    expect(saves(calls).at(-1)!.request.create).toBe(false);
  });

  it('is told and kept the same way when it is opened in place of another version', async () => {
    const { files, kept, changes } = await unusable();
    const { projects } = await opened(ID_B);
    await projects.file.switchTo(ID_A);
    expect(projects.id).toBe(ID_A);
    expect(toasts).toEqual([expect.stringContaining('could not be used')]);
    // Going back to the other version writes nothing over it either.
    await projects.file.switchTo(ID_B);
    await flushProjects();
    expect(changes()).toEqual([]);
    expect(kept()).toBe(true);
    await projects.file.switchTo(ID_A);
    projects.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
    await flushProjects();
    expect(changes()).toEqual(['projects.setAside', 'projects.save']);
    expect(files.get(ID_A)).toMatchObject({ layoutPresetId: 'edited' });
  });

  it('is left too when it is good and another part of the project is not', async () => {
    const { files, metas, changes } = await unusable();
    const good = files.get(ID_B) as Record<string, unknown>;
    files.set(ID_A, { ...good, media: [{ sha256: 'nope' }] });
    const before = JSON.stringify(files.get(ID_A));
    const { projects, origin, instead } = await opened(ID_A);
    expect({ origin, instead }).toEqual({ origin: 'new', instead: 'project' });
    expect(projects.name).toBe('Mine');
    projects.dispose();
    // Picked in the version menu: it is refused, and stays there.
    const other = await opened(ID_B);
    await expect(other.projects.file.switchTo(ID_A)).rejects.toThrow('left as it is');
    expect(other.projects.id).toBe(ID_B);
    await flushProjects();
    expect(changes()).toEqual([]);
    expect(JSON.stringify(files.get(ID_A))).toBe(before);
    expect(metas.get(ID_A)!.name).toBe('Mine');
  });

  it('is renamed in its file, and with an edit waiting in the file made for it', async () => {
    const { metas, files, kept, changes } = await unusable();
    const { projects } = await opened(ID_A);
    await projects.file.rename('Renamed');
    expect(changes()).toEqual(['projects.rename']);
    expect(kept()).toBe(true);
    projects.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
    await projects.file.rename('Renamed again');
    expect(changes().slice(1)).toEqual(['projects.setAside', 'projects.save', 'projects.rename']);
    expect(files.get(ID_A)).toMatchObject({ layoutPresetId: 'edited' });
    expect(metas.get(ID_A)!.name).toBe('Renamed again');
    expect(projects.name).toBe('Renamed again');
  });

  it('is set aside for the first edit too when its upgrade was written after it was opened', async () => {
    const { files, changes } = await unusable();
    // The upgrade of a project an earlier version wrote: queued by reading it.
    saveProject(ID_A, { ...META, name: 'Mine' }, files.get(ID_A), false, true);
    const { projects, origin } = await opened(ID_A);
    expect(origin).toBe('rebuilt');
    await flushProjects();
    expect(changes()).toEqual(['projects.save']);
    projects.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
    await flushProjects();
    expect(changes().slice(1)).toEqual(['projects.setAside', 'projects.save']);
  });

  it('is set aside too when the play changes to one its time line cannot be fitted to', async () => {
    const { calls, files, aside } = page();
    const projects = host();
    await projects.ready();
    const { state } = projects.attach(FACTS, context, LOAD_LOOK);
    // A text so near the longest a video may be that the play at half the speed moves it past that.
    const { timeline } = withElement(state.committed.timeline, 'text', null, MAX_VIDEO_MS - 6000);
    expect(state.commit({ timeline }, 'Add a text').ok).toBe(true);
    await flushProjects();
    calls.length = 0;
    const skipIntro = !state.committed.skipIntro;
    state.commit({ skipIntro }, 'Skip intro');
    const slower = { ...FACTS, play: { ...FACTS.play, clockRate: 0.5 } };
    expect(projects.attach(slower, context, { ...LOAD_LOOK, skipIntro })).toMatchObject({
      origin: 'rebuilt',
      instead: 'step',
    });
    await flushProjects();
    // The step (not written yet) is in the copy that is kept, with the time line it was made on.
    expect(calls.map((call) => call.channel)).toEqual([
      'projects.save',
      'projects.setAside',
      'projects.save',
    ]);
    expect(aside).toEqual([expect.objectContaining({ timeline, skipIntro })]);
    expect(files.has(projects.id!)).toBe(true);
    // One undo gives back the time line and the setting.
    state.undo();
    expect(state.committed.timeline).toEqual(timeline);
  });

  it.each([
    ['that replaces the file of the version', true],
    ['that makes the file of a new version', false],
  ])('is kept beside the new one when the write %s is on its way', async (_name, hasFile) => {
    const { files, aside, state: main } = page();
    const projects = host();
    await projects.ready();
    const { state } = projects.attach(FACTS, context, LOAD_LOOK);
    if (hasFile) {
      state.commit({ layoutPresetId: 'edited' }, 'Edit');
      await flushProjects();
    }
    const { timeline } = withElement(state.committed.timeline, 'text', null, MAX_VIDEO_MS - 6000);
    state.commit({ timeline }, 'Add a text');
    const skipIntro = !state.committed.skipIntro;
    state.commit({ skipIntro }, 'Skip intro');
    let release = (): void => {};
    main.saveGate = new Promise((resolve) => (release = resolve));
    await vi.advanceTimersByTimeAsync(1100);
    const slower = { ...FACTS, play: { ...FACTS.play, clockRate: 0.5 } };
    expect(projects.attach(slower, context, { ...LOAD_LOOK, skipIntro }).origin).toBe('rebuilt');
    main.saveGate = null;
    release();
    await flushProjects();
    expect(aside).toEqual([expect.objectContaining({ timeline })]);
    expect(files.get(projects.id!)).toMatchObject({ skipIntro });
    // The edits after it replace the file made for it.
    state.commit({ layoutPresetId: 'later' }, 'Edit');
    await flushProjects();
    expect(aside).toHaveLength(1);
    expect(files.get(projects.id!)).toMatchObject({ layoutPresetId: 'later' });
  });

  it('sets the file aside before writing over a time line that could not be used', async () => {
    const { calls, files } = page();
    const first = host();
    await first.ready();
    first.attach(FACTS, context, LOAD_LOOK);
    first.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
    await flushProjects();
    const id = first.id!;
    const stored = files.get(id) as { timeline: unknown };
    files.set(id, { ...stored, timeline: { video: [{ id: 'x' }] } });
    calls.length = 0;
    const second = host();
    await second.ready();
    expect(second.attach(FACTS, context, LOAD_LOOK).origin).toBe('rebuilt');
    second.state!.commit({ layoutPresetId: 'edited again' }, 'Edit');
    await flushProjects();
    const order = calls.map((call) => call.channel);
    expect(order.indexOf('projects.setAside')).toBeLessThan(order.indexOf('projects.save'));
    expect(saves(calls).at(-1)!.request).toMatchObject({ id, create: true });
  });

  it('writes nothing over a file until its setting aside has finished, and not at all if that fails', async () => {
    const { calls, files, state } = page();
    const gate: { release: () => void } = { release: () => {} };
    state.asideGate = new Promise<void>((resolve) => {
      gate.release = resolve;
    });
    const first = host();
    await first.ready();
    first.attach(FACTS, context, LOAD_LOOK);
    first.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
    await flushProjects();
    const id = first.id!;
    const stored = files.get(id) as { timeline: unknown };
    files.set(id, { ...stored, timeline: { video: [{ id: 'x' }] } });
    const second = host();
    await second.ready();
    calls.length = 0;
    second.attach(FACTS, context, LOAD_LOOK);
    second.state!.commit({ layoutPresetId: 'edited again' }, 'Edit');
    const flushing = flushProjects();
    await vi.advanceTimersByTimeAsync(20);
    // The file is being set aside: the new project is not sent yet.
    expect(calls.map((call) => call.channel)).toEqual(['projects.setAside']);
    gate.release();
    await flushing;
    expect(calls.map((call) => call.channel)).toEqual(['projects.setAside', 'projects.save']);
    // A failing set aside: nothing is written over the file, and the page says so.
    files.set(id, { ...stored, timeline: { video: [{ id: 'x' }] } });
    state.asideGate = null;
    state.failAside = true;
    const third = host();
    await third.ready();
    calls.length = 0;
    third.attach(FACTS, context, LOAD_LOOK);
    third.state!.commit({ layoutPresetId: 'edited again' }, 'Edit');
    await flushProjects();
    expect(calls.map((call) => call.channel)).toEqual(['projects.setAside']);
    expect(saveProblem()).not.toBeNull();
    // Tried again by the next write, which then goes through.
    state.failAside = false;
    await flushProjects();
    expect(calls.map((call) => call.channel)).toEqual([
      'projects.setAside',
      'projects.setAside',
      'projects.save',
    ]);
    expect(saveProblem()).toBeNull();
  });
});

describe('a write that is waiting while another is on its way', () => {
  const ONE = {};
  const TWO = {};
  type Asked = [create: boolean, keepTime: boolean, setAside: object | null];
  const EDIT: Asked = [false, false, null];
  const NEW: Asked = [true, false, null];
  const remade = (whose: object): Asked => [true, false, whose];
  const SAVE = ['projects.save'];
  const REMAKE = ['projects.setAside', 'projects.save'];

  // What was sent, whether the project has a file by then, what waits, and what is done for that.
  const PAIRS: [string, Asked, boolean, string, Asked, string[]][] = [
    ['an edit', EDIT, true, 'an edit', EDIT, SAVE],
    ['an edit', EDIT, true, 'a measure', [false, true, null], SAVE],
    ['an edit', EDIT, true, 'a time line made again', remade(ONE), REMAKE],
    ['an upgrade', [false, true, null], true, 'a time line made again', remade(ONE), REMAKE],
    ['a new file', NEW, false, 'an edit asked for as a new file', NEW, SAVE],
    ['a new file', NEW, false, 'a time line made again', remade(ONE), REMAKE],
    ['a time line made again', remade(ONE), true, 'an edit of it', remade(ONE), SAVE],
    ['a time line made again', remade(ONE), true, 'one made again since', remade(TWO), REMAKE],
  ];
  it.each(PAIRS)(
    '%s (%j, file: %s), then %s (%j)',
    async (_a, sent, hasFile, _b, waiting, done) => {
      const { calls, files, state, aside } = page();
      if (hasFile) files.set(ID_A, { v: 0 });
      saveProject(ID_A, META, { v: 1 }, ...sent);
      let release = (): void => {};
      state.saveGate = new Promise((resolve) => (release = resolve));
      await vi.advanceTimersByTimeAsync(1100);
      calls.length = 0;
      saveProject(ID_A, META, { v: 2 }, ...waiting);
      state.saveGate = null;
      release();
      await flushProjects();
      expect(calls.map((call) => call.channel)).toEqual(done);
      expect(calls.at(-1)!.request).toMatchObject({ create: done === REMAKE });
      expect(files.get(ID_A)).toEqual({ v: 2 });
      // What the write on its way had is kept beside the file when that is made again.
      if (done === REMAKE) expect(aside.at(-1)).toEqual({ v: 1 });
      expect(saveProblem()).toBeNull();
    },
  );

  it('is written after the one on its way when that fails, however often it does', async () => {
    const { calls, files, state, aside } = page();
    files.set(ID_A, { v: 0 });
    saveProject(ID_A, META, { v: 1 }, ...EDIT);
    let release = (): void => {};
    state.saveGate = new Promise((resolve) => (release = resolve));
    state.fail = true;
    await vi.advanceTimersByTimeAsync(1100);
    saveProject(ID_A, META, { v: 2 }, ...remade(ONE));
    // An edit of the time line made again is part of it, and not of what goes before.
    saveProject(ID_A, META, { v: 3 }, ...remade(ONE));
    release();
    await vi.advanceTimersByTimeAsync(10);
    state.saveGate = null;
    await flushProjects();
    await flushProjects();
    expect(calls.map((call) => call.channel)).toEqual([...SAVE, ...SAVE, ...SAVE]);
    expect(files.get(ID_A)).toEqual({ v: 0 });
    expect(writeStatusOf(ID_A)).toMatchObject({ unwritten: true, edited: true, failed: true });
    expect(pendingProjects()).toEqual([{ v: 1 }, { v: 3 }]);
    state.fail = false;
    calls.length = 0;
    await flushProjects();
    expect(calls.map((call) => call.channel)).toEqual([...SAVE, ...REMAKE]);
    expect(aside).toEqual([{ v: 1 }]);
    expect(files.get(ID_A)).toEqual({ v: 3 });
    expect(writeStatusOf(ID_A)).toMatchObject({ unwritten: false, failed: false });
  });

  it('is written in the order it came in when the time line is made again twice', async () => {
    const { calls, files, aside } = page();
    saveProject(ID_A, META, { v: 1 }, ...NEW);
    saveProject(ID_A, META, { v: 2 }, ...remade(ONE));
    saveProject(ID_A, META, { v: 3 }, ...remade(TWO));
    await vi.advanceTimersByTimeAsync(1100);
    expect(calls.map((call) => call.channel)).toEqual([...SAVE, ...REMAKE, ...REMAKE]);
    expect(aside).toEqual([{ v: 1 }, { v: 2 }]);
    expect(files.get(ID_A)).toEqual({ v: 3 });
  });
});

describe('edits made before a play their time line cannot be fitted to', () => {
  const FILE = ['a version with a file', 'a new version'] as const;
  /** How far the write of the edits is when the play changes. */
  const WRITE = ['written', 'not sent', 'on its way', 'on its way and fails', 'failed'] as const;
  const PLAY_CHANGE = ['by a step', 'by no step'] as const;
  const THEN = ['nothing', 'edit', 'undo', 'undo and redo', 'save as', 'switch', 'rename'] as const;
  const CASES = FILE.flatMap((file) =>
    WRITE.flatMap((write) =>
      PLAY_CHANGE.flatMap((change) => THEN.map((then) => [file, write, change, then] as const)),
    ),
  );

  it.each(CASES)('are on the disk: %s, %s, changed %s, then %s', async (file, write, how, then) => {
    const { files, metas, aside, state: main } = page();
    const projects = host();
    await projects.ready();
    const { state } = projects.attach(FACTS, context, LOAD_LOOK);
    files.set(ID_B, JSON.parse(JSON.stringify(state.committed)));
    metas.set(ID_B, OTHER_META);
    if (file === 'a version with a file') {
      state.commit({ layoutPresetId: 'first' }, 'Edit');
      await flushProjects();
    }
    // A text so near the longest a video may be that the play at half the speed moves it past that.
    const { timeline } = withElement(state.committed.timeline, 'text', null, MAX_VIDEO_MS - 6000);
    state.commit({ timeline }, 'Add a text');
    const skipIntro = !state.committed.skipIntro;
    const byStep = how === 'by a step';
    if (byStep) state.commit({ skipIntro }, 'Skip intro');
    let release = (): void => {};
    if (write === 'written') await flushProjects();
    else if (write !== 'not sent') {
      main.fail = write !== 'on its way';
      if (write !== 'failed') main.saveGate = new Promise((resolve) => (release = resolve));
      await vi.advanceTimersByTimeAsync(1100);
      if (write === 'failed') main.fail = false;
    }
    const slower = { ...FACTS, play: { ...FACTS.play, clockRate: 0.5 } };
    const look = byStep ? { ...LOAD_LOOK, skipIntro } : LOAD_LOOK;
    expect(projects.attach(slower, context, look)).toMatchObject({
      origin: 'rebuilt',
      instead: byStep ? 'step' : 'timeline',
    });
    const act = async (): Promise<void> => {
      if (then === 'edit') state.commit({ layoutPresetId: 'later' }, 'Edit');
      else if (then.startsWith('undo')) state.undo();
      if (then === 'undo and redo') state.redo();
      if (then === 'save as') await projects.file.saveAs('Another');
      if (then === 'switch') await projects.file.switchTo(ID_B);
      if (then === 'rename') await projects.file.rename('Renamed');
    };
    // A file operation is refused when what waits cannot be written first.
    const acting = act().catch(() => {});
    await vi.advanceTimersByTimeAsync(5);
    release();
    await vi.advanceTimersByTimeAsync(5);
    main.saveGate = null;
    main.fail = false;
    await acting;
    await flushProjects();
    projects.dispose();
    await flushProjects();
    const kept = [...files.values(), ...aside].map(
      (project) => (project as StudioProject).timeline,
    );
    expect(kept).toContainEqual(timeline);
  });

  it('stay the file of the version when it is only renamed after that', async () => {
    const { files, metas, aside } = page();
    const projects = host();
    await projects.ready();
    const { state } = projects.attach(FACTS, context, LOAD_LOOK);
    const { timeline } = withElement(state.committed.timeline, 'text', null, MAX_VIDEO_MS - 6000);
    state.commit({ timeline }, 'Add a text');
    const slower = { ...FACTS, play: { ...FACTS.play, clockRate: 0.5 } };
    expect(projects.attach(slower, context, LOAD_LOOK).instead).toBe('timeline');
    await projects.file.rename('Renamed');
    await flushProjects();
    expect(files.get(projects.id!)).toMatchObject({ timeline });
    expect(metas.get(projects.id!)!.name).toBe('Renamed');
    expect(aside).toEqual([]);
  });

  it('are told of, and kept, when their version was deleted elsewhere', async () => {
    const { files, metas, aside } = page();
    const projects = host();
    await projects.ready();
    const { state } = projects.attach(FACTS, context, LOAD_LOOK);
    state.commit({ layoutPresetId: 'first' }, 'Edit');
    await flushProjects();
    const deleted = projects.id!;
    files.delete(deleted);
    metas.delete(deleted);
    const { timeline } = withElement(state.committed.timeline, 'text', null, MAX_VIDEO_MS - 6000);
    state.commit({ timeline }, 'Add a text');
    await vi.advanceTimersByTimeAsync(1100);
    expect(projects.id).toBeNull();
    const slower = { ...FACTS, play: { ...FACTS.play, clockRate: 0.5 } };
    expect(projects.attach(slower, context, LOAD_LOOK).instead).toBe('timeline');
    // They are the file of the new version, which stays until an edit, as the notice says.
    await flushProjects();
    expect(files.get(projects.id!)).toMatchObject({ timeline });
    state.commit({ layoutPresetId: 'later' }, 'Edit');
    await flushProjects();
    expect(aside).toEqual([expect.objectContaining({ timeline })]);
    expect(files.get(projects.id!)).toMatchObject({ layoutPresetId: 'later' });
  });

  it('are told of without a file when no file is to hold them', async () => {
    const { files, metas, emit } = page();
    const projects = host();
    await projects.ready();
    const { state } = projects.attach(FACTS, context, LOAD_LOOK);
    const { timeline } = withElement(state.committed.timeline, 'text', null, MAX_VIDEO_MS - 6000);
    state.commit({ timeline }, 'Add a text');
    await flushProjects();
    // The version is deleted with all that was in it.
    files.clear();
    metas.clear();
    emit('projects.changed');
    await vi.advanceTimersByTimeAsync(2500);
    expect(projects.id).toBeNull();
    const slower = { ...FACTS, play: { ...FACTS.play, clockRate: 0.5 } };
    expect(projects.attach(slower, context, LOAD_LOOK).instead).toBe('draft');
    await flushProjects();
    expect(files.size).toBe(0);
  });
});
