/** How the page writes the projects as files and reads them back. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { ProjectMeta, ProjectPlay, ReplayInfo } from '@ord/core';
import {
  flushProjects,
  loadStoredProject,
  onWriteStatus,
  saveProject,
  writeStatusOf,
} from '../src/project/project-files.ts';
import { saveProblem } from '../src/save-problems.ts';
import { onProjectFile } from '../src/project/project-files.ts';
import type { ProjectFileEvent } from '../src/project/project-files.ts';
import { ProjectHost, projectOfPlay } from '../src/studio/versions/project-host.ts';
import { DEFAULT_TIMELINE_RULES, clipSkinOf, skinClipsOf } from '@ord/core/edit';
import { FACTS, LOAD_LOOK } from './project-fixtures.ts';

const toasts: string[] = [];
vi.mock('../src/ui/toast.ts', () => ({
  showToast: (message: string) => {
    toasts.push(message);
    return { dismiss: () => {} };
  },
}));

const AUTO_MD5 = 'b'.repeat(32);
const PLAY: ProjectPlay = { kind: 'auto', md5: AUTO_MD5 };
const META: ProjectMeta = {
  name: 'Song',
  plays: [PLAY],
  title: 'Song',
  subtitle: 'Auto',
  beatmapMd5: null,
  durationMs: 1000,
  mediaCount: 0,
  createdAt: 5,
};
/** The facts of another version of the play (the versions of a play have different names). */
const OTHER_META: ProjectMeta = { ...META, name: 'Other cut' };
const ID_A = 'aaaaaaaaaaaa';
const ID_B = 'bbbbbbbbbbbb';

interface Call {
  channel: string;
  request: {
    id: string;
    project?: unknown;
    meta?: ProjectMeta;
    create?: boolean;
    keepTime?: boolean;
    name?: string;
  };
}

