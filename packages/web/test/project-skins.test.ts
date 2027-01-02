/** A project whose skins cannot be read: one that is away changes nothing, one that is gone is replaced. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SKIN_ID, builtinSceneLooks, withThumbnailSkin } from '@ord/core';
import type { ExportJob, ProjectMeta, ProjectPlay, SkinPresence, ThumbnailDesign } from '@ord/core';
import {
  DEFAULT_TIMELINE_RULES,
  clipSkinOf,
  layoutPresetTracksOf,
  skinClipsOf,
} from '@ord/core/edit';
import { sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import { EMPTY_ONLINE } from '../../../test-support/scene-data.ts';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { startStudioProject } from '../src/layout-presets/project-start.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { forgetLayoutPreset, rememberLayoutPreset } from '../src/prefs/prefs-store.ts';
import { flushProjects } from '../src/project/project-files.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { absentSkin, readableSkinId, takeAbsentSkins } from '../src/skin/absent-skins.ts';
import { loadSkinManifests } from '../src/skin/index.ts';
import { ProjectHost } from '../src/studio/versions/project-host.ts';
import { ProjectSkins } from '../src/play/project-skins.ts';
import { withoutSkins } from '../src/project/skin-replacement.ts';
import { currentStyles } from '../src/render/pack/installed-packs.ts';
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
  checks: [] as unknown[],
  asks: 0,
  exporting: false,
  tellQueue: new Set<(queue: unknown) => void>(),
  broken: false,
  answer: true,
  unwritable: false,
  unlisted: [] as unknown[],
  preset: null as unknown,
  questions: [] as string[][],
  made: [] as string[],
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
  askToExportWithout: (away: { id: string }[], _uses: unknown, _name: string, made: string) => {
    world.made.push(made);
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
  IpcCallError: class extends Error {},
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
      case 'library.listSkins':
        return Promise.resolve([{ id: 'builtin:clean', name: 'Clean', author: '', builtin: true }]);
      case 'library.unlistedSkins':
        return Promise.resolve(world.unlisted);
      case 'layoutPresets.get':
        return Promise.resolve({ layoutPreset: world.preset });
      case 'library.skinManifest':
        return Promise.resolve({ id: request.id });
      case 'sources.findSkins':
        world.checks.push(request.ids);
        return Promise.resolve(null);
      case 'export.queue':
        return Promise.resolve(queueNow());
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
        if (world.unwritable) return Promise.reject(new Error('no space'));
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
    if (event === 'export.changed') {
      world.tellQueue.add(listener);
      return () => world.tellQueue.delete(listener);
    }
    if (event !== 'sources.changed') return () => {};
    world.announce.add(listener);
    return () => world.announce.delete(listener);
  },
  onLibraryChanged: (_ord: unknown, listener: () => void) => {
    world.announce.add(listener);
    return () => world.announce.delete(listener);
  },
}));

const queueNow = () => ({ items: world.exporting ? [{ state: 'running' }] : [] });

/** An export starts or ends. */
function exporting(on: boolean): void {
  world.exporting = on;
  for (const tell of world.tellQueue) tell(queueNow());
}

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
  const follow = vi.fn();
  let playing = false;
  const show = () =>
    skins.shown({ reload, follow, studioOpen: () => true, playing: () => playing });
  show();
  await skins.settle();
  return {
    play: (on: boolean) => (playing = on),
    /** What a reload does: the playback is loaded and shown again, and the studio opens. */
    async remount() {
      await skins.look();
      show();
      await skins.settle();
    },
    host,
    state,
    skins,
    reload,
    follow,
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
    project: state.committed,
    state,
    without,
    openMixer: () => {},
    youtubeFiles: {} as never,
    stillOpen: () => true,
  });
  return world.jobs.at(-1) as ExportJob;
}

