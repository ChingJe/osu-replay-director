/**
 * A project whose skins cannot be read: one that is away leaves the project and its file as they
 * were through opening, editing, saving and exporting, until it is back; one that is gone is
 * replaced as a step the user can undo.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SKIN_ID, builtinSceneLooks } from '@ord/core';
import type { ExportJob, ProjectMeta, ProjectPlay, SkinPresence } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, clipSkinOf, skinClipsOf } from '@ord/core/edit';
import { EMPTY_ONLINE } from '../../../test-support/scene-data.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { flushProjects } from '../src/project/project-files.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { absentSkin, readableSkinId, takeAbsentSkins } from '../src/skin/absent-skins.ts';
import { loadSkinManifests } from '../src/skin/index.ts';
import { ProjectHost } from '../src/studio/versions/project-host.ts';
import { ProjectSkins } from '../src/play/project-skins.ts';
import { openProjectExport } from '../src/export-ui/export-host.ts';
import { FAILED, wholeProject } from './skin-project.ts';
import { LOAD_LOOK } from './project-fixtures.ts';

const PLAY: ProjectPlay = { kind: 'auto', md5: 'b'.repeat(32) };
const MINE = 'stable:Mine';
const ICONS = 'imported:icons';

const world = vi.hoisted(() => ({
  toasts: [] as string[],
  presence: new Map<string, unknown>(),
  files: new Map<string, { project: unknown; meta: unknown }>(),
  saves: 0,
  checks: 0,
  asks: 0,
  broken: false,
  answer: true,
  questions: [] as string[][],
  jobs: [] as unknown[],
  announce: new Set<() => void>(),
}));

vi.mock('../src/ui/toast.ts', () => ({
  showToast: (message: string) => {
    world.toasts.push(message);
    return { dismiss: () => {} };
  },
}));
vi.mock('../src/export-ui/away-skins-question.ts', () => ({
  askToExportWithout: (away: { id: string }[]) => {
    world.questions.push(away.map(({ id }) => id));
    return Promise.resolve(world.answer);
  },
}));
vi.mock('../src/export-ui/export-dialog.ts', () => ({
  openExportDialog: (job: unknown) => {
    world.jobs.push(job);
    return Promise.resolve();
  },
}));
vi.mock('../src/ipc.ts', () => ({
  call: (
    channel: string,
    request: { id: string; ids: string[]; project: unknown; meta: unknown },
  ) => {
    switch (channel) {
      case 'library.skinPresence':
        world.asks++;
        if (world.broken) return Promise.reject(new Error('no answer'));
        return Promise.resolve(
          request.ids.map((id) => world.presence.get(id) ?? { state: 'here', name: id }),
        );
      case 'library.skinManifest':
        return Promise.resolve({ id: request.id });
      case 'sources.check':
        world.checks++;
        return Promise.resolve([]);
      case 'styleFolders.follow':
        return Promise.resolve([]);
      case 'assets.list':
        return Promise.resolve([]);
      case 'projects.list':
        return Promise.resolve(
          [...world.files].map(([id, { meta }]) => ({
            id,
            meta,
            modifiedAt: 1,
            bytes: 1,
            damaged: false,
          })),
        );
      case 'projects.get':
        return Promise.resolve({
          status: 'ok',
          modifiedAt: 1,
          version: 2,
          ...world.files.get(request.id)!,
        });
      case 'projects.save':
        world.saves++;
        world.files.set(
          request.id,
          structuredClone({ project: request.project, meta: request.meta }),
        );
        return Promise.resolve(null);
      default:
        return Promise.reject(new Error(`unexpected call: ${channel}`));
    }
  },
  onEvent: (_ord: unknown, event: string, listener: () => void) => {
    if (event !== 'sources.changed') return () => {};
    world.announce.add(listener);
    return () => world.announce.delete(listener);
  },
  onLibraryChanged: (_ord: unknown, listener: () => void) => {
    world.announce.add(listener);
    return () => world.announce.delete(listener);
  },
}));

const HERE = (name: string): SkinPresence => ({ state: 'here', name });
const AWAY: SkinPresence = { state: 'away', name: 'Mine', reason: 'unreadable' };
const GONE: SkinPresence = { state: 'gone', name: null };

/** Lets the promises already queued run. */
async function settled(): Promise<void> {
  for (let n = 0; n < 30; n++) await Promise.resolve();
}

/** A run of the player screen on the stored project: mounted, with the studio open. */
async function open(id: string) {
  const host = new ProjectHost(
    { play: PLAY, id },
    builtinSceneLooks(),
    () => DEFAULT_TIMELINE_RULES,
    () => 1000 / 60,
    (opened) => Promise.resolve(opened),
    () => ({ title: 'Song', subtitle: 'Auto', beatmapMd5: null }),
  );
  await host.ready();
  const { state } = host.attach(
    FAILED,
    () => ({ mediaLengths: new Map(), resolvedRects: new Map() }),
    { ...LOAD_LOOK, skinId: MINE },
  );
  const skins = new ProjectSkins({ state: () => host.state, projectId: () => host.id });
  await skins.look();
  const reload = vi.fn();
  skins.shown({ reload, studioOpen: () => true });
  await skins.settle();
  return {
    host,
    state,
    skins,
    reload,
    close: async () => {
      await flushProjects();
      skins.dispose();
      host.dispose();
    },
  };
}

