/** How the page writes the projects as files and reads them back. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SCENE_STYLE } from '@ord/core';
import type { ProjectMeta } from '@ord/core';
import {
  flushProjects,
  loadStoredProject,
  onProjectSaveError,
  saveProject,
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
  const state = { fail: false, damaged: false, failGet: false };
  const ord = {
    invoke: async (channel: string, request: Call['request']) => {
      calls.push({ channel, request });
      if (channel === 'projects.save') {
        if (state.fail) return { ok: false, error: { code: 'WRITE_FAILED', message: 'read-only' } };
        files.set(request.key, request.project);
        return { ok: true, value: null };
      }
      if (channel === 'projects.setAside') {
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

  it('tells a failed write once, keeps the project in memory, and writes it with the next change', async () => {
    const { calls, files, state } = page();
    const told: string[] = [];
    onProjectSaveError((message) => told.push(message));
    state.fail = true;
    saveProject('replay:a', META, { v: 1 });
    await flushProjects();
    saveProject('replay:a', META, { v: 2 });
    await flushProjects();
    expect(told).toHaveLength(1);
    expect(told[0]).toBe('Not saved — the library folder cannot be written.');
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
    // A failure after a success is told again.
    state.fail = true;
    saveProject('replay:a', META, { v: 4 });
    await flushProjects();
    expect(told).toHaveLength(2);
    state.fail = false;
  });

  it('writes nothing in a plain browser', () => {
    (globalThis as unknown as { window: unknown }).window = {};
    saveProject('replay:a', META, { v: 1 });
    expect(vi.getTimerCount()).toBe(0);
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

  it('keeps a new project when the play is attached, described as the list shows it', async () => {
    const { calls, files } = page();
    const projects = host();
    await projects.ready();
    projects.attach(FACTS, context);
    await flushProjects();
    expect(files.has(AUTO_KEY)).toBe(true);
    expect(saves(calls)[0]!.request).toMatchObject({ key: AUTO_KEY, meta: META });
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
    await flushProjects();
    const stored = files.get(AUTO_KEY) as { timeline: unknown };
    files.set(AUTO_KEY, { ...stored, timeline: { video: [{ id: 'x' }] } });
    calls.length = 0;
    const second = host();
    await second.ready();
    expect(second.attach(FACTS, context).origin).toBe('rebuilt');
    await flushProjects();
    const order = calls.map((call) => call.channel);
    expect(order.indexOf('projects.setAside')).toBeLessThan(order.indexOf('projects.save'));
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