const skinsOf = (timeline: Parameters<typeof skinClipsOf>[0]) => [
  ...new Set(skinClipsOf(timeline).map((clip) => clipSkinOf(clip, 'horizontal')?.skinId)),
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
  Object.assign(world, {
    saves: 0,
    checks: [],
    asks: 0,
    broken: false,
    answer: true,
    unwritable: false,
    unlisted: [],
    preset: null,
    exporting: false,
  });
  world.tellQueue.clear();
  world.toasts.length = 0;
  world.questions.length = 0;
  world.made.length = 0;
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
  vi.restoreAllMocks();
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
    await third.remount();
    expect(readableSkinId(MINE)).toBe(MINE);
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
    const before = file();
    expect(await skins.beforeExport()).toBeNull();
    expect(world.jobs).toEqual([]);
    await close();
    expect(file()).toEqual(before);
  });

  it('looks into the osu! folders again now and then, and when the window is used again', async () => {
    world.presence.set(MINE, AWAY);
    const { skins, reload, close } = await open(id);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(world.checks).toEqual([[MINE]]);
    expect(reload).not.toHaveBeenCalled();
    world.presence.set(MINE, HERE('Mine'));
    // Not under an export being set up.
    const release = skins.hold();
    window.dispatchEvent(new Event('focus'));
    await settled();
    expect(world.checks).toHaveLength(1);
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
    expect(world.checks).toEqual([]);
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
    // What was found last counts: the export is not made in silence.
    expect(await skins.beforeExport()).toEqual(new Set([MINE]));
    expect(world.questions).toEqual([[MINE]]);
    expect(state.undoLabel).toBeNull();
    expect(world.toasts).toHaveLength(said);
    await close();
  });
});

describe('a skin of another installation than the one read now', () => {
  const ELSEWHERE: SkinPresence = {
    state: 'away',
    name: 'Mine',
    reason: 'elsewhere',
    folder: '/first/osu!',
  };

  it('leaves the project as it is until its own installation is read again', async () => {
    const first = await open(id);
    first.state.commit({ layoutPresetId: 'first' }, 'Edit');
    await first.close();
    const before = file();

    world.presence.set(MINE, ELSEWHERE);
    const second = await open(id);
    expect(second.state.undoLabel).toBeNull();
    expect(world.toasts).toEqual([
      'The skin “Mine” is in /first/osu!, not in the osu! stable folder that is read now. The video uses Clean meanwhile; the project keeps your choice.',
    ]);
    const without = await second.skins.beforeExport();
    expect(world.questions).toEqual([[MINE]]);
    expect(skinsOf((await exportJob(second.state, without!)).timeline)).toEqual([DEFAULT_SKIN_ID]);
    second.state.commit({ layoutPresetId: 'second' }, 'Edit');
    await second.close();
    expect(file()).toEqual({ ...before, layoutPresetId: 'second' });

    const third = await open(id);
    world.presence.set(MINE, HERE('Mine'));
    for (const announce of world.announce) announce();
    await settled();
    expect(third.reload).toHaveBeenCalledTimes(1);
    await third.remount();
    expect(readableSkinId(MINE)).toBe(MINE);
    await third.close();
    expect(file()).toEqual({ ...before, layoutPresetId: 'second' });
  });

  it('is told of when the folder that could not be read turns out to be another one', async () => {
    world.presence.set(MINE, AWAY);
    const { state, close } = await open(id);
    expect(world.toasts).toHaveLength(1);
    world.presence.set(MINE, ELSEWHERE);
    for (const announce of world.announce) announce();
    await settled();
    for (const announce of world.announce) announce();
    await settled();
    expect(world.toasts).toHaveLength(2);
    expect(world.toasts[1]).toMatch(/ is in \/first\/osu!, not in the osu! stable folder /);
    expect(state.undoLabel).toBeNull();
    await close();
  });
});