async function exportJob(state: StudioState, without: ReadonlySet<string>): Promise<ExportJob> {
  await openProjectExport({
    source: {
      kind: 'auto',
      beatmap: { setId: 'imported:set', md5: 'b'.repeat(32) },
      mods: [],
      cursor: DEFAULT_PREFS.auto.cursor,
      playedAt: 0,
      utcOffset: 0,
    },
    online: EMPTY_ONLINE,
    prefs: DEFAULT_PREFS,
    onPrefsChange: () => {},
    state,
    without,
    openMixer: () => {},
    stillOpen: () => true,
  });
  return world.jobs.at(-1) as ExportJob;
}

const skinsOf = (timeline: Parameters<typeof skinClipsOf>[0]) => [
  ...new Set(skinClipsOf(timeline).map((clip) => clipSkinOf(clip)?.skinId)),
];

let id: string;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', { activeElement: null });
  const listeners = new EventTarget();
  vi.stubGlobal('window', {
    ord: {},
    setInterval: (run: () => void, ms: number) => setInterval(run, ms),
    clearInterval: (timer: number) => clearInterval(timer),
    addEventListener: listeners.addEventListener.bind(listeners),
    removeEventListener: listeners.removeEventListener.bind(listeners),
    dispatchEvent: listeners.dispatchEvent.bind(listeners),
  });
  Object.assign(world, { saves: 0, checks: 0, asks: 0, broken: false, answer: true });
  world.toasts.length = 0;
  world.questions.length = 0;
  world.jobs.length = 0;
  world.announce.clear();
  world.presence.clear();
  world.presence.set(DEFAULT_SKIN_ID, HERE('Clean'));
  world.files.clear();
  // Another project each time: what was told of one is remembered for the run.
  id = Math.random().toString(16).slice(2, 14).padEnd(12, '0');
  const project = structuredClone(wholeProject());
  for (const clip of skinClipsOf(project.timeline)) {
    if (clip.kind === 'playfield' || clip.kind === 'fail') clip.look!.skinId = MINE;
    else clip.skinId = MINE;
  }
  const meta: ProjectMeta = {
    name: 'Song',
    plays: [PLAY],
    title: 'Song',
    subtitle: 'Auto',
    beatmapMd5: null,
    durationMs: 1000,
    mediaCount: 0,
    createdAt: 5,
  };
  world.files.set(id, { project, meta });
});

