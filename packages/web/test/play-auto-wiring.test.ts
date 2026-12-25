/**
 * The connections that make Auto's play the project's: the context sends a change of the options
 * to the project, in the player as in the studio, the options panel asks the context at that
 * moment (not a handler fixed when it was built), and the loader plays an Auto project with its
 * own mods and cursor and lays the time line out for that play, whatever the settings have.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { ProjectMeta, ProjectPlay } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, cursorPathOf } from '@ord/core/edit';
import type { PlayFacts } from '@ord/core/edit';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { AutoSettings } from '../src/prefs/prefs.ts';
import { savePrefs } from '../src/prefs/prefs-store.ts';
import { flushProjects } from '../src/project/project-files.ts';
import { sameLook } from '../src/project/load-look.ts';
import { startNewProject } from '../src/layout-presets/project-start.ts';
import { createPlayContext } from '../src/play/playback-context.ts';
import { loadPlayback } from '../src/play/playback-loader.ts';
import { lookOfOptions, withProjectAuto, withProjectLook } from '../src/play/project-look.ts';
import type { PlayContext } from '../src/play/playback-types.ts';
import { ProjectHost } from '../src/studio/versions/project-host.ts';
import { FACTS, LOAD_LOOK } from './project-fixtures.ts';

const toasts: string[] = [];
vi.mock('../src/ui/toast.ts', () => ({
  showToast: (message: string) => {
    toasts.push(message);
    return { dismiss: () => {} };
  },
}));

// What the loader makes besides the project, which needs a browser: stood in for.
const DT_FACTS: PlayFacts = {
  ...FACTS,
  play: { start: -667, end: 6000, failTime: null, clockRate: 1.5 },
};
const setUp = vi.hoisted(() => vi.fn());
vi.mock('../src/playback/playback-setup.ts', () => ({ setUpPlayback: setUp }));
vi.mock('../src/playback/auto-generator.ts', () => ({
  AutoGenerator: class {
    dispose(): void {}
  },
}));
interface Panel {
  settings: unknown;
  onChange(next: unknown): void;
  onFrames(frames: unknown): void;
}
const panels = vi.hoisted(() => [] as Panel[]);
vi.mock('../src/play/auto-options.ts', () => ({
  AutoOptions: class {
    constructor(config: Panel) {
      panels.push(config);
    }
  },
}));
vi.mock('../src/play/mount-studio.ts', () => ({ mountStudio: () => ({}) }));
vi.mock('../src/play/player-sounds.ts', () => ({
  PlayerSounds: class {
    follow(): Promise<void> {
      return Promise.resolve();
    }
    at(): null {
      return null;
    }
    dispose(): void {}
  },
}));
vi.mock('../src/play/player-panel.ts', () => ({ PlayerPanel: class {} }));
vi.mock('../src/play/timeline-data.ts', () => ({ breakSpans: () => [], objectDensity: () => [] }));
vi.mock('../src/play/new-project-video.ts', () => ({ addBeatmapVideoToNewProject: () => {} }));
vi.mock('../src/play/playback-chrome.ts', () => ({
  showLoadFailure: () => {},
  setScreenState: () => {},
}));
vi.mock('../src/settings/settings-screen.ts', () => ({ openSettings: () => {} }));
vi.mock('../src/export/play-facts.ts', () => ({ playFactsOf: () => DT_FACTS }));
vi.mock('../src/window-full-screen.ts', () => ({ windowFullScreen: () => ({ isOn: false }) }));

const cursorAlong = (x: number) => [
  { time: 0, position: { x, y: 100 }, keys: [] },
  { time: 1000, position: { x: 512 - x, y: 300 }, keys: [] },
];

const AUTO_PLAY: ProjectPlay = { kind: 'auto', md5: 'b'.repeat(32) };
const META: ProjectMeta = {
  name: 'Song',
  plays: [AUTO_PLAY],
  title: 'Song',
  subtitle: 'Auto',
  beatmapMd5: null,
  durationMs: 1000,
  mediaCount: 0,
  createdAt: 5,
};
const DT = [{ acronym: 'DT' }];
const NO_MODS: AutoSettings = DEFAULT_PREFS.auto;
const PROJECT: AutoSettings = {
  ...DEFAULT_PREFS.auto,
  cursor: { ...DEFAULT_PREFS.auto.cursor, style: 'dancer' },
  mods: DT,
};

const files = new Map<string, { project: unknown; meta: ProjectMeta; version: 2 }>();
vi.mock('../src/ipc.ts', () => ({
  call: (channel: string, request: { id?: string; project?: unknown }) => {
    if (channel === 'projects.list') {
      return Promise.resolve(
        [...files].map(([id, file]) => ({
          id,
          meta: file.meta,
          modifiedAt: 1,
          bytes: 10,
          damaged: false,
        })),
      );
    }
    if (channel === 'projects.get') {
      const file = files.get(request.id!);
      return Promise.resolve(
        file === undefined ? { status: 'missing' } : { status: 'ok', modifiedAt: 1, ...file },
      );
    }
    if (channel === 'projects.save') {
      files.set(request.id!, { project: request.project, meta: META, version: 2 });
      return Promise.resolve(null);
    }
    return Promise.reject(new Error(`unexpected call: ${channel}`));
  },
  onEvent: () => () => {},
}));

beforeEach(() => {
  vi.useFakeTimers();
  files.clear();
  toasts.length = 0;
  panels.length = 0;
  setUp.mockReset();
  setUp.mockImplementation((options: { autoMods: unknown }) =>
    Promise.resolve({
      data: { beatmap: {}, parsed: { metadata: {} } },
      replay: null,
      playedAt: 1,
      rules: { mods: options.autoMods },
      notices: [],
      bank: { dispose: () => {} },
      hitSounds: {},
      routeHitSounds: () => {},
      range: { start: 0, end: 1000 },
      audioMissing: false,
      songLength: 60_000,
      session: { events: [], stop: () => {} },
      parts: () => ({ frames: cursorAlong(20) }),
      renderer: { destroy: () => {} },
    }),
  );
  (globalThis as unknown as { window: unknown }).window = {
    ord: {},
    addEventListener: () => {},
  };
  savePrefs({ ...DEFAULT_PREFS, auto: NO_MODS });
});

afterEach(async () => {
  await flushProjects();
  vi.useRealTimers();
  savePrefs(DEFAULT_PREFS);
  delete (globalThis as unknown as { window?: unknown }).window;
});

describe('the play context', () => {
  it('sends a change of Auto’s options to the project, whether the studio is open or not', () => {
    const sent = vi.fn();
    const studio = { active: false, position: () => ({ time: 0, playing: false }) };
    const ctx = createPlayContext({
      options: { master: {} } as never,
      project: {} as never,
      startSeed: {} as never,
      controller: { current: undefined, speed: 1 } as never,
      music: {} as never,
      chrome: { stage: {} } as never,
      signal: new AbortController().signal,
      resume: null,
      wanted: () => ({}) as never,
      applyPrefs: () => {},
      changeAuto: sent,
      dragAuto: () => {},
      changeAutoMods: () => {},
      modsUndo: () => null,
      syncLook: () => {},
      skins: {} as never,
      skinOf: () => null,
      dispose: () => {},
    });
    ctx.loaded = { studio } as never;
    ctx.changeAuto(NO_MODS);
    studio.active = true;
    ctx.changeAuto(PROJECT);
    expect(sent.mock.calls).toEqual([[NO_MODS], [PROJECT]]);
  });
});

describe('loading an Auto project', () => {
  const hosts: ProjectHost[] = [];
  afterEach(() => {
    for (const made of hosts.splice(0)) made.dispose();
  });

  /** A project laid out for the DT play (as it was made when the settings had DT), and its file. */
  async function projectMadeWithDt(): Promise<{ id: string; timeline: string }> {
    savePrefs({ ...DEFAULT_PREFS, auto: PROJECT });
    const first = new ProjectHost(
      { play: AUTO_PLAY },
      builtinSceneLooks(),
      () => DEFAULT_TIMELINE_RULES,
      () => 1000 / 60,
      (opened) =>
        startNewProject(
          opened,
          {
            scenes: builtinSceneLooks(),
            autoPlay: true,
            prefs: { ...DEFAULT_PREFS, auto: PROJECT },
          },
          { source: () => Promise.resolve(null) },
        ),
      () => ({ title: 'Song', subtitle: 'Auto', beatmapMd5: null }),
    );
    hosts.push(first);
    await first.ready();
    const { state } = first.attach(
      DT_FACTS,
      () => ({ mediaLengths: new Map(), resolvedRects: new Map() }),
      { ...LOAD_LOOK, autoMods: DT },
    );
    state.commit({ layoutPresetId: 'edited' }, 'Edit');
    await flushProjects();
    // The settings have no mods from now on.
    savePrefs({ ...DEFAULT_PREFS, auto: NO_MODS });
    return { id: first.id!, timeline: JSON.stringify(state.committed.timeline) };
  }

  /** The context of a playback of the project `id` and the options it is mounted with. */
  async function contextOf(id: string) {
    const project = new ProjectHost(
      { play: AUTO_PLAY, id },
      builtinSceneLooks(),
      () => DEFAULT_TIMELINE_RULES,
      () => 1000 / 60,
      (opened) => Promise.resolve(opened),
      () => ({ title: 'Song', subtitle: 'Auto', beatmapMd5: null }),
    );
    hosts.push(project);
    const options = {
      target: { setId: 's', filename: 'f.osu', skinId: DEFAULT_PREFS.skinId },
      replay: null,
      auto: NO_MODS,
      playback: DEFAULT_PREFS.playback,
      showHit300: false,
      output: { context: {} },
      master: {},
      layoutPresets: {},
      onVolumeChange: () => {},
      onStudioLayoutChange: () => {},
    };
    const changeAuto = vi.fn();
    const ctx = {
      options,
      project,
      controller: { speed: 1, current: undefined, playAutoFrames: () => {} },
      chrome: { screen: {}, view: {}, stage: {}, top: {}, exportButton: {}, controlsAnchor: {} },
      music: {},
      look: DEFAULT_PREFS.playback,
      volume: DEFAULT_PREFS.volume,
      disposed: false,
      rendererSettings: {},
      here: () => ({ studio: false }),
      wanted: () => withProjectAuto(withProjectLook(options as never, project.look), project),
      changeAuto,
      applyPrefs: () => {},
      syncLook: () => {},
      skins: { look: () => Promise.resolve() },
      exit: () => {},
      wake: () => {},
    } as unknown as PlayContext;
    return { ctx, project, options, changeAuto };
  }

  it('plays the project’s mods and cursor and lays the time line out for that play, whatever the settings have', async () => {
    const made = await projectMadeWithDt();
    const { ctx, project, options } = await contextOf(made.id);
    const attach = vi.spyOn(project, 'attach');
    const { look } = await loadPlayback(ctx, false);
    // The play was set up with the project's mods and cursor, the studio open or not.
    expect(setUp).toHaveBeenCalledTimes(1);
    expect(setUp.mock.calls[0]![0]).toMatchObject({
      autoMods: DT,
      auto: PROJECT.cursor,
    });
    // The time line was attached to the play of those mods: it is kept, not cut to fit another.
    expect(attach.mock.calls[0]![2].autoMods).toEqual(DT);
    expect(toasts.filter((text) => /cut to fit/.test(text))).toEqual([]);
    expect(JSON.stringify(project.state!.committed.timeline)).toBe(made.timeline);
    // The look it reports is the one the project wants: nothing is loaded again for it, where the
    // look the mount began with (the settings') would have.
    expect(sameLook(look, lookOfOptions(ctx.wanted()))).toBe(true);
    expect(sameLook(look, lookOfOptions(options as never))).toBe(false);
  });

  it('gives the project the cursor of the play, and that of the play Auto makes next', async () => {
    const made = await projectMadeWithDt();
    const { ctx, project } = await contextOf(made.id);
    const attach = vi.spyOn(project, 'attach');
    await loadPlayback(ctx, false);
    const facts = attach.mock.calls[0]![0];
    expect(facts.cursor).toEqual(cursorPathOf(cursorAlong(20) as never));
    panels[0]!.onFrames(cursorAlong(400));
    // The studio holds the same facts: they give the new path.
    expect(facts.cursor).toEqual(cursorPathOf(cursorAlong(400) as never));
  });

  it('builds the options panel to ask the context for each change, not to keep a handler', async () => {
    const made = await projectMadeWithDt();
    const { ctx, changeAuto } = await contextOf(made.id);
    await loadPlayback(ctx, false);
    expect(panels).toHaveLength(1);
    expect((panels[0]!.settings as AutoSettings).mods).toEqual(DT);
    // What the context does with a change is read when the change is made.
    const later = vi.fn();
    (ctx as { changeAuto: unknown }).changeAuto = later;
    panels[0]!.onChange(PROJECT);
    expect(later).toHaveBeenCalledWith(PROJECT);
    expect(changeAuto).not.toHaveBeenCalled();
  });
});