describe('the skins that are away and an export', () => {
  it('shows a skin the export found to be back once the export is set up or cancelled', async () => {
    world.presence.set(MINE, AWAY);
    const { skins, reload, remount, close } = await open(id);
    const said = world.toasts.length;
    const release = skins.hold();
    world.presence.set(MINE, HERE('Mine'));
    expect(await skins.beforeExport()).toEqual(new Set());
    expect(world.questions).toEqual([]);
    await settled();
    // It is not shown yet.
    expect(reload).not.toHaveBeenCalled();
    expect(world.toasts).toHaveLength(said);
    release();
    await settled();
    expect(reload).toHaveBeenCalledTimes(1);
    await remount();
    expect(world.toasts.slice(said)).toEqual(['The skin “Mine” can be read again and is shown.']);
    expect(readableSkinId(MINE)).toBe(MINE);
    await close();
  });

  it('shows the default skin, and says so, once the export that found a skin to be away is over', async () => {
    const { skins, reload, remount, close } = await open(id);
    const release = skins.hold();
    world.presence.set(MINE, AWAY);
    expect(await skins.beforeExport()).toEqual(new Set([MINE]));
    expect(world.questions).toEqual([[MINE]]);
    expect([reload.mock.calls.length, world.toasts]).toEqual([0, []]);
    release();
    await settled();
    expect(reload).toHaveBeenCalledTimes(1);
    await remount();
    expect(world.toasts).toEqual([expect.stringMatching(/^The skin “Mine” is in a folder of /)]);
    await close();
  });

  it('asks only of the skins the video is made with', async () => {
    const stored = world.files.get(id)!.project as StudioState['project'];
    for (const clip of stored.timeline.video.flatMap((track) => track.clips)) {
      if ('skinId' in clip && clip.skinId === ICONS) clip.disabled = true;
    }
    world.presence.set(ICONS, { state: 'away', name: 'Icons', reason: 'unreadable' });
    const { skins, state, close } = await open(id);
    // The thumbnail and the disabled clips have it.
    expect(world.toasts).toEqual([
      expect.stringContaining('. The thumbnail uses text badges for the mod icons meanwhile; '),
    ]);
    const without = await skins.beforeExport();
    expect(world.questions).toEqual([]);
    // The job does not name it all the same.
    expect(JSON.stringify(await exportJob(state, without!))).not.toContain(ICONS);
    await close();
  });

  it('looks into no folder while the video plays or an export runs', async () => {
    world.presence.set(MINE, AWAY);
    const { play, reload, close } = await open(id);
    play(true);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(world.checks).toEqual([]);
    world.presence.set(MINE, HERE('Mine'));
    for (const announce of world.announce) announce();
    await settled();
    expect(reload).not.toHaveBeenCalled();
    world.presence.set(MINE, AWAY);
    play(false);
    exporting(true);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(world.checks).toEqual([]);
    exporting(false);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(world.checks).toEqual([[MINE]]);
    await close();
  });
});

