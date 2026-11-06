/** How the page writes the projects as files and reads them back. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SCENE_STYLE } from '@ord/core';
import type { ProjectMeta } from '@ord/core';
import {
  flushProjects,
  loadStoredProject,
  onWriteStatus,
  saveProject,
  writeStatusOf,
} from '../src/studio/project-files.ts';
import { saveProblem } from '../src/save-problems.ts';
import { ProjectHost, projectOfPlay } from '../src/studio/project-host.ts';
import { settingsScenes } from '../src/studio/project.ts';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import { FACTS } from './project-fixtures.ts';

const AUTO_KEY = `auto:${'b'.repeat(32)}`;
const META: ProjectMeta = { title: 'Song', subtitle: 'Auto', beatmapMd5: null };

interface Call {
  channel: string;
  request: { key: string; project?: unknown };
}

/** A page whose main process keeps projects in memory; `fail` makes the writes fail. */
function page() {
  const calls: Call[] = [];
  const files = new Map<string, unknown>();
  const state: {
    fail: boolean;
    damaged: boolean;
    failGet: boolean;
    failAside: boolean;
    asideGate: Promise<void> | null;
  } = { fail: false, damaged: false, failGet: false, failAside: false, asideGate: null };
  const ord = {
    invoke: async (channel: string, request: Call['request']) => {
      calls.push({ channel, request });
      if (channel === 'projects.save') {
        if (state.fail) return { ok: false, error: { code: 'WRITE_FAILED', message: 'read-only' } };
        files.set(request.key, request.project);
        return { ok: true, value: null };
      }
      if (channel === 'projects.setAside') {
        await state.asideGate;
        if (state.failAside) return { ok: false, error: { code: 'INTERNAL', message: 'busy' } };
        files.delete(request.key);
        return { ok: true, value: { fileName: 'abc.json.damaged' } };
      }
      if (channel === 'projects.get') {
        if (state.failGet) return { ok: false, error: { code: 'INTERNAL', message: 'busy' } };
        if (state.damaged) return { ok: true, value: { status: 'damaged' } };
        return files.has(request.key)
          ? {
              ok: true,
              value: { status: 'ok', project: files.get(request.key), meta: META, modifiedAt: 1 },
            }
          : { ok: true, value: { status: 'missing' } };
      }
      throw new Error(channel);
    },
    on: () => () => {},
  };
  const listeners: Array<() => void> = [];
  (globalThis as unknown as { window: unknown }).window = {
    ord,
    addEventListener: (_event: string, listener: () => void) => listeners.push(listener),
  };
  return { calls, files, state, listeners };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(async () => {
  await flushProjects();
  vi.useRealTimers();
  delete (globalThis as unknown as { window?: unknown }).window;
});

const saves = (calls: Call[]) => calls.filter((call) => call.channel === 'projects.save');

describe('writing projects', () => {
  it('collects changes: a project edited all the time is written once a second, the latest', async () => {
    const { calls, files } = page();
    for (let i = 0; i < 20; i++) saveProject('replay:a', META, { i });
    saveProject('replay:b', META, { b: 1 });
    expect(saves(calls)).toEqual([]);
    await vi.advanceTimersByTimeAsync(1100);
    expect(saves(calls)).toHaveLength(2);
    expect(files.get('replay:a')).toEqual({ i: 19 });
    saveProject('replay:a', META, { i: 20 });
    await vi.advanceTimersByTimeAsync(1100);
    expect(files.get('replay:a')).toEqual({ i: 20 });
    expect(saves(calls)).toHaveLength(3);
  });

  it('writes what is waiting at once on a flush, and when the page is hidden', async () => {
    const { calls, listeners } = page();
    saveProject('replay:a', META, { x: 1 });
    await flushProjects();
    expect(saves(calls)).toHaveLength(1);
    saveProject('replay:a', META, { x: 2 });
    for (const listener of listeners) listener();
    await vi.advanceTimersByTimeAsync(0);
    expect(saves(calls)).toHaveLength(2);
  });

  it('writes the project as it was when saved, not as it was edited on', async () => {
    const { files } = page();
    const project = { list: [1] };
    saveProject('replay:a', META, project);
    project.list.push(2);
    await flushProjects();
    expect(files.get('replay:a')).toEqual({ list: [1] });
  });

  it('shows a failed write for as long as it lasts, keeps the project in memory, and writes it with the next change', async () => {
    const { calls, files, state } = page();
    state.fail = true;
    saveProject('replay:a', META, { v: 1 });
    await flushProjects();
    saveProject('replay:a', META, { v: 2 });
    await flushProjects();
    expect(saveProblem()?.short).toBe('Not saved — the library folder cannot be written.');
    expect(saveProblem()?.detail).toMatch(/could not be saved \(read-only\)/);
    // Shown for as long as it lasts, and gone once it is written.
    expect(saveProblem()).not.toBeNull();
    // Opening it again gives what was not written.
    const reopened = await loadStoredProject('replay:a');
    expect(reopened).toMatchObject({ status: 'ok', project: { v: 2 } });
    expect(files.size).toBe(0);
    state.fail = false;
    saveProject('replay:a', META, { v: 3 });
    await flushProjects();
    expect(files.get('replay:a')).toEqual({ v: 3 });
    expect(saveProblem()).toBeNull();
    expect(saves(calls).length).toBeGreaterThanOrEqual(3);
    // A failure after a success is shown again.
    state.fail = true;
    saveProject('replay:a', META, { v: 4 });
    await flushProjects();
    expect(saveProblem()).not.toBeNull();
    state.fail = false;
  });

  it('writes nothing in a plain browser', () => {
    (globalThis as unknown as { window: unknown }).window = {};
    saveProject('replay:a', META, { v: 1 });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('what is known of the writes of a project', () => {
  it('has a change unwritten until it is written, then dates the write', async () => {
    page();
    const key = 'replay:status-a';
    expect(writeStatusOf(key)).toEqual({ unwritten: false, savedAt: null, failed: false });
    const seen: boolean[] = [];
    const stop = onWriteStatus(() => seen.push(writeStatusOf(key).unwritten));
    saveProject(key, META, { v: 1 });
    expect(writeStatusOf(key).unwritten).toBe(true);
    await vi.advanceTimersByTimeAsync(1100);
    const done = writeStatusOf(key);
    expect(done.unwritten).toBe(false);
    expect(done.failed).toBe(false);
    // Dated when the write was over, a moment before now.
    expect(done.savedAt).toBeGreaterThanOrEqual(Date.now() - 1100);
    expect(done.savedAt).toBeLessThanOrEqual(Date.now());
    // Told when the change came, and when its write was over.
    expect(seen[0]).toBe(true);
    expect(seen.at(-1)).toBe(false);
    stop();
    // Another project's status is its own.
    expect(writeStatusOf('replay:status-other').savedAt).toBeNull();
  });

  it('says a write failed, keeps the change unwritten, and clears it with the next success', async () => {
    const { state } = page();
    const key = 'replay:status-b';
    state.fail = true;
    saveProject(key, META, { v: 1 });
    await flushProjects();
    expect(writeStatusOf(key)).toMatchObject({ failed: true, unwritten: true });
    state.fail = false;
    await flushProjects();
    expect(writeStatusOf(key)).toMatchObject({ failed: false, unwritten: false });
    expect(writeStatusOf(key).savedAt).not.toBeNull();
  });
});

describe('reading projects', () => {
  it('waits for a write under way, so that what was saved is what is read', async () => {
    const { files } = page();
    saveProject('replay:a', META, { v: 1 });
    const flushing = flushProjects();
    const read = loadStoredProject('replay:a');
    await flushing;
    expect(await read).toMatchObject({ status: 'ok', project: { v: 1 } });
    expect(files.get('replay:a')).toEqual({ v: 1 });
  });
});

describe('a project host', () => {
  const host = () =>
    new ProjectHost(
      AUTO_KEY,
      settingsScenes({ scenes: DEFAULT_SCENE_STYLE }),
      () => DEFAULT_TIMELINE_RULES,
      () => 1000 / 60,
      (opened) => Promise.resolve(opened),
      () => META,
    );
  const context = () => ({ mediaLengths: new Map(), resolvedRects: new Map() });

  it('keeps nothing of a play only watched; its first change is kept, described as the list shows it', async () => {
    const { calls, files } = page();
    const projects = host();
    await projects.ready();
    projects.attach(FACTS, context);
    await flushProjects();
    expect(files.has(AUTO_KEY)).toBe(false);
    expect(saves(calls)).toHaveLength(0);
    projects.state!.commit({ edited: true }, 'Edit');
    await flushProjects();
    expect(files.has(AUTO_KEY)).toBe(true);
    expect(saves(calls)[0]!.request).toMatchObject({ key: AUTO_KEY, meta: META });
  });

  it('keeps the project of a play not changed when asked to', async () => {
    const { files } = page();
    const projects = host();
    await projects.ready();
    await projects.keep();
    expect(files.has(AUTO_KEY)).toBe(false);
    projects.attach(FACTS, context);
    await projects.keep();
    expect(files.has(AUTO_KEY)).toBe(true);
  });

  it('does not keep the time line fitted again to a play that changed', async () => {
    const { files } = page();
    const projects = host();
    await projects.ready();
    projects.attach(FACTS, context);
    projects.state!.commit({ edited: true }, 'Edit');
    await flushProjects();
    const written = JSON.stringify(files.get(AUTO_KEY));
    const longer = { ...FACTS, play: { ...FACTS.play, end: FACTS.play.end + 5000 } };
    expect(projects.attach(longer, context).origin).toBe('fitted');
    await flushProjects();
    expect(JSON.stringify(files.get(AUTO_KEY))).toBe(written);
  });

  it('opens what was saved, and tells when the saved file could not be read', async () => {
    const { state } = page();
    const first = host();
    await first.ready();
    first.attach(FACTS, context);
    first.state!.commit({ edited: true }, 'Edit');
    await flushProjects();
    const second = host();
    await second.ready();
    expect(second.attach(FACTS, context).origin).toBe('kept');
    expect(second.state!.project.edited).toBe(true);
    state.damaged = true;
    const third = host();
    await third.ready();
    const attached = third.attach(FACTS, context);
    expect(attached.origin).toBe('new');
    expect(attached.notes.join(' ')).toMatch(/could not be read/);
  });

  it('sets an unusable saved project aside before a new one is written over it', async () => {
    const { calls, files } = page();
    files.set(AUTO_KEY, { layout: 5 });
    const projects = host();
    await projects.ready();
    const attached = projects.attach(FACTS, context);
    projects.state!.commit({ edited: true }, 'Edit');
    await flushProjects();
    expect(attached.origin).toBe('new');
    expect(attached.notes.join(' ')).toMatch(/could not be used.*kept as abc\.json\.damaged/);
    const order = calls.map((call) => call.channel);
    expect(order.indexOf('projects.setAside')).toBeGreaterThan(-1);
    expect(order.indexOf('projects.setAside')).toBeLessThan(order.indexOf('projects.save'));
  });

  it('sets the file aside before writing over a time line that could not be used', async () => {
    const { calls, files } = page();
    const first = host();
    await first.ready();
    first.attach(FACTS, context);
    first.state!.commit({ edited: true }, 'Edit');
    await flushProjects();
    const stored = files.get(AUTO_KEY) as { timeline: unknown };
    files.set(AUTO_KEY, { ...stored, timeline: { video: [{ id: 'x' }] } });
    calls.length = 0;
    const second = host();
    await second.ready();
    expect(second.attach(FACTS, context).origin).toBe('rebuilt');
    second.state!.commit({ edited: true }, 'Edit');
    await flushProjects();
    const order = calls.map((call) => call.channel);
    expect(order.indexOf('projects.setAside')).toBeLessThan(order.indexOf('projects.save'));
  });

  it('writes nothing over a file until its setting aside has finished, and not at all if that fails', async () => {
    const { calls, files, state } = page();
    const gate: { release: () => void } = { release: () => {} };
    state.asideGate = new Promise<void>((resolve) => {
      gate.release = resolve;
    });
    const first = host();
    await first.ready();
    first.attach(FACTS, context);
    first.state!.commit({ edited: true }, 'Edit');
    await flushProjects();
    const stored = files.get(AUTO_KEY) as { timeline: unknown };
    files.set(AUTO_KEY, { ...stored, timeline: { video: [{ id: 'x' }] } });
    const second = host();
    await second.ready();
    calls.length = 0;
    second.attach(FACTS, context);
    second.state!.commit({ edited: true }, 'Edit');
    const flushing = flushProjects();
    await vi.advanceTimersByTimeAsync(20);
    // The file is being set aside: the new project is not sent yet.
    expect(calls.map((call) => call.channel)).toEqual(['projects.setAside']);
    gate.release();
    await flushing;
    expect(calls.map((call) => call.channel)).toEqual(['projects.setAside', 'projects.save']);
    // A failing set aside: nothing is written over the file, and the page says so.
    files.set(AUTO_KEY, { ...stored, timeline: { video: [{ id: 'x' }] } });
    state.asideGate = null;
    state.failAside = true;
    const third = host();
    await third.ready();
    calls.length = 0;
    third.attach(FACTS, context);
    third.state!.commit({ edited: true }, 'Edit');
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

  it('does not keep a failed start: asking again tries again', async () => {
    const { state } = page();
    const projects = host();
    state.failGet = true;
    await expect(projects.ready()).rejects.toThrow();
    state.failGet = false;
    await projects.ready();
    expect(projects.attach(FACTS, context).origin).toBe('new');
  });
});

describe('the project of a play', () => {
  it('is the play’s own, or a copy opened by its key, titled as such in the list', () => {
    const own = projectOfPlay({ replay: null, beatmapMd5: 'c'.repeat(32), title: 'Song' });
    expect(own.key).toBe(`auto:${'c'.repeat(32)}`);
    expect(own.describe().title).toBe('Song');
    const copy = projectOfPlay({
      replay: null,
      beatmapMd5: 'c'.repeat(32),
      title: 'Song',
      projectKey: `auto:${'c'.repeat(32)}~3`,
    });
    expect(copy.describe()).toMatchObject({ title: 'Song (copy 3)', subtitle: 'Auto' });
  });
});
