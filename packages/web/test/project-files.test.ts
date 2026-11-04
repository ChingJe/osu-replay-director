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
import { ProjectHost } from '../src/studio/project-host.ts';
import { settingsScenes } from '../src/studio/project.ts';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import { FACTS } from './project-fixtures.ts';

const META: ProjectMeta = { title: 'Song', subtitle: 'Auto', beatmapMd5: null };

interface Call {
  channel: string;
  request: { key: string; project?: unknown };
}

/** A page whose main process keeps projects in memory; `fail` makes the writes fail. */
function page() {
  const calls: Call[] = [];
  const files = new Map<string, unknown>();
  const state = { fail: false, damaged: false };
  const ord = {
    invoke: async (channel: string, request: Call['request']) => {
      calls.push({ channel, request });
      if (channel === 'projects.save') {
        if (state.fail) return { ok: false, error: { code: 'WRITE_FAILED', message: 'read-only' } };
        files.set(request.key, request.project);
        return { ok: true, value: null };
      }
      if (channel === 'projects.get') {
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
    expect(told[0]).toMatch(/could not be saved \(read-only\)/);
    // Opening it again gives what was not written.
    const reopened = await loadStoredProject('replay:a');
    expect(reopened).toMatchObject({ status: 'ok', project: { v: 2 } });
    expect(files.size).toBe(0);
    state.fail = false;
    saveProject('replay:a', META, { v: 3 });
    await flushProjects();
    expect(files.get('replay:a')).toEqual({ v: 3 });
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
      { setId: 'imported:s', filename: 'f.osu' },
      null,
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
    expect(files.has('auto:imported:s/f.osu')).toBe(true);
    expect(saves(calls)[0]!.request).toMatchObject({ key: 'auto:imported:s/f.osu', meta: META });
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
});