describe('a skin that is away and comes back to the project by Undo or Redo', () => {
  type Project = StudioState['project'];
  const clips = (project: Project) => project.timeline.video.flatMap((track) => track.clips);
  const PLACES: Record<string, (project: Project) => void> = {
    'the gameplay': (project) => {
      for (const clip of clips(project)) if (clip.kind === 'playfield') clip.look.skinId = MINE;
    },
    'a sound': (project) => {
      for (const clip of project.timeline.audio.flatMap((track) => track.clips)) {
        if ('skinId' in clip && clip.skinId !== undefined) clip.skinId = MINE;
      }
    },
    'a skin element': (project) => {
      for (const clip of skinClipsOf(project.timeline)) {
        if (clip.kind === 'element') clip.skinId = MINE;
      }
    },
    'the mod icons of a clip': (project) => {
      const board = clips(project).find(
        (clip) => clip.kind === 'element' && clip.type === 'leaderboard',
      ) as { skinId?: string };
      board.skinId = MINE;
    },
    'the thumbnail': (project) => {
      project.thumbnail = { ...project.thumbnail, skinId: MINE };
    },
    'the look of new cards': (project) => {
      project.scenes.results[0] = { ...project.scenes.results[0]!, skinId: MINE };
    },
  };

  it.each(Object.keys(PLACES))('is looked for again: %s', async (place) => {
    const stored = world.files.get(id)!.project as Project;
    const none = withoutSkins(stored, new Set([MINE, ICONS]), currentStyles())!;
    const plain = structuredClone({ ...stored, ...none.changes });
    const named = structuredClone(plain);
    PLACES[place]!(named);
    world.files.get(id)!.project = named;
    world.presence.set(MINE, AWAY);
    const { state, reload, close } = await open(id);
    expect(world.toasts).toHaveLength(1);
    const { timeline, thumbnail, scenes } = plain;
    expect(state.commit({ timeline, thumbnail, scenes }, 'Skin').ok).toBe(true);
    await settled();
    const { asks } = world;
    await vi.advanceTimersByTimeAsync(60_000);
    expect([world.asks, world.checks]).toEqual([asks, []]);

    state.undo();
    await settled();
    expect(world.asks).toBeGreaterThan(asks);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(world.checks).toEqual([[MINE]]);
    state.redo();
    await settled();
    world.presence.set(MINE, HERE('Mine'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reload).not.toHaveBeenCalled();
    state.undo();
    await settled();
    expect(reload).toHaveBeenCalledTimes(1);
    await close();
  });
});

describe('a skin that was gone and is there again', () => {
  it('is drawn at once when Undo brings it back: clips, mod icons and thumbnail', async () => {
    world.presence.set(MINE, GONE);
    world.presence.set(ICONS, GONE);
    const { state, reload, remount, close } = await open(id);
    expect(state.undoLabel).toBe('Skin not found: using Clean');
    const said = world.toasts.length;
    world.presence.set(MINE, HERE('Mine'));
    world.presence.set(ICONS, HERE('Icons'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reload).not.toHaveBeenCalled();
    state.undo();
    await settled();
    expect(reload).toHaveBeenCalledTimes(1);
    await remount();
    expect([MINE, ICONS].map(readableSkinId)).toEqual([MINE, ICONS]);
    expect(state.project.thumbnail.skinId).toBe(ICONS);
    expect(world.toasts).toHaveLength(said);
    await close();
  });

  it('is drawn once it is imported again while the project names it', async () => {
    world.presence.set(ICONS, GONE);
    const { state, reload, close } = await open(id);
    state.undo();
    await settled();
    const said = world.toasts.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect([reload.mock.calls.length, world.toasts.length, world.checks]).toEqual([0, said, []]);
    expect(state.project.thumbnail.skinId).toBe(ICONS);
    world.presence.set(ICONS, HERE('Icons'));
    for (const announce of world.announce) announce();
    await settled();
    expect(reload).toHaveBeenCalledTimes(1);
    await close();
  });

  it('is seen to be missing when Undo brings back one that was there', async () => {
    const { state, reload, close } = await open(id);
    const plain = withoutSkins(state.project, new Set([MINE, ICONS]), currentStyles())!;
    expect(state.commit(plain.changes, 'Skin').ok).toBe(true);
    await settled();
    world.presence.set(ICONS, AWAY);
    state.undo();
    await settled();
    expect(reload).toHaveBeenCalledTimes(1);
    await close();
  });
});

describe('another version opened on the same screen', () => {
  it('has its skins seen to, also those the version before it named', async () => {
    world.presence.set(MINE, GONE);
    const { state, skins, close } = await open(id);
    const { project } = state;
    state.undo();
    const named = state.project;
    state.redo();
    expect(state.project).toBe(project);
    expect(skins.unasked).toBe(false);
    state.reset(named);
    expect(skins.unasked).toBe(true);
    await skins.lookAtNew();
    expect(skins.unasked).toBe(false);
    await skins.settle();
    expect(skinsOf(state.timeline)).toEqual([DEFAULT_SKIN_ID]);
    expect(state.undoLabel).toBe('Skin not found: using Clean');
    await close();
  });
});

describe('an export of a project whose skins are gone', () => {
  it('goes on with the default skin, and the playback follows once it is over', async () => {
    const { state, skins, follow, close } = await open(id);
    world.presence.set(MINE, GONE);
    const release = skins.hold();
    expect(await skins.beforeExport()).toEqual(new Set());
    expect(skinsOf(state.timeline)).toEqual([DEFAULT_SKIN_ID]);
    expect(world.toasts).toEqual([expect.stringMatching(/ Undo brings your choice back\.$/)]);
    expect(skins.held).toBe(true);
    skins.followLater();
    expect(skinsOf((await exportJob(state, new Set())).timeline)).toEqual([DEFAULT_SKIN_ID]);
    expect(follow).not.toHaveBeenCalled();
    release();
    expect(follow).toHaveBeenCalledTimes(1);
    expect(skins.held).toBe(false);
    state.undo();
    expect(skinsOf(state.timeline)).toEqual([MINE]);
    expect(state.undoLabel).toBeNull();
    await close();
  });

  it('does not follow when nothing was held back', async () => {
    const { skins, follow, close } = await open(id);
    skins.hold()();
    expect(follow).not.toHaveBeenCalled();
    await close();
  });

  it('is not made while the change cannot be saved, and says so', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { skins, close } = await open(id);
    const release = skins.hold();
    world.presence.set(MINE, GONE);
    world.unwritable = true;
    for (let press = 0; press < 2; press++) {
      expect(await skins.beforeExport()).toBeNull();
      expect(world.toasts.at(-1)).toMatch(/^Not saved .* the video was not exported\.$/);
    }
    world.unwritable = false;
    expect(await skins.beforeExport()).toEqual(new Set());
    release();
    await close();
    expect(skinsOf((file() as unknown as StudioState['project']).timeline)).toEqual([
      DEFAULT_SKIN_ID,
    ]);
  });

  it('is not made when the project refuses the change, and says why', async () => {
    const { state, skins, close } = await open(id);
    const release = skins.hold();
    world.presence.set(MINE, GONE);
    vi.spyOn(state, 'commit').mockReturnValue({ ok: false, reason: 'It is too long.' });
    expect(await skins.beforeExport()).toBeNull();
    expect(world.toasts.at(-1)).toMatch(/the video was not exported: It is too long\.$/);
    release();
    await close();
  });
});

describe('the thumbnail saved as a picture', () => {
  const save = vi.fn(async (design: Readonly<ThumbnailDesign>) => design);
  beforeEach(() => void save.mockClear());

  it('is asked about once while its skin is away, and drawn with text badges', async () => {
    world.presence.set(ICONS, { state: 'away', name: 'Icons', reason: 'unreadable' });
    const { state, skins, close } = await open(id);
    const saved = await skins.saveThumbnail(save);
    expect(world.questions).toEqual([[ICONS]]);
    expect(world.made).toEqual(['thumbnail']);
    expect(saved).not.toBeNull();
    expect(saved!.skinId).toBeUndefined();
    expect(state.committed.thumbnail.skinId).toBe(ICONS);
    expect(state.undoLabel).toBeNull();
    await close();
  });

  it('of a design the studio changed since is that design, asked about for its own skin', async () => {
    const { state, skins, close } = await open(id);
    const pressed = { ...state.committed.thumbnail, styleHidden: true };
    expect(await skins.saveThumbnail(save, pressed)).toBe(pressed);
    state.commit({ thumbnail: withThumbnailSkin(pressed, null) }, 'Mod icons');
    const { thumbnail } = state.committed;
    expect(await skins.saveThumbnail(save, pressed)).toBe(pressed);
    expect(world.questions).toEqual([]);

    world.presence.set(ICONS, { state: 'away', name: 'Icons', reason: 'unreadable' });
    expect((await skins.saveThumbnail(save, pressed))!.skinId).toBeUndefined();
    expect(world.questions).toEqual([[ICONS]]);
    expect(world.made).toEqual(['thumbnail']);
    world.answer = false;
    expect(await skins.saveThumbnail(save, pressed)).toBeNull();
    expect(state.committed.thumbnail).toBe(thumbnail);
    await close();
  });

  it('of a design whose skin is gone takes text badges, each time it is made', async () => {
    const { state, skins, close } = await open(id);
    const pressed = { ...state.committed.thumbnail, styleHidden: true };
    world.presence.set(ICONS, GONE);
    const release = skins.hold();
    for (let made = 0; made < 2; made++) {
      const saved = await skins.saveThumbnail(save, pressed);
      expect(saved).toMatchObject({ styleHidden: true });
      expect(saved!.skinId).toBeUndefined();
    }
    expect(state.committed.thumbnail.skinId).toBeUndefined();
    expect(world.questions).toEqual([]);
    release();
    await close();
  });

  it('is not saved when the user cancels', async () => {
    world.presence.set(ICONS, { state: 'away', name: 'Icons', reason: 'unreadable' });
    world.answer = false;
    const { skins, close } = await open(id);
    expect(await skins.saveThumbnail(save)).toBeNull();
    expect(save).not.toHaveBeenCalled();
    await close();
  });

  it('takes text badges first, in one step, when its skin is gone', async () => {
    const { state, skins, close } = await open(id);
    world.presence.set(ICONS, GONE);
    const saved = await skins.saveThumbnail(save);
    expect(saved!.skinId).toBeUndefined();
    expect(world.questions).toEqual([]);
    expect(world.toasts).toEqual([expect.stringMatching(/ Undo brings your choice back\.$/)]);
    expect(state.committed.thumbnail.skinId).toBeUndefined();
    state.undo();
    expect(state.committed.thumbnail.skinId).toBe(ICONS);
    expect(state.undoLabel).toBeNull();
    await close();
  });

  it('is never asked about for the skins of the video, nor without a skin', async () => {
    world.presence.set(MINE, AWAY);
    const { state, skins, close } = await open(id);
    expect((await skins.saveThumbnail(save))!.skinId).toBe(ICONS);
    const { thumbnail } = state.committed;
    state.commit({ thumbnail: withThumbnailSkin(thumbnail, null) }, 'Mod icons');
    world.presence.set(ICONS, { state: 'away', name: 'Icons', reason: 'unreadable' });
    const { asks } = world;
    await skins.saveThumbnail(save);
    expect(save).toHaveBeenCalledTimes(2);
    expect(world.asks).toBe(asks);
    expect(world.questions).toEqual([]);
    await close();
  });

  it('leaves the clips whose skin an undo brought back, though the project cannot be saved', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    world.presence.set(MINE, GONE);
    const { state, skins, close } = await open(id);
    state.undo();
    expect(skinsOf(state.timeline)).toEqual([MINE]);
    world.unwritable = true;
    expect((await skins.saveThumbnail(save))!.skinId).toBe(ICONS);
    expect(skinsOf(state.timeline)).toEqual([MINE]);
    world.unwritable = false;
    await close();
  });

  it('changes nothing else when its own skin is gone, not even a clip of that skin', async () => {
    const stored = world.files.get(id)!.project as StudioState['project'];
    stored.thumbnail = withThumbnailSkin(stored.thumbnail, MINE);
    const { state, skins, remount, close } = await open(id);
    world.presence.set(MINE, GONE);
    expect((await skins.saveThumbnail(save))!.skinId).toBeUndefined();
    expect(state.committed.thumbnail.skinId).toBeUndefined();
    expect(skinsOf(state.timeline)).toEqual([MINE]);
    expect(world.toasts).toEqual([expect.stringContaining('the mod icons of the thumbnail')]);
    // The clips are still to be seen to, as the studio opens.
    await remount();
    expect(skinsOf(state.timeline)).toEqual([DEFAULT_SKIN_ID]);
    await close();
  });

  it('is not saved while its own change cannot be, however often it is asked for', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { skins, close } = await open(id);
    world.presence.set(ICONS, GONE);
    world.unwritable = true;
    for (let press = 0; press < 2; press++) {
      expect(await skins.saveThumbnail(save)).toBeNull();
      expect(world.toasts.at(-1)).toMatch(/^Not saved .* the thumbnail was not exported\.$/);
    }
    expect(save).not.toHaveBeenCalled();
    world.unwritable = false;
    expect(await skins.saveThumbnail(save)).not.toBeNull();
    await close();
  });

  it('beside a video is not asked about again for a skin the user exports without', async () => {
    const stored = world.files.get(id)!.project as StudioState['project'];
    stored.thumbnail = withThumbnailSkin(stored.thumbnail, MINE);
    world.presence.set(MINE, AWAY);
    const { skins, close } = await open(id);
    const release = skins.hold();
    await skins.beforeExport();
    expect((await skins.saveThumbnail(save))!.skinId).toBeUndefined();
    expect(world.questions).toEqual([[MINE]]);
    release();
    // Another time is another question.
    await skins.saveThumbnail(save);
    expect(world.questions).toEqual([[MINE], [MINE]]);
    await close();
  });
});