afterEach(() => {
  takeAbsentSkins(new Map([MINE, ICONS].map((skin) => [skin, HERE(skin)])));
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const file = () => structuredClone(world.files.get(id)!.project) as Record<string, unknown>;

describe('a project whose skins are away', () => {
  it('keeps its file through opening, editing, saving and exporting, until they are back', async () => {
    // The skins are there: what the project is, saved once by an edit.
    const first = await open(id);
    first.state.commit({ layoutPresetId: 'first' }, 'Edit');
    await first.close();
    const before = file();
    expect(world.toasts).toEqual([]);

    world.presence.set(MINE, AWAY);
    world.presence.set(ICONS, { state: 'away', name: null, reason: 'unreadable' });
    world.saves = 0;
    const second = await open(id);
    expect(second.state.undoLabel).toBeNull();
    await flushProjects();
    expect(world.saves).toBe(0);
    expect(world.toasts).toEqual([
      expect.stringMatching(/^The skin “Mine” is in a folder of osu! stable .* uses Clean /),
      expect.stringMatching(
        /^A skin of this project is in a folder of the library .* text badges /,
      ),
    ]);
    // What is drawn is the default skin, under the id the project keeps.
    expect(readableSkinId(MINE)).toBe(DEFAULT_SKIN_ID);
    expect((await loadSkinManifests(MINE, DEFAULT_SKIN_ID)).map((skin) => skin?.id)).toEqual([
      DEFAULT_SKIN_ID,
      undefined,
    ]);

    // The studio closed and opened again says nothing more.
    await second.skins.settle();
    expect(world.toasts).toHaveLength(2);

    // An export: asked once, made with the default skin and text badges.
    const without = await second.skins.beforeExport();
    expect(world.questions).toEqual([[MINE, ICONS]]);
    const job = await exportJob(second.state, without!);
    expect(skinsOf(job.timeline)).toEqual([DEFAULT_SKIN_ID]);
    expect(JSON.stringify(job)).not.toMatch(/stable:Mine|imported:icons/);
    expect(second.state.undoLabel).toBeNull();

    // An edit is saved as an edit alone.
    second.state.commit({ layoutPresetId: 'second' }, 'Edit');
    await second.close();
    expect(world.saves).toBeGreaterThan(0);
    expect(file()).toEqual({ ...before, layoutPresetId: 'second' });

    // Opened again in the same run: not told again.
    const third = await open(id);
    expect(world.toasts).toHaveLength(2);

    // The folder is back: the playback is mounted again and the skins are the project's.
    world.presence.set(MINE, HERE('Mine'));
    world.presence.set(ICONS, HERE('Icons'));
    for (const announce of world.announce) announce();
    await settled();
    expect(third.reload).toHaveBeenCalledTimes(1);
    await third.skins.look();
    expect(readableSkinId(MINE)).toBe(MINE);
    await third.skins.settle();
    expect(world.toasts.at(-1)).toBe(
      'The skins “Mine” and “Icons” can be read again and are shown.',
    );
    expect(await third.skins.beforeExport()).toEqual(new Set());
    expect(world.questions).toHaveLength(1);
    expect(skinsOf((await exportJob(third.state, new Set())).timeline)).toEqual([MINE]);
    await third.close();
    expect(file()).toEqual({ ...before, layoutPresetId: 'second' });
  });

  it('makes no export when the user cancels the question', async () => {
    world.presence.set(MINE, AWAY);
    world.answer = false;
    const { skins, close } = await open(id);
    expect(await skins.beforeExport()).toBeNull();
    await close();
  });

  it('looks into the osu! folders again now and then, and when the window is used again', async () => {
    world.presence.set(MINE, AWAY);
    const { skins, reload, close } = await open(id);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(world.checks).toBe(1);
    expect(reload).not.toHaveBeenCalled();
    world.presence.set(MINE, HERE('Mine'));
    // Not under an export being set up.
    const release = skins.hold();
    window.dispatchEvent(new Event('focus'));
    await settled();
    expect(world.checks).toBe(2);
    expect(reload).not.toHaveBeenCalled();
    release();
    await settled();
    expect(reload).toHaveBeenCalledTimes(1);
    await close();
  });

  it('asks nothing of a source that is off, and stops looking when the playback is left', async () => {
    world.presence.set(MINE, { ...AWAY, reason: 'off' } as SkinPresence);
    const { close } = await open(id);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(world.checks).toBe(0);
    await close();
    const { asks } = world;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(world.asks).toBe(asks);
    expect(world.announce.size).toBe(0);
  });

  it('is mounted again when a skin that was read cannot be when the studio opens', async () => {
    const { skins, reload, close } = await open(id);
    world.presence.set(MINE, AWAY);
    await skins.settle();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(world.toasts).toEqual([]);
    await close();
  });

  it('is changed by nothing when the library cannot be asked', async () => {
    world.presence.set(MINE, AWAY);
    const { skins, state, close } = await open(id);
    const said = world.toasts.length;
    world.broken = true;
    await skins.settle();
    expect(await skins.beforeExport()).toEqual(new Set());
    expect(state.undoLabel).toBeNull();
    expect(world.toasts).toHaveLength(said);
    await close();
  });
});

describe('a project whose skins are gone', () => {
  it('takes the default skin and text badges in one step, and says that Undo brings them back', async () => {
    world.presence.set(MINE, GONE);
    world.presence.set(ICONS, GONE);
    const { state, skins, close } = await open(id);
    expect(skinsOf(state.timeline)).toEqual([DEFAULT_SKIN_ID]);
    expect(state.project.thumbnail.skinId).toBeUndefined();
    expect(state.undoLabel).toBe('Skin not found: using Clean');
    expect(world.toasts).toHaveLength(1);
    expect(world.toasts[0]).toMatch(/^2 skins of this project are no longer in the library: /);
    expect(world.toasts[0]).toMatch(/Undo brings your choice back\.$/);

    // One undo brings all of it back, and the studio opening again leaves it.
    state.undo();
    expect(state.undoLabel).toBeNull();
    expect(state.project.thumbnail.skinId).toBe(ICONS);
    await skins.settle();
    expect(skinsOf(state.timeline)).toEqual([MINE]);
    expect(world.toasts).toHaveLength(1);
    // An export cannot be made with it.
    expect(await skins.beforeExport()).toEqual(new Set());
    expect(skinsOf(state.timeline)).toEqual([DEFAULT_SKIN_ID]);
    expect(world.questions).toEqual([]);
    await close();
  });

  it('is replaced once a source that was away has been read without it', async () => {
    world.presence.set(MINE, { ...AWAY, reason: 'reading' } as SkinPresence);
    const { state, reload, close } = await open(id);
    expect(state.undoLabel).toBeNull();
    world.presence.set(MINE, { state: 'gone', name: 'Mine' });
    for (const announce of world.announce) announce();
    await settled();
    expect(reload).not.toHaveBeenCalled();
    expect(state.undoLabel).toBe('Skin not found: using Clean');
    expect(world.toasts.at(-1)).toMatch(/^The skin “Mine” is no longer in the library/);
    expect(absentSkin(MINE)?.state).toBe('gone');
    await close();
  });
});