/** A page whose main process keeps projects in memory; `fail` makes the writes fail. */
function page() {
  const calls: Call[] = [];
  /** The projects by id. */
  const files = new Map<string, unknown>();
  /** What the list shows of a project; by default the facts of {@link META}. */
  const metas = new Map<string, ProjectMeta>();
  /** When each was saved last (the list answers newest first). */
  const saved = new Map<string, number>();
  const state: {
    fail: boolean;
    damaged: boolean;
    failGet: boolean;
    failAside: boolean;
    asideGate: Promise<void> | null;
    /** Holds the answer to every read until it settles. */
    getGate: Promise<void> | null;
    /** Holds the answer to every save until it settles. */
    saveGate: Promise<void> | null;
  } = {
    fail: false,
    damaged: false,
    failGet: false,
    failAside: false,
    asideGate: null,
    getGate: null,
    saveGate: null,
  };
  const events = new Map<string, Set<() => void>>();
  const emit = (event: string): void => {
    for (const listener of events.get(event) ?? []) listener();
  };
  const metaOf = (id: string): ProjectMeta => metas.get(id) ?? { ...META, name: `Version ${id}` };
  const ord = {
    invoke: async (channel: string, request: Call['request']) => {
      // The style folders the open project is linked to: none, and not part of what these tests count.
      if (channel.startsWith('styleFolders.')) return { ok: true, value: [] };
      calls.push({ channel, request });
      if (channel === 'projects.list') {
        return {
          ok: true,
          value: [...files.keys()].map((id) => ({
            id,
            meta: metaOf(id),
            modifiedAt: saved.get(id) ?? 1,
            bytes: 10,
            damaged: false,
          })),
        };
      }
      if (channel === 'projects.save') {
        await state.saveGate;
        if (state.fail) return { ok: false, error: { code: 'WRITE_FAILED', message: 'read-only' } };
        if (request.create === true && files.has(request.id)) {
          return { ok: false, error: { code: 'CONFLICT', message: 'taken' } };
        }
        if (
          request.create === true &&
          [...metas].some(
            ([other, meta]) =>
              other !== request.id && files.has(other) && meta.name === request.meta!.name,
          )
        ) {
          return { ok: false, error: { code: 'CONFLICT', message: 'name taken' } };
        }
        if (request.create === false && !files.has(request.id)) {
          return { ok: false, error: { code: 'NOT_FOUND', message: 'gone' } };
        }
        files.set(request.id, request.project);
        // A file that is replaced keeps its name and its time, as the main process keeps them.
        const kept = request.create === true ? undefined : metas.get(request.id);
        metas.set(
          request.id,
          kept === undefined
            ? request.meta!
            : { ...request.meta!, name: kept.name, createdAt: kept.createdAt },
        );
        saved.set(request.id, Date.now());
        return { ok: true, value: null };
      }
      if (channel === 'projects.rename') {
        if (!files.has(request.id)) {
          return { ok: false, error: { code: 'NOT_FOUND', message: 'gone' } };
        }
        const wanted = request.name!;
        if ([...metas].some(([other, meta]) => other !== request.id && meta.name === wanted)) {
          return { ok: false, error: { code: 'CONFLICT', message: `${wanted} is taken` } };
        }
        metas.set(request.id, { ...metaOf(request.id), name: wanted });
        return { ok: true, value: { id: request.id, meta: metaOf(request.id) } };
      }
      if (channel === 'projects.setAside') {
        await state.asideGate;
        if (state.failAside) return { ok: false, error: { code: 'INTERNAL', message: 'busy' } };
        files.delete(request.id);
        return { ok: true, value: { fileName: 'abc.json.damaged' } };
      }
      if (channel === 'projects.get') {
        await state.getGate;
        if (state.failGet) return { ok: false, error: { code: 'INTERNAL', message: 'busy' } };
        if (state.damaged) return { ok: true, value: { status: 'damaged' } };
        return files.has(request.id)
          ? {
              ok: true,
              value: {
                status: 'ok',
                project: files.get(request.id),
                meta: metaOf(request.id),
                modifiedAt: 1,
              },
            }
          : { ok: true, value: { status: 'missing' } };
      }
      throw new Error(channel);
    },
    on: (event: string, listener: () => void) => {
      const set = events.get(event) ?? new Set();
      events.set(event, set);
      set.add(listener);
      return () => set.delete(listener);
    },
  };
  const listeners: Array<() => void> = [];
  (globalThis as unknown as { window: unknown }).window = {
    ord,
    addEventListener: (_event: string, listener: () => void) => listeners.push(listener),
  };
  return { calls, files, metas, saved, state, listeners, emit };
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
    for (let i = 0; i < 20; i++) saveProject(ID_A, META, { i }, i === 0);
    saveProject(ID_B, OTHER_META, { b: 1 }, true);
    expect(saves(calls)).toEqual([]);
    await vi.advanceTimersByTimeAsync(1100);
    expect(saves(calls)).toHaveLength(2);
    expect(files.get(ID_A)).toEqual({ i: 19 });
    saveProject(ID_A, META, { i: 20 }, false);
    await vi.advanceTimersByTimeAsync(1100);
    expect(files.get(ID_A)).toEqual({ i: 20 });
    expect(saves(calls)).toHaveLength(3);
  });

  it('asks to keep the time of the file only while no edit is waiting with the changes', async () => {
    const { calls } = page();
    saveProject(ID_A, META, { x: 1 }, true);
    await flushProjects();
    // Changes that are no edit (a measure kept with the project) alone keep the time...
    saveProject(ID_A, META, { x: 2 }, false, true);
    saveProject(ID_A, META, { x: 3 }, false, true);
    await flushProjects();
    expect(saves(calls).at(-1)!.request.keepTime).toBe(true);
    // ...an edit among them, in either order, does not.
    saveProject(ID_A, META, { x: 4 }, false, true);
    saveProject(ID_A, META, { x: 5 }, false);
    await flushProjects();
    expect(saves(calls).at(-1)!.request.keepTime).toBe(false);
    saveProject(ID_A, META, { x: 6 }, false);
    saveProject(ID_A, META, { x: 7 }, false, true);
    await flushProjects();
    expect(saves(calls).at(-1)!.request.keepTime).toBe(false);
  });

  it('writes what is waiting at once on a flush, and when the page is hidden', async () => {
    const { calls, listeners } = page();
    saveProject(ID_A, META, { x: 1 }, true);
    await flushProjects();
    expect(saves(calls)).toHaveLength(1);
    saveProject(ID_A, META, { x: 2 }, false);
    for (const listener of listeners) listener();
    await vi.advanceTimersByTimeAsync(0);
    expect(saves(calls)).toHaveLength(2);
  });

  it('writes the project as it was when saved, not as it was edited on', async () => {
    const { files } = page();
    const project = { list: [1] };
    saveProject(ID_A, META, project, true);
    project.list.push(2);
    await flushProjects();
    expect(files.get(ID_A)).toEqual({ list: [1] });
  });

  it('shows a failed write for as long as it lasts, keeps the project in memory, and writes it with the next change', async () => {
    const { calls, files, state } = page();
    state.fail = true;
    saveProject(ID_A, META, { v: 1 }, true);
    await flushProjects();
    saveProject(ID_A, META, { v: 2 }, false);
    await flushProjects();
    expect(saveProblem()?.short).toBe('Not saved — a file cannot be written.');
    expect(saveProblem()?.detail).toMatch(/could not be saved \(read-only\)/);
    // Shown for as long as it lasts, and gone once it is written.
    expect(saveProblem()).not.toBeNull();
    // Opening it again gives what was not written.
    const reopened = await loadStoredProject(ID_A);
    expect(reopened).toMatchObject({ status: 'ok', project: { v: 2 } });
    expect(files.size).toBe(0);
    state.fail = false;
    saveProject(ID_A, META, { v: 3 }, false);
    await flushProjects();
    expect(files.get(ID_A)).toEqual({ v: 3 });
    expect(saveProblem()).toBeNull();
    expect(saves(calls).length).toBeGreaterThanOrEqual(3);
    // A failure after a success is shown again.
    state.fail = true;
    saveProject(ID_A, META, { v: 4 }, false);
    await flushProjects();
    expect(saveProblem()).not.toBeNull();
    state.fail = false;
  });

  it('creates the file of a project at its first write and replaces it after that', async () => {
    const { calls } = page();
    saveProject(ID_A, META, { v: 1 }, true);
    await flushProjects();
    saveProject(ID_A, META, { v: 2 }, false);
    saveProject(ID_B, OTHER_META, { v: 1 }, true);
    await flushProjects();
    expect(saves(calls).map((call) => [call.request.id, call.request.create])).toEqual([
      [ID_A, true],
      [ID_A, false],
      [ID_B, true],
    ]);
  });

  it('keeps a change that comes before the file is made part of the creating write', async () => {
    const { calls, state } = page();
    state.fail = true;
    saveProject(ID_A, META, { v: 1 }, true);
    await flushProjects();
    saveProject(ID_A, META, { v: 2 }, false);
    state.fail = false;
    await flushProjects();
    expect(saves(calls).map((call) => call.request.create)).toEqual([true, true]);
  });

  it('makes a change that comes while the file is made replace it', async () => {
    const { calls, files, state } = page();
    let release = (): void => {};
    state.saveGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    saveProject(ID_A, META, { v: 1 }, true);
    const flushing = flushProjects();
    await vi.advanceTimersByTimeAsync(0);
    // The first write is under way; the next change is made meanwhile.
    saveProject(ID_A, META, { v: 2 }, false);
    release();
    await flushing;
    await flushProjects();
    expect(saves(calls).map((call) => call.request.create)).toEqual([true, false]);
    expect(files.get(ID_A)).toEqual({ v: 2 });
  });

  it('takes the next free name again when the name of a new file was taken meanwhile', async () => {
    const { calls, files, metas } = page();
    // Another window made the version "Song" after this page chose that name.
    files.set(ID_B, {});
    metas.set(ID_B, { ...META, name: 'Song' });
    saveProject(ID_A, META, { v: 1 }, true);
    await flushProjects();
    expect(saves(calls).map((call) => [call.request.meta!.name, call.request.create])).toEqual([
      ['Song', true],
      ['Song 2', true],
    ]);
    expect(files.get(ID_A)).toEqual({ v: 1 });
    expect(writeStatusOf(ID_A)).toMatchObject({ failed: false, unwritten: false });
    // A write that replaces a file is not tried with another name, nor is a taken id.
    metas.set(ID_B, { ...META, name: 'Song 2' });
    saveProject(ID_A, { ...META, name: 'Song 2' }, { v: 2 }, false);
    await flushProjects();
    expect(files.get(ID_A)).toEqual({ v: 2 });
  });

  it('tells the failure when a new file is refused for its id, not its name', async () => {
    const { calls, files } = page();
    files.set(ID_A, { other: true });
    saveProject(ID_A, META, { v: 1 }, true);
    await flushProjects();
    expect(saves(calls)).toHaveLength(1);
    expect(writeStatusOf(ID_A)).toMatchObject({ failed: true });
    files.delete(ID_A);
    await flushProjects();
  });

  it('tells that a file was deleted meanwhile, and does not call that a failed write', async () => {
    const { files } = page();
    const events: ProjectFileEvent[] = [];
    const stop = onProjectFile((event) => events.push(event));
    saveProject(ID_A, META, { v: 1 }, true);
    await flushProjects();
    files.delete(ID_A);
    saveProject(ID_A, META, { v: 2 }, false);
    // Another project waiting behind it is still written.
    saveProject(ID_B, OTHER_META, { b: 1 }, true);
    await flushProjects();
    stop();
    expect(events.map((event) => [event.kind, event.id])).toEqual([
      ['written', ID_A],
      ['gone', ID_A],
      ['written', ID_B],
    ]);
    expect(events[1]).toMatchObject({ edited: true });
    expect(writeStatusOf(ID_A)).toEqual({
      unwritten: false,
      edited: false,
      savedAt: null,
      failed: false,
    });
    expect(saveProblem()).toBeNull();
    expect(files.has(ID_A)).toBe(false);
    expect(files.get(ID_B)).toEqual({ b: 1 });
  });

  it('tells whether an edit of the user’s was in the write that found the file deleted', async () => {
    const { files } = page();
    const events: ProjectFileEvent[] = [];
    const stop = onProjectFile((event) => events.push(event));
    for (const [id, keepTime, edit] of [
      [ID_A, true, false],
      [ID_B, true, true],
    ] as const) {
      saveProject(id, META, { v: 1 }, true);
      await flushProjects();
      files.delete(id);
      saveProject(id, META, { v: 2 }, false, keepTime);
      // The measure alone is no edit; an edit that comes before the write is one.
      if (edit) saveProject(id, META, { v: 3 }, false, false);
      expect(writeStatusOf(id).edited).toBe(edit);
      await flushProjects();
    }
    stop();
    expect(events.filter((event) => event.kind === 'gone')).toMatchObject([
      { id: ID_A, edited: false },
      { id: ID_B, edited: true },
    ]);
  });

  it('tells the name a new file got when the one asked for was taken', async () => {
    const { files, metas } = page();
    files.set(ID_B, {});
    metas.set(ID_B, { ...META, name: 'Song' });
    const events: ProjectFileEvent[] = [];
    const stop = onProjectFile((event) => events.push(event));
    saveProject(ID_A, META, { v: 1 }, true);
    await flushProjects();
    stop();
    expect(events).toEqual([
      { kind: 'written', id: ID_A, meta: { ...META, name: 'Song 2' }, created: true },
    ]);
  });

  it('writes nothing in a plain browser', () => {
    (globalThis as unknown as { window: unknown }).window = {};
    saveProject(ID_A, META, { v: 1 }, true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('what is known of the writes of a project', () => {
  it('has a change unwritten until it is written, then dates the write', async () => {
    page();
    const key = 'statusaaaaaa';
    expect(writeStatusOf(key)).toEqual({
      unwritten: false,
      edited: false,
      savedAt: null,
      failed: false,
    });
    const seen: boolean[] = [];
    const stop = onWriteStatus(() => seen.push(writeStatusOf(key).unwritten));
    saveProject(key, META, { v: 1 }, true);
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
    // Another project's status is its own, and a draft (no id) has none.
    expect(writeStatusOf('statusother1').savedAt).toBeNull();
    expect(writeStatusOf(null)).toEqual({
      unwritten: false,
      edited: false,
      savedAt: null,
      failed: false,
    });
  });

  it('says a write failed, keeps the change unwritten, and clears it with the next success', async () => {
    const { state } = page();
    const key = 'statusbbbbbb';
    state.fail = true;
    saveProject(key, META, { v: 1 }, true);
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
    saveProject(ID_A, META, { v: 1 }, true);
    const flushing = flushProjects();
    const read = loadStoredProject(ID_A);
    await flushing;
    expect(await read).toMatchObject({ status: 'ok', project: { v: 1 } });
    expect(files.get(ID_A)).toEqual({ v: 1 });
  });
});

describe('a project host', () => {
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
  /** A project as a file of the library holds it (one that opens as it is). */
  const storedProject = (): unknown => {
    const probe = host();
    probe.attach(FACTS, context, LOAD_LOOK);
    return JSON.parse(JSON.stringify(probe.state!.committed)) as unknown;
  };

  it('keeps nothing of a play only watched; its first change makes a version, described as the list shows it', async () => {
    const { calls, files } = page();
    const projects = host();
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    await flushProjects();
    expect(files.size).toBe(0);
    expect(saves(calls)).toHaveLength(0);
    // A draft has no id and is named by its play.
    expect(projects.id).toBeNull();
    expect(projects.name).toBe('Song');
    projects.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
    await flushProjects();
    const id = projects.id!;
    expect(id).toMatch(/^[0-9a-z]{12}$/);
    expect([...files.keys()]).toEqual([id]);
    expect(saves(calls)[0]!.request).toMatchObject({
      id,
      create: true,
      meta: {
        name: 'Song',
        plays: [PLAY],
        title: 'Song',
        subtitle: 'Auto',
        beatmapMd5: null,
        // The length of the video and how many files the project uses.
        durationMs: expect.any(Number),
        mediaCount: 0,
      },
    });
    expect(saves(calls)[0]!.request.meta!.durationMs).toBeGreaterThan(0);
    expect(Number.isInteger(saves(calls)[0]!.request.meta!.durationMs)).toBe(true);
    // The id, the name and the time are fixed from then on.
    const { createdAt } = saves(calls)[0]!.request.meta!;
    projects.state!.commit({ layoutPresetId: null }, 'Edit');
    await flushProjects();
    expect(saves(calls)[1]!.request).toMatchObject({
      id,
      create: false,
      meta: { name: 'Song', createdAt },
    });
    expect(projects.id).toBe(id);
  });

  it('writes nothing when a stored project without skins on its clips is opened and only watched', async () => {
    const { calls, files, metas } = page();
    // A project as the last format wrote it before every clip kept a skin: reading it fills the
    // skins in memory, and must not rewrite the file.
    const sample = JSON.parse(
      readFileSync(
        fileURLToPath(new URL('../../core/test/fixtures/format-2/project.json', import.meta.url)),
        'utf-8',
      ),
    ) as { project: unknown; meta: ProjectMeta };
    files.set(ID_A, sample.project);
    metas.set(ID_A, META);
    const projects = host(ID_A);
    await projects.ready();
    expect(projects.id).toBe(ID_A);
    const opened = projects.attach(FACTS, context, LOAD_LOOK);
    // The file has no skin on its game sound clips and failure effects; in memory they have one.
    type Stored = { kind: string; skinId?: unknown; look?: unknown };
    const stored = (
      sample.project as { timeline: { video: { clips: Stored[] }[]; audio: { clips: Stored[] }[] } }
    ).timeline;
    const sounds = stored.audio
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'gameplayAudio');
    const fails = stored.video
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'fail');
    expect(sounds.length).toBeGreaterThan(0);
    expect(fails.length).toBeGreaterThan(0);
    expect(sounds.every((clip) => clip.skinId === undefined)).toBe(true);
    expect(fails.every((clip) => clip.look === undefined)).toBe(true);
    const memory = skinClipsOf(opened.state.timeline);
    for (const kind of ['gameplayAudio', 'fail']) {
      const kept = memory.filter((clip) => clip.kind === kind);
      expect(kept.length, kind).toBeGreaterThan(0);
      expect(
        kept.every((clip) => typeof clipSkinOf(clip)?.skinId === 'string'),
        kind,
      ).toBe(true);
    }
    await flushProjects();
    await vi.advanceTimersByTimeAsync(5000);
    await flushProjects();
    expect(saves(calls)).toHaveLength(0);
    expect(files.get(ID_A)).toBe(sample.project);
    // Watching it again (the playback reloads) writes nothing either.
    projects.attach(FACTS, context, LOAD_LOOK);
    await flushProjects();
    expect(saves(calls)).toHaveLength(0);
  });

  it('writes the time line a step of the look fitted to the play it moved', async () => {
    const { files } = page();
    const projects = host();
    await projects.ready();
    const { state } = projects.attach(FACTS, context, LOAD_LOOK);
    const skipIntro = !state.committed.skipIntro;
    state.commit({ skipIntro }, 'Skip intro');
    await flushProjects();
    // The play starts elsewhere with the new flag: the time line is fitted to it again.
    const later = { ...FACTS, play: { ...FACTS.play, start: FACTS.play.start + 4000 } };
    projects.attach(later, context, { ...LOAD_LOOK, skipIntro });
    await flushProjects();
    const written = files.get(projects.id!) as { timeline: unknown; skipIntro: unknown };
    expect(written.skipIntro).toBe(skipIntro);
    expect(JSON.stringify(written.timeline)).toBe(JSON.stringify(state.committed.timeline));
    expect(JSON.stringify(state.committed.timeline)).not.toBe(
      JSON.stringify(projects.attach(FACTS, context, LOAD_LOOK).state.committed.timeline),
    );
  });

  it('names the version by the first free name when the play has a version of that name', async () => {
    const { calls, files, metas } = page();
    files.set(ID_A, { x: 1 });
    metas.set(ID_A, { ...META, name: 'Song' });
    // Asked to start from nothing: a new version is made beside the one that is there.
    const projects = host(ID_B);
    await projects.ready();
    expect(projects.id).toBeNull();
    projects.attach(FACTS, context, LOAD_LOOK);
    projects.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
    await flushProjects();
    expect(saves(calls)[0]!.request).toMatchObject({ create: true, meta: { name: 'Song 2' } });
    expect(files.size).toBe(2);
  });

  it('follows the name its file got when the one chosen was taken meanwhile', async () => {
    const { files, metas } = page();
    const projects = host();
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    const names: string[] = [];
    projects.onChange(() => names.push(projects.name));
    // Another window made "Song" after this page chose that name.
    files.set(ID_A, {});
    metas.set(ID_A, { ...META, name: 'Song' });
    projects.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
    await flushProjects();
    expect(projects.name).toBe('Song 2');
    expect(names).toEqual(['Song 2']);
  });

  it('becomes a draft when its file was deleted elsewhere, keeps the changes, and makes a new version at the next change', async () => {
    const { calls, files } = page();
    toasts.length = 0;
    const projects = host();
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    projects.state!.commit({ layoutPresetId: 'one' }, 'Edit');
    await flushProjects();
    const first = projects.id!;
    let told = 0;
    projects.onChange(() => told++);
    files.delete(first);
    projects.state!.commit({ layoutPresetId: 'two' }, 'Edit');
    await vi.advanceTimersByTimeAsync(1100);
    expect(projects.id).toBeNull();
    expect(projects.name).toBe('Song');
    expect(projects.storedAt).toBeNull();
    expect(told).toBeGreaterThan(0);
    expect(toasts).toEqual([
      expect.stringMatching(/^This version was deleted\. Your changes are kept/),
    ]);
    expect(projects.state!.committed.layoutPresetId).toBe('two');
    // Nothing was written for the change that found the file gone, and none is a failure.
    expect(files.size).toBe(0);
    expect(saveProblem()).toBeNull();
    projects.state!.commit({ layoutPresetId: 'three' }, 'Edit');
    await flushProjects();
    const second = projects.id!;
    expect(second).not.toBe(first);
    expect(files.has(second)).toBe(true);
    expect(saves(calls).at(-1)!.request).toMatchObject({ id: second, create: true });
    expect(projects.state!.committed.layoutPresetId).toBe('three');
  });

  it('saves as a new version: what waits is written first, and the studio goes on in the copy', async () => {
    const { calls, files, metas } = page();
    const projects = host();
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    projects.state!.commit({ layoutPresetId: 'one' }, 'Edit');
    const first = projects.id!;
    await projects.file.saveAs('  Song 2 ');
    const second = projects.id!;
    expect(second).not.toBe(first);
    expect(projects.name).toBe('Song 2');
    // The change that waited went to the first version, then the copy was made of the same state.
    expect(saves(calls).map((call) => [call.request.id, call.request.create])).toEqual([
      [first, true],
      [second, true],
    ]);
    expect(files.get(first)).toEqual(files.get(second));
    expect(metas.get(second)).toMatchObject({ name: 'Song 2', plays: [PLAY] });
    expect(metas.get(first)!.name).toBe('Song');
    expect(projects.file.id()).toBe(second);
    // The history stays, and the next change is written to the copy only.
    projects.state!.commit({ layoutPresetId: 'two' }, 'Edit');
    await flushProjects();
    expect(files.get(first)).toMatchObject({ layoutPresetId: 'one' });
    expect(files.get(second)).toMatchObject({ layoutPresetId: 'two' });
    expect(projects.state!.undo()).toBe('Edit');
    expect(projects.state!.committed.layoutPresetId).toBe('one');
  });

  it('refuses a name the play already has, and stays as it was', async () => {
    const { files, metas } = page();
    files.set(ID_B, storedProject());
    metas.set(ID_B, { ...META, name: 'Taken' });
    const projects = host(ID_B);
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    const before = projects.id;
    await expect(projects.file.saveAs('Taken')).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(projects.id).toBe(before);
    expect(projects.name).toBe('Taken');
    expect(files.size).toBe(1);
    // A change made while the refused save was under way is not lost either.
    projects.state!.commit({ layoutPresetId: 'later' }, 'Edit');
    await flushProjects();
    expect(files.get(ID_B)).toMatchObject({ layoutPresetId: 'later' });
  });

  it('makes the file of a draft with the name given, without a version named for the play', async () => {
    const { files, metas } = page();
    const projects = host();
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    await projects.file.saveAs('My cut');
    expect(files.size).toBe(1);
    expect([...metas.values()].map((meta) => meta.name)).toEqual(['My cut']);
    expect(projects.name).toBe('My cut');
    expect(projects.id).not.toBeNull();
  });

  it('writes a change made while it saves as to the version it went on in', async () => {
    const { files, state } = page();
    const projects = host();
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    let release!: () => void;
    state.saveGate = new Promise<void>((resolve) => (release = resolve));
    const saving = projects.file.saveAs('Copy');
    await vi.advanceTimersByTimeAsync(10);
    projects.state!.commit({ layoutPresetId: 'meanwhile' }, 'Edit');
    release();
    state.saveGate = null;
    await saving;
    await flushProjects();
    expect(files.get(projects.id!)).toMatchObject({ layoutPresetId: 'meanwhile' });
  });

  it('renames the version, and a change written after that keeps the new name', async () => {
    const { calls, metas } = page();
    const projects = host();
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    projects.state!.commit({ layoutPresetId: 'one' }, 'Edit');
    await flushProjects();
    const id = projects.id!;
    // A change asked to be written under the old name, waiting while the rename is made.
    projects.state!.commit({ layoutPresetId: 'two' }, 'Edit');
    const told: string[] = [];
    projects.onChange(() => told.push(projects.name));
    await projects.file.rename(' Final ');
    expect(calls.find((call) => call.channel === 'projects.rename')!.request).toEqual({
      id,
      name: 'Final',
    });
    expect(projects.name).toBe('Final');
    await flushProjects();
    expect(metas.get(id)!.name).toBe('Final');
    expect(projects.name).toBe('Final');
    expect(told).toEqual(['Final']);
    // Nothing is asked of the main process for the name it has.
    const count = calls.length;
    await projects.file.rename('Final');
    expect(calls.length).toBe(count);
  });

  it('refuses a rename to the name of another version', async () => {
    const { files, metas } = page();
    files.set(ID_B, storedProject());
    metas.set(ID_B, { ...META, name: 'Other' });
    files.set(ID_A, storedProject());
    metas.set(ID_A, { ...META, name: 'Mine' });
    const projects = host(ID_A);
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    await expect(projects.file.rename('Other')).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(projects.name).toBe('Mine');
  });

  it('renames a version whose first write has not reached the disk by making it with that name', async () => {
    const { calls, files, metas } = page();
    toasts.length = 0;
    const projects = host();
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    projects.state!.commit({ layoutPresetId: 'one' }, 'Edit');
    const id = projects.id!;
    // The file is only asked for: the main process has none to rename.
    await projects.file.rename('Chosen');
    expect(calls.some((call) => call.channel === 'projects.rename')).toBe(false);
    expect(toasts).toEqual([]);
    await flushProjects();
    expect([...files.keys()]).toEqual([id]);
    expect(metas.get(id)!.name).toBe('Chosen');
    expect(projects.name).toBe('Chosen');
    expect(projects.id).toBe(id);
  });

  it('renames a version whose first write is being made, once the file is there', async () => {
    const { calls, files, metas, state } = page();
    toasts.length = 0;
    const projects = host();
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    let release!: () => void;
    state.saveGate = new Promise<void>((resolve) => (release = resolve));
    projects.state!.commit({ layoutPresetId: 'one' }, 'Edit');
    const id = projects.id!;
    // The write that makes the file has been sent and is not answered.
    await vi.advanceTimersByTimeAsync(1100);
    const renaming = projects.file.rename('Renamed during the create');
    await vi.advanceTimersByTimeAsync(10);
    release();
    state.saveGate = null;
    await renaming;
    await flushProjects();
    expect([...files.keys()]).toEqual([id]);
    expect(metas.get(id)!.name).toBe('Renamed during the create');
    expect(projects.name).toBe('Renamed during the create');
    expect(calls.some((call) => call.channel === 'projects.rename')).toBe(true);
    expect(toasts).toEqual([]);
  });

  it('renames a version whose first write failed by trying that write again with the name', async () => {
    const { calls, files, metas, state } = page();
    toasts.length = 0;
    const projects = host();
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    state.fail = true;
    projects.state!.commit({ layoutPresetId: 'one' }, 'Edit');
    await flushProjects();
    const id = projects.id!;
    expect(files.size).toBe(0);
    state.fail = false;
    await projects.file.rename('After the failure');
    expect(calls.some((call) => call.channel === 'projects.rename')).toBe(false);
    expect(toasts).toEqual([]);
    expect([...files.keys()]).toEqual([id]);
    expect(metas.get(id)!.name).toBe('After the failure');
    expect(projects.id).toBe(id);
  });

  it('makes the version of a draft when it is renamed', async () => {
    const { files, metas } = page();
    const projects = host();
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    await projects.file.rename('First pass');
    expect(files.size).toBe(1);
    expect([...metas.values()].map((meta) => meta.name)).toEqual(['First pass']);
    expect(projects.name).toBe('First pass');
  });

  it('becomes a draft when the version was deleted before it was renamed', async () => {
    const { files } = page();
    toasts.length = 0;
    const projects = host();
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    projects.state!.commit({ layoutPresetId: 'one' }, 'Edit');
    await flushProjects();
    files.clear();
    await projects.file.rename('Late');
    expect(projects.id).toBeNull();
    expect(toasts).toEqual([expect.stringMatching(/was deleted/)]);
  });

  it('lists the versions of the play, the one saved last first, and no other play’s', async () => {
    const { files, metas, saved } = page();
    const project = storedProject();
    for (const [id, at, play] of [
      [ID_A, 100, PLAY],
      [ID_B, 300, PLAY],
      ['cccccccccccc', 200, { kind: 'auto', md5: 'c'.repeat(32) } as ProjectPlay],
    ] as const) {
      files.set(id, project);
      metas.set(id, { ...META, name: `V ${id}`, plays: [play] });
      saved.set(id, at);
    }
    const projects = host(ID_A);
    await projects.ready();
    expect((await projects.file.versions()).map((entry) => entry.id)).toEqual([ID_B, ID_A]);
  });

  /** Two versions of the play in the library, their projects told apart by the layout preset's id. */
  const twoVersions = () => {
    const fake = page();
    const base = storedProject() as { layoutPresetId: string | null };
    for (const [id, name, marker, at] of [
      [ID_A, 'Mine', 'mine', 200],
      [ID_B, 'Other', 'other', 100],
    ] as const) {
      fake.files.set(id, { ...base, layoutPresetId: marker });
      fake.metas.set(id, { ...META, name });
      fake.saved.set(id, at);
    }
    return fake;
  };

  it('opens another version in the studio: this one is written first and the history starts again', async () => {
    const { calls, files, metas } = twoVersions();
    const projects = host(ID_A);
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    projects.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
    let told = 0;
    projects.onChange(() => told++);
    await projects.file.switchTo(ID_B);
    // What waited was written to the version it belongs to, before the other was read.
    expect(files.get(ID_A)).toMatchObject({ layoutPresetId: 'edited' });
    expect(projects.id).toBe(ID_B);
    expect(projects.name).toBe('Other');
    expect(projects.state!.committed.layoutPresetId).toBe('other');
    expect(projects.state!.undo()).toBeNull();
    expect(told).toBe(1);
    // Opening it is no change: nothing is written for it, and the next change goes to it alone.
    const writes = saves(calls).length;
    await flushProjects();
    expect(saves(calls)).toHaveLength(writes);
    projects.state!.commit({ layoutPresetId: 'edited too' }, 'Edit');
    await flushProjects();
    expect(files.get(ID_B)).toMatchObject({ layoutPresetId: 'edited too' });
    expect(files.get(ID_A)).toMatchObject({ layoutPresetId: 'edited' });
    expect(saves(calls).at(-1)!.request).toMatchObject({ id: ID_B, create: false });
    expect(metas.get(ID_B)!.name).toBe('Other');
  });

  it('writes a change made while the other version is read to the version it was made in', async () => {
    const { files, state } = twoVersions();
    const projects = host(ID_A);
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    let release!: () => void;
    state.getGate = new Promise<void>((resolve) => (release = resolve));
    const switching = projects.file.switchTo(ID_B);
    await vi.advanceTimersByTimeAsync(10);
    // Edited after the open version was written, before the other one has been read.
    projects.state!.commit({ layoutPresetId: 'late edit' }, 'Edit');
    release();
    state.getGate = null;
    await switching;
    await flushProjects();
    expect(files.get(ID_A)).toMatchObject({ layoutPresetId: 'late edit' });
    expect(projects.id).toBe(ID_B);
    expect(projects.state!.committed.layoutPresetId).toBe('other');
    expect(files.get(ID_B)).toMatchObject({ layoutPresetId: 'other' });
  });

  it('stays on the version it has when the one asked for is gone, damaged or unusable', async () => {
    const { files, state } = twoVersions();
    const projects = host(ID_A);
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    await expect(projects.file.switchTo('cccccccccccc')).rejects.toThrow(/no longer exists/);
    state.damaged = true;
    await expect(projects.file.switchTo(ID_B)).rejects.toThrow(/could not be read/);
    state.damaged = false;
    files.set(ID_B, { layout: 5 });
    await expect(projects.file.switchTo(ID_B)).rejects.toThrow(/could not be used/);
    // The unusable file was set aside; the studio is where it was.
    expect(files.has(ID_B)).toBe(false);
    expect(projects.id).toBe(ID_A);
    expect(projects.state!.committed.layoutPresetId).toBe('mine');
    // Opening the version that is open does nothing.
    await projects.file.switchTo(ID_A);
    expect(projects.id).toBe(ID_A);
  });

  it('becomes a draft when the library no longer lists its file, but not while a write waits or a draft has none', async () => {
    const { files, emit } = page();
    toasts.length = 0;
    const projects = host();
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    // A draft has no file to lose.
    emit('projects.changed');
    await vi.advanceTimersByTimeAsync(2500);
    expect(toasts).toEqual([]);
    projects.state!.commit({ layoutPresetId: 'one' }, 'Edit');
    // Its file is being made: the library does not list it yet, and nothing is lost.
    emit('projects.changed');
    await vi.advanceTimersByTimeAsync(2500);
    expect(projects.id).not.toBeNull();
    await flushProjects();
    const id = projects.id!;
    // Another file changed: this one is still there.
    emit('projects.changed');
    await vi.advanceTimersByTimeAsync(2500);
    expect(projects.id).toBe(id);
    // Deleted (the Projects tab of another window, or by hand), with nothing waiting.
    files.delete(id);
    emit('projects.changed');
    await vi.advanceTimersByTimeAsync(2500);
    expect(projects.id).toBeNull();
    expect(toasts).toEqual([expect.stringMatching(/was deleted/)]);
    // The changes are still the studio's, and the next one makes a version.
    expect(projects.state!.committed.layoutPresetId).toBe('one');
    projects.state!.commit({ layoutPresetId: 'two' }, 'Edit');
    await flushProjects();
    expect(files.has(projects.id!)).toBe(true);
    expect(projects.id).not.toBe(id);
  });

  it('does not list the library after every autosave, but once things are quiet', async () => {
    const { calls, emit } = page();
    const projects = host();
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    const lists = () => calls.filter((call) => call.channel === 'projects.list').length;
    const before = lists();
    // The main process says the projects changed after each of the page's own writes.
    for (let i = 0; i < 10; i++) {
      projects.state!.commit({ layoutPresetId: `edit ${i}` }, 'Edit');
      await vi.advanceTimersByTimeAsync(1100);
      emit('projects.changed');
    }
    expect(lists()).toBe(before);
    await vi.advanceTimersByTimeAsync(2500);
    expect(lists()).toBe(before + 1);
  });

  it('leaves it to the write under way to find the file gone, rather than telling by the list', async () => {
    const { files, emit, state } = page();
    const projects = host();
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    projects.state!.commit({ layoutPresetId: 'one' }, 'Edit');
    await flushProjects();
    const id = projects.id!;
    files.delete(id);
    // The next write is held, as one is that has been sent and not answered.
    let release!: () => void;
    state.saveGate = new Promise<void>((resolve) => (release = resolve));
    projects.state!.commit({ layoutPresetId: 'two' }, 'Edit');
    emit('projects.changed');
    await vi.advanceTimersByTimeAsync(2500);
    expect(projects.id).toBe(id);
    release();
    state.saveGate = null;
    await vi.advanceTimersByTimeAsync(1100);
    expect(projects.id).toBeNull();
  });

  it('shows the name a version was given elsewhere, when the versions are listed or the library changes', async () => {
    const { files, metas, emit } = twoVersions();
    const projects = host(ID_A);
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    const told: string[] = [];
    projects.onChange(() => told.push(projects.name));
    expect(projects.name).toBe('Mine');
    metas.set(ID_A, { ...META, name: 'Renamed in another window' });
    await projects.file.versions();
    expect(projects.name).toBe('Renamed in another window');
    expect(told).toEqual(['Renamed in another window']);
    // The same through the library telling that its projects changed.
    metas.set(ID_A, { ...META, name: 'Renamed again' });
    emit('projects.changed');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(projects.name).toBe('Renamed again');
    // A change of its own that waits to be written is not decided by the list.
    projects.state!.commit({ layoutPresetId: 'edit' }, 'Edit');
    metas.set(ID_A, { ...META, name: 'Not yet' });
    await projects.file.versions();
    expect(projects.name).toBe('Renamed again');
    expect(files.has(ID_A)).toBe(true);
  });

  /** A version open in the studio whose file is deleted by another window while a change waits. */
  const orphaned = async () => {
    const fake = twoVersions();
    toasts.length = 0;
    const projects = host(ID_A);
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    projects.state!.commit({ layoutPresetId: 'only in memory' }, 'Edit');
    fake.files.delete(ID_A);
    await vi.advanceTimersByTimeAsync(1100);
    expect(projects.id).toBeNull();
    expect(fake.files.has(ID_A)).toBe(false);
    return { ...fake, projects };
  };

  it('writes what only the studio has as a new version when the page writes what it holds', async () => {
    const { files, projects } = await orphaned();
    expect(toasts).toEqual([
      expect.stringMatching(/saved as a new version when you edit again or leave/),
    ]);
    // Leaving the player, closing the window and hiding the page all end in a flush.
    await flushProjects();
    const made = [...files.keys()].filter((id) => id !== ID_B);
    expect(made).toHaveLength(1);
    expect(files.get(made[0]!)).toMatchObject({ layoutPresetId: 'only in memory' });
    expect(projects.id).toBe(made[0]);
    expect(projects.name).toBe('Song');
    // Once, not at every flush.
    await flushProjects();
    expect(files.size).toBe(2);
  });

  it('keeps an edit made against a version deleted before the host knew, when one flush ends the page', async () => {
    const { files } = twoVersions();
    const projects = host(ID_A);
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    files.delete(ID_A);
    projects.state!.commit({ layoutPresetId: 'last edit' }, 'Edit');
    // One flush, as closing the window makes: the write finds the file gone, and what the studio
    // holds must still be written by it.
    await flushProjects();
    const made = [...files.keys()].filter((id) => id !== ID_B);
    expect(made).toHaveLength(1);
    expect(files.get(made[0]!)).toMatchObject({ layoutPresetId: 'last edit' });
    expect(projects.id).toBe(made[0]);
  });

  it('writes it as a new version before opening another version', async () => {
    const { files, projects } = await orphaned();
    await projects.file.switchTo(ID_B);
    const made = [...files.keys()].filter((id) => id !== ID_B);
    expect(made).toHaveLength(1);
    expect(files.get(made[0]!)).toMatchObject({ layoutPresetId: 'only in memory' });
    expect(projects.id).toBe(ID_B);
    expect(projects.state!.committed.layoutPresetId).toBe('other');
  });

  it('writes it as a new version when the screen is taken down', async () => {
    const { files, projects } = await orphaned();
    projects.dispose();
    await flushProjects();
    expect([...files.keys()].filter((id) => id !== ID_B)).toHaveLength(1);
  });

  it('does not bring back a version that was deleted with nothing of it waiting', async () => {
    const { files, emit } = twoVersions();
    const projects = host(ID_A);
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    files.delete(ID_A);
    emit('projects.changed');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(projects.id).toBeNull();
    await flushProjects();
    projects.dispose();
    await flushProjects();
    expect([...files.keys()]).toEqual([ID_B]);
  });

  describe('a version deleted while only a measure of its sound waits to be written', () => {
    const MEASURE = { key: 'e'.repeat(64), lufs: -16, peak: 0.5 };

    it('stays deleted: the measure is no change of the user’s, so nothing is brought back', async () => {
      const { files } = twoVersions();
      toasts.length = 0;
      const projects = host(ID_A);
      await projects.ready();
      projects.attach(FACTS, context, LOAD_LOOK);
      // The measure comes after the file was deleted, and is written a moment after it.
      files.delete(ID_A);
      projects.state!.setLoudness(MEASURE);
      await vi.advanceTimersByTimeAsync(1100);
      expect(projects.id).toBeNull();
      expect(toasts).toEqual([
        'This version was deleted. Your next edit saves it as a new version.',
      ]);
      // Leaving the player, closing the window and hiding the page all end in a flush.
      await flushProjects();
      projects.dispose();
      await flushProjects();
      expect([...files.keys()]).toEqual([ID_B]);
    });

    it('stays deleted when the deletion is found by a rename', async () => {
      const { files } = twoVersions();
      toasts.length = 0;
      const projects = host(ID_A);
      await projects.ready();
      projects.attach(FACTS, context, LOAD_LOOK);
      files.delete(ID_A);
      projects.state!.setLoudness(MEASURE);
      await projects.file.rename('Late');
      expect(projects.id).toBeNull();
      await flushProjects();
      projects.dispose();
      await flushProjects();
      expect([...files.keys()]).toEqual([ID_B]);
    });

    it('keeps what the user changed with it, and writes that as a new version', async () => {
      const { files } = twoVersions();
      const projects = host(ID_A);
      await projects.ready();
      projects.attach(FACTS, context, LOAD_LOOK);
      files.delete(ID_A);
      projects.state!.setLoudness(MEASURE);
      projects.state!.commit({ layoutPresetId: 'edited after the measure' }, 'Edit');
      await vi.advanceTimersByTimeAsync(1100);
      expect(projects.id).toBeNull();
      await flushProjects();
      const made = [...files.keys()].filter((id) => id !== ID_B);
      expect(made).toHaveLength(1);
      expect(files.get(made[0]!)).toMatchObject({
        layoutPresetId: 'edited after the measure',
        loudness: MEASURE,
      });
    });
  });

  describe('a measure of the loudness that arrives with the first write of a new project', () => {
    const LOUDNESS = { key: 'd'.repeat(64), lufs: -18, peak: 0.6 };
    const stored = (file: unknown): unknown => (file as { loudness: unknown }).loudness;

    it('is written when it arrives while that write is still waiting', async () => {
      const { files } = page();
      const projects = host();
      await projects.ready();
      projects.attach(FACTS, context, LOAD_LOOK);
      projects.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
      projects.state!.setLoudness(LOUDNESS);
      await flushProjects();
      await flushProjects();
      expect(stored([...files.values()][0])).toEqual(LOUDNESS);
    });

    it('is written when it arrives while that write is under way', async () => {
      const { state, files, calls } = page();
      let open!: () => void;
      state.saveGate = new Promise<void>((resolve) => (open = resolve));
      const projects = host();
      await projects.ready();
      projects.attach(FACTS, context, LOAD_LOOK);
      projects.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
      const flushing = flushProjects();
      // The write has started and is held at the gate.
      await vi.waitFor(() => expect(saves(calls)).toHaveLength(1));
      projects.state!.setLoudness(LOUDNESS);
      state.saveGate = null;
      open();
      await flushing;
      await flushProjects();
      expect(stored([...files.values()][0])).toEqual(LOUDNESS);
    });

    it('is written when it arrives during the first write and an edit follows before that write ends', async () => {
      const { state, files, calls } = page();
      let open!: () => void;
      state.saveGate = new Promise<void>((resolve) => (open = resolve));
      const projects = host();
      await projects.ready();
      projects.attach(FACTS, context, LOAD_LOOK);
      projects.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
      const flushing = flushProjects();
      await vi.waitFor(() => expect(saves(calls)).toHaveLength(1));
      projects.state!.setLoudness(LOUDNESS);
      projects.state!.commit({ layoutPresetId: 'edited again' }, 'Edit');
      state.saveGate = null;
      open();
      await flushing;
      await flushProjects();
      await flushProjects();
      expect(stored([...files.values()][0])).toEqual(LOUDNESS);
      // The edit's write already carried the measure: nothing is written again for it.
      expect(saves(calls)).toHaveLength(2);
    });

    it('is written when the first write fails and a later one succeeds', async () => {
      const { state, files } = page();
      const projects = host();
      await projects.ready();
      projects.attach(FACTS, context, LOAD_LOOK);
      state.fail = true;
      projects.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
      await flushProjects();
      projects.state!.setLoudness(LOUDNESS);
      state.fail = false;
      await flushProjects();
      await flushProjects();
      expect(stored([...files.values()][0])).toEqual(LOUDNESS);
    });

    it('is written before a save asked for (Ctrl+S) resolves, when it arrives while the first write is under way', async () => {
      const { state, files, calls } = page();
      let open!: () => void;
      state.saveGate = new Promise<void>((resolve) => (open = resolve));
      const projects = host();
      await projects.ready();
      projects.attach(FACTS, context, LOAD_LOOK);
      const keeping = projects.keep();
      await vi.waitFor(() => expect(saves(calls)).toHaveLength(1));
      projects.state!.setLoudness(LOUDNESS);
      state.saveGate = null;
      open();
      await keeping;
      // Nothing is left waiting, so the header can say "Saved" for this save.
      expect(writeStatusOf(projects.id).unwritten).toBe(false);
      expect(stored([...files.values()][0])).toEqual(LOUDNESS);
    });

    it('causes no write when the project has no file and nothing is waiting', async () => {
      const { calls } = page();
      const projects = host();
      await projects.ready();
      projects.attach(FACTS, context, LOAD_LOOK);
      projects.state!.setLoudness(LOUDNESS);
      await flushProjects();
      expect(saves(calls)).toHaveLength(0);
    });
  });

  it('keeps the project of a play not changed when asked to', async () => {
    const { files } = page();
    const projects = host();
    await projects.ready();
    await projects.keep();
    expect(files.size).toBe(0);
    projects.attach(FACTS, context, LOAD_LOOK);
    await projects.keep();
    expect(files.size).toBe(1);
  });

  it('does not keep the time line fitted again to a play that changed', async () => {
    const { files } = page();
    const projects = host();
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    projects.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
    await flushProjects();
    const written = JSON.stringify([...files.values()]);
    const longer = { ...FACTS, play: { ...FACTS.play, end: FACTS.play.end + 5000 } };
    expect(projects.attach(longer, context, LOAD_LOOK).origin).toBe('fitted');
    await flushProjects();
    expect(JSON.stringify([...files.values()])).toBe(written);
  });

  it('opens the version saved last, or the one asked for', async () => {
    const { files, metas, saved } = page();
    for (const [id, at] of [
      [ID_A, 100],
      [ID_B, 200],
    ] as const) {
      files.set(id, { layout: 5 });
      metas.set(id, { ...META, name: id });
      saved.set(id, at);
    }
    const latest = host();
    await latest.ready();
    expect(latest.id).toBe(ID_B);
    expect(latest.name).toBe(ID_B);
    const asked = host(ID_A);
    await asked.ready();
    expect(asked.id).toBe(ID_A);
    expect(asked.storedAt).toBe(1);
    // A version that is not there any more leaves a draft.
    const gone = host('cccccccccccc');
    await gone.ready();
    expect(gone.id).toBeNull();
  });

  it('opens what was saved, and tells when the saved file could not be read', async () => {
    const { state } = page();
    const first = host();
    await first.ready();
    first.attach(FACTS, context, LOAD_LOOK);
    first.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
    await flushProjects();
    const second = host();
    await second.ready();
    expect(second.id).toBe(first.id);
    expect(second.attach(FACTS, context, LOAD_LOOK).origin).toBe('kept');
    expect(second.state!.project.layoutPresetId).toBe('edited');
    state.damaged = true;
    const third = host();
    await third.ready();
    const attached = third.attach(FACTS, context, LOAD_LOOK);
    expect(attached.origin).toBe('new');
    expect(attached.notes.join(' ')).toMatch(/could not be read/);
    // What could not be read is a draft: its changes make a version with an id of its own.
    expect(third.id).toBeNull();
  });

  it('sets an unusable saved project aside before a new one is written over it', async () => {
    const { calls, files } = page();
    files.set(ID_A, { layout: 5 });
    const projects = host();
    await projects.ready();
    const attached = projects.attach(FACTS, context, LOAD_LOOK);
    projects.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
    await flushProjects();
    expect(attached.origin).toBe('new');
    expect(attached.notes.join(' ')).toMatch(/could not be used.*kept as abc\.json\.damaged/);
    const order = calls.map((call) => call.channel);
    expect(order.indexOf('projects.setAside')).toBeGreaterThan(-1);
    expect(order.indexOf('projects.setAside')).toBeLessThan(order.indexOf('projects.save'));
    // The version keeps its id; its file is made again.
    expect(projects.id).toBe(ID_A);
    expect(saves(calls)[0]!.request).toMatchObject({ id: ID_A, create: true });
  });

  it('writes nothing when an edit in progress is taken back, and the step it becomes is written', async () => {
    const { calls } = page();
    const projects = host();
    await projects.ready();
    projects.attach(FACTS, context, LOAD_LOOK);
    const state = projects.state!;
    // A play nobody edited has no file: a preview that is taken back does not make one.
    state.preview({ layoutPresetId: 'previewed' });
    state.cancel();
    await flushProjects();
    expect(saves(calls)).toHaveLength(0);
    expect(projects.id).toBeNull();
    state.commit({ layoutPresetId: 'edited' }, 'Edit');
    await flushProjects();
    calls.length = 0;
    state.preview({ layoutPresetId: 'previewed' });
    state.cancel();
    await flushProjects();
    expect(saves(calls)).toHaveLength(0);
    // An edit that ends as a step is written.
    state.preview({ layoutPresetId: 'again' });
    state.commit({ layoutPresetId: 'again' }, 'Edit again');
    await flushProjects();
    expect(saves(calls)).toHaveLength(1);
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
    second.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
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
    second.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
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
    third.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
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
    const { state, files } = page();
    files.set(ID_A, { layout: 5 });
    const projects = host();
    state.failGet = true;
    await expect(projects.ready()).rejects.toThrow();
    state.failGet = false;
    await projects.ready();
    expect(projects.attach(FACTS, context, LOAD_LOOK).origin).toBe('new');
  });
});

describe('the project of a play', () => {
  it('is the play’s own: a replay by its file’s hash, Auto by the difficulty’s MD5', () => {
    const auto = projectOfPlay({ replay: null, beatmapMd5: 'c'.repeat(32), title: 'Song' });
    expect(auto.play).toEqual({ kind: 'auto', md5: 'c'.repeat(32) });
    expect(auto.describe()).toEqual({
      title: 'Song',
      subtitle: 'Auto',
      beatmapMd5: 'c'.repeat(32),
    });
    const replay = projectOfPlay({
      replay: { id: `stable:${'d'.repeat(32)}`, playerName: 'Someone' } as unknown as ReplayInfo,
      beatmapMd5: 'c'.repeat(32),
      title: 'Song',
    });
    expect(replay.play).toEqual({ kind: 'replay', hash: 'd'.repeat(32) });
    expect(replay.describe().subtitle).toMatch(/^Replay by /);
  });
});