describe('a new project from a layout preset whose skin is gone', () => {
  afterEach(() => forgetLayoutPreset());

  it('has the default skin and nothing to undo, and leaves no file when nothing is edited', async () => {
    const [stored] = [...world.files.values()];
    const { timeline } = stored!.project as StudioState['project'];
    world.files.clear();
    world.presence.set(MINE, GONE);
    world.unlisted = [{ id: MINE, name: 'Mine', state: 'gone' }];
    world.preset = newLayoutPreset(
      'Look',
      {
        tracks: layoutPresetTracksOf(timeline, 1000 / 60, () => 'Mine'),
        skin: { ...sampleLayoutPreset().parts.skin!, name: 'Mine' },
      },
      '1.0.0',
      null,
    );
    rememberLayoutPreset({ id: 'layoutPreset:1', name: 'Look' });
    const scenes = builtinSceneLooks();
    const notices: (string | null)[] = [];
    const host = new ProjectHost(
      { play: PLAY },
      scenes,
      () => DEFAULT_TIMELINE_RULES,
      () => 1000 / 60,
      async (opened) => {
        const inputs = { scenes, autoPlay: true, prefs: DEFAULT_PREFS };
        const started = await startStudioProject(opened, inputs);
        notices.push(started.notice);
        return started;
      },
      () => ({ title: 'Song', subtitle: 'Auto', beatmapMd5: null }),
    );
    await host.ready();
    const { state } = host.attach(
      FAILED,
      () => ({ mediaLengths: new Map(), resolvedRects: new Map() }),
      LOAD_LOOK,
    );
    const skins = new ProjectSkins({ state: () => host.state, projectId: () => host.id });
    await skins.look();
    skins.shown({
      reload: vi.fn(),
      follow: vi.fn(),
      studioOpen: () => true,
      playing: () => false,
    });
    await skins.settle();
    expect(skinsOf(state.timeline)).toEqual([DEFAULT_SKIN_ID]);
    expect(notices).toEqual([expect.stringContaining('“Mine”')]);
    expect(state.undoLabel).toBeNull();
    skins.dispose();
    host.dispose();
    await flushProjects();
    expect(world.files.size).toBe(0);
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
