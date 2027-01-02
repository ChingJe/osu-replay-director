/**
 * Auto's play belongs to the project: the mods and the cursor an Auto project plays with are
 * written into it once (when it is made, or when an earlier version's project is upgraded), the
 * studio's Auto options change it and not the settings, a layout preset's cursor part is the
 * project's, and an export plays what the project says.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks, NATURAL_PRESETS, parseBeatmap, processBeatmap } from '@ord/core';
import type { AppliedMod, LayoutPresetParts, ProjectMeta, ProjectPlay } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, timelineEnd } from '@ord/core/edit';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { AutoSettings, Prefs } from '../src/prefs/prefs.ts';
import { loadPrefs, savePrefs } from '../src/prefs/prefs-store.ts';
import { exportSourceOf } from '../src/export/export-source.ts';
import { startNewProject } from '../src/layout-presets/project-start.ts';
import { startLookOf } from '../src/layout-presets/start-seed.ts';
import type { StartLookSource } from '../src/layout-presets/start-seed.ts';
import {
  currentParts,
  prefsFromParts,
  projectFromParts,
} from '../src/layout-presets/layout-preset-look.ts';
import { AUTO_MODS_STEP_LABEL, AUTO_STEP_LABEL, AutoCommit } from '../src/play/auto-commit.ts';
import { autoChange } from '../src/play/auto-options.ts';
import { AutoModsVideo } from '../src/play/auto-mods-video.ts';
import { playFactsOf } from '../src/export/play-facts.ts';
import { autoRules } from '../src/playback/auto-play.ts';
import type { PlayData } from '../src/playback/load.ts';
import { playRange } from '../src/playback/playback-setup.ts';
import { osuFile } from '../../../test-support/osu-file.ts';
import { flushProjects, loadStoredProject } from '../src/project/project-files.ts';
import { openProject } from '../src/project/project.ts';
import { ProjectHost } from '../src/studio/versions/project-host.ts';
import {
  FACTS,
  LOAD_LOOK,
  editContext,
  loadProject,
  loadStart,
  newState,
} from './project-fixtures.ts';
import type { PlayFacts } from '@ord/core/edit';
import { playfieldSeed } from '../src/prefs/gameplay-look.ts';

vi.mock('../src/ui/toast.ts', () => ({ showToast: () => ({ dismiss: () => {} }) }));

const AUTO_PLAY: ProjectPlay = { kind: 'auto', md5: 'b'.repeat(32) };
const REPLAY_PLAY: ProjectPlay = { kind: 'replay', hash: 'c'.repeat(32) };
const metaOf = (play: ProjectPlay): ProjectMeta => ({
  name: 'Song',
  plays: [play],
  title: 'Song',
  subtitle: play.kind === 'auto' ? 'Auto' : 'Replay',
  beatmapMd5: null,
  durationMs: 1000,
  mediaCount: 0,
  createdAt: 5,
});

/** Settings that are not the defaults in every part of Auto's play. */
const SETTINGS: AutoSettings = {
  cursor: {
    style: 'natural',
    keys: 'single',
    seed: 77,
    tuning: { ...DEFAULT_PREFS.auto.cursor.tuning, ...NATURAL_PRESETS.snappy },
  },
  naturalPreset: 'snappy',
  mods: [{ acronym: 'HR' }, { acronym: 'DT', settings: { speed_change: 1.3 } }],
};
const withSettings = (auto: AutoSettings): Prefs => ({ ...DEFAULT_PREFS, auto });
const json = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** A main process that keeps projects in memory, and the library of one difficulty. */
function mainProcess() {
  const files = new Map<string, { project: unknown; meta: ProjectMeta; version: 1 | 2 }>();
  const saves: { id: string; project: unknown; keepTime: boolean | undefined }[] = [];
  const call = vi.fn((channel: string, request: Record<string, unknown>) => {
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
      const file = files.get(request.id as string);
      return Promise.resolve(
        file === undefined ? { status: 'missing' } : { status: 'ok', modifiedAt: 1, ...file },
      );
    }
    if (channel === 'projects.save') {
      saves.push({
        id: request.id as string,
        project: request.project,
        keepTime: request.keepTime as boolean | undefined,
      });
      const meta = request.meta as ProjectMeta;
      files.set(request.id as string, { project: request.project, meta, version: 2 });
      return Promise.resolve(null);
    }
    if (channel === 'library.listBeatmapSets') {
      return Promise.resolve([
        { id: 'set-1', difficulties: [{ filename: 'diff.osu', md5: 'd'.repeat(32) }] },
      ]);
    }
    return Promise.reject(new Error(`unexpected call: ${channel}`));
  });
  return { files, saves, call };
}

let main: ReturnType<typeof mainProcess>;
vi.mock('../src/ipc.ts', () => ({
  call: (channel: string, request: unknown) => main.call(channel, request as never),
  onEvent: () => () => {},
}));

/** The project of the sample file that an earlier version saved (version 1: nothing of Auto's play). */
function storedByEarlierVersion(): unknown {
  return JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL('../../core/test/fixtures/v0.2.2/project-no-leaderboard.json', import.meta.url),
      ),
      'utf-8',
    ),
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  main = mainProcess();
  // The main process is `main.call` (the page's calls are mocked below): the bridge only has to be there.
  (globalThis as unknown as { window: unknown }).window = {
    ord: {},
    addEventListener: () => {},
  };
  savePrefs(DEFAULT_PREFS);
});

afterEach(async () => {
  await flushProjects();
  vi.useRealTimers();
  savePrefs(DEFAULT_PREFS);
  delete (globalThis as unknown as { window?: unknown }).window;
});

describe('upgrading the project an earlier version saved', () => {
  const ID = 'aaaaaaaaaaaa';
  const keep = (play: ProjectPlay, version: 1 | 2, project: unknown) =>
    main.files.set(ID, { project, meta: metaOf(play), version });

  it('gives an Auto project the settings as they are read, and saves it at once', async () => {
    keep(AUTO_PLAY, 1, storedByEarlierVersion());
    savePrefs(withSettings(SETTINGS));
    const read = await loadStoredProject(ID);
    expect(read).toMatchObject({ status: 'ok', version: 2 });
    expect((read as { project: { auto: unknown } }).project.auto).toEqual(json(SETTINGS));
    await flushProjects();
    expect(main.saves).toHaveLength(1);
    expect((main.saves[0]!.project as { auto: unknown }).auto).toEqual(json(SETTINGS));
    // Not an edit: the project keeps the time it was last edited.
    expect(main.saves[0]!.keepTime).toBe(true);
  });

  it('is done once: later changes of the settings do not reach the project', async () => {
    keep(AUTO_PLAY, 1, storedByEarlierVersion());
    savePrefs(withSettings(SETTINGS));
    await loadStoredProject(ID);
    await flushProjects();
    savePrefs(withSettings({ ...SETTINGS, mods: [], naturalPreset: 'loose' }));
    const again = (await loadStoredProject(ID)) as { project: { auto: AutoSettings } };
    expect(again.project.auto).toEqual(json(SETTINGS));
    expect(main.saves).toHaveLength(1);
  });

  it('gives a replay project none', async () => {
    keep(REPLAY_PLAY, 1, storedByEarlierVersion());
    savePrefs(withSettings(SETTINGS));
    const read = (await loadStoredProject(ID)) as { project: { auto: unknown } };
    expect(read.project.auto).toBeNull();
  });

  it('opens with what the settings said, so what it shows is what it showed', async () => {
    keep(AUTO_PLAY, 1, storedByEarlierVersion());
    savePrefs(withSettings(SETTINGS));
    const read = (await loadStoredProject(ID)) as { project: unknown };
    const { auto } = openProject(builtinSceneLooks(), read.project);
    expect(auto).toEqual(SETTINGS);
  });
});

describe('a project host', () => {
  /** A host that starts a new project as the studio does (with the settings now). */
  const host = (play: ProjectPlay, id?: string, start?: StartLookSource) =>
    new ProjectHost(
      { play, id },
      builtinSceneLooks(),
      () => DEFAULT_TIMELINE_RULES,
      () => 1000 / 60,
      (opened) =>
        startNewProject(
          opened,
          { scenes: builtinSceneLooks(), autoPlay: play.kind === 'auto', prefs: loadPrefs() },
          { source: () => Promise.resolve(null) },
        ),
      () => ({ title: 'Song', subtitle: 'Auto', beatmapMd5: null }),
      start,
    );
  const context = () => ({ mediaLengths: new Map(), resolvedRects: new Map() });
  const opened = async (
    play: ProjectPlay,
    id?: string,
    facts: PlayFacts = FACTS,
    look = LOAD_LOOK,
  ) => {
    const made = host(play, id);
    await made.ready();
    return { made, ...made.attach(facts, context, look) };
  };
  const hosts: ProjectHost[] = [];
  afterEach(() => {
    for (const made of hosts.splice(0)) made.dispose();
  });

  it('seeds a new Auto project with a copy of the settings, once', async () => {
    savePrefs(withSettings(SETTINGS));
    const { made, state } = await opened(AUTO_PLAY);
    hosts.push(made);
    expect(state.committed.auto).toEqual(SETTINGS);
    expect(state.committed.auto).not.toBe(SETTINGS);
    expect(state.committed.auto!.cursor).not.toBe(SETTINGS.cursor);
    // The settings change; the project does not.
    savePrefs(withSettings(DEFAULT_PREFS.auto));
    expect(state.committed.auto).toEqual(SETTINGS);
  });

  it('gives a clip put on a video with no gameplay clip what a new project starts with', async () => {
    // The layout preset new projects start from has a skin part: its seed, not the settings'.
    const given = playfieldSeed({ ...DEFAULT_PREFS, skinId: 'builtin:flat' });
    const first = host(AUTO_PLAY, undefined, {
      seed: () => given,
      look: () => ({ ...startLookOf(loadPrefs(), null, null, null), seed: given }),
    });
    hosts.push(first);
    await first.ready();
    const { state } = first.attach(FACTS, context, LOAD_LOOK);
    expect(state.editContext().fallbackSkin).toBe(given);
  });

  it('gives that clip the settings’ look when no layout preset gives one', async () => {
    savePrefs({ ...DEFAULT_PREFS, skinId: 'builtin:neon' });
    const first = host(AUTO_PLAY);
    hosts.push(first);
    await first.ready();
    const { state } = first.attach(FACTS, context, LOAD_LOOK);
    expect(state.editContext().fallbackSkin.look.skinId).toBe('builtin:neon');
  });

  it('gives a new replay project none', async () => {
    savePrefs(withSettings(SETTINGS));
    const { made, state } = await opened(REPLAY_PLAY);
    hosts.push(made);
    expect(state.committed.auto).toBeNull();
  });

  it('keeps the In and Out marks on their beatmap time through the mods, an undo and a redo', async () => {
    savePrefs(withSettings({ ...SETTINGS, mods: [] }));
    const fast: PlayFacts = { ...FACTS, play: { ...FACTS.play, clockRate: 1.5 } };
    const fastLook = { ...LOAD_LOOK, autoMods: [{ acronym: 'DT' }] };
    const first = await opened(AUTO_PLAY);
    hosts.push(first.made);
    const { made, state } = first;
    const play = state.committed.timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'playfield')!;
    // Beatmap ms into the play, as the marks lie over it at each rate.
    const into = (video: number, start: number, rate: number): number => (video - start) * rate;
    state.setInOut({ in: play.start + 2000, out: play.start + 6000 });
    const reload = (facts: PlayFacts, look: typeof LOAD_LOOK) =>
      made.attach(facts, context, look, loadStart(made));
    state.commit({ auto: { ...state.committed.auto!, mods: [{ acronym: 'DT' }] } }, 'Auto mods');
    const applied = reload(fast, fastLook);
    // The playhead goes with the beatmap: inside the play, before it and after it.
    const wasStart = play.start;
    const wasEnd = play.start + (FACTS.play.end - FACTS.play.start);
    expect(applied.videoMap(wasStart + 3000) - (wasStart + 3000 / 1.5)).toBeCloseTo(0, 0);
    expect(applied.videoMap(1000)).toBe(1000);
    expect(
      applied.videoMap(wasEnd + 500) - (wasStart + (wasEnd - wasStart) / 1.5 + 500),
    ).toBeCloseTo(0, 0);
    const startNow = () =>
      state.committed.timeline.video
        .flatMap((track) => track.clips)
        .find((clip) => clip.kind === 'playfield')!.start;
    const marks = () => state.committed.inOut;
    expect(into(marks().in!, startNow(), 1.5)).toBeCloseTo(2000, 0);
    expect(into(marks().out!, startNow(), 1.5)).toBeCloseTo(6000, 0);
    // The user moves a mark before the undo (300 ms of this video, 450 ms of the beatmap).
    state.setInOut({ in: marks().in! + 300, out: marks().out! });
    state.undo();
    const undone = reload(FACTS, LOAD_LOOK);
    expect(undone.videoMap(startNow() + 2000) - (startNow() + 3000)).toBeCloseTo(0, 0);
    expect(into(marks().in!, startNow(), 1)).toBeCloseTo(2450, 0);
    expect(into(marks().out!, startNow(), 1)).toBeCloseTo(6000, 0);
    state.redo();
    reload(fast, fastLook);
    expect(into(marks().in!, startNow(), 1.5)).toBeCloseTo(2450, 0);
    expect(into(marks().out!, startNow(), 1.5)).toBeCloseTo(6000, 0);
    // Not a step of the history: the three steps are the commit only.
    state.undo();
    expect(state.undoLabel).toBeNull();
  });

  it('does not move the playhead when the rate stays', async () => {
    const { made, state } = await opened(AUTO_PLAY);
    hosts.push(made);
    state.commit({ layoutPresetId: 'edited' }, 'Edit');
    const again = made.attach(FACTS, context, LOAD_LOOK, loadStart(made));
    for (const t of [0, 1234.567, 99_999]) expect(again.videoMap(t)).toBe(t);
  });

  it('ends up as long as the picker promised, with clips over and across the play, Skip intro and failure settings', async () => {
    const skip = { ...DEFAULT_PREFS.playback, skipIntro: true };
    savePrefs({ ...withSettings({ ...SETTINGS, mods: [] }), playback: skip });
    const parsed = parseBeatmap(
      osuFile({
        difficulty: { HPDrainRate: 5, CircleSize: 4, OverallDifficulty: 8, ApproachRate: 9 },
        timingPoints: ['0,500,4,1,0,70,1,0'],
        hitObjects: [
          '100,100,9000,1,0,0:0:0:0:',
          '200,100,15000,1,0,0:0:0:0:',
          '300,100,24000,1,0,0:0:0:0:',
        ],
      }),
      'stable',
    );
    const songLength = 60_000;
    const dataFor = (mods: AppliedMod[]) =>
      ({
        parsed,
        beatmap: processBeatmap(parsed, { mods }),
        backgroundUrl: null,
        manifest: {},
      }) as never as PlayData;
    const factsFor = (mods: AppliedMod[]) => {
      const data = dataFor(mods);
      const rules = autoRules(mods);
      const { startTime } = playRange(data, rules);
      return playFactsOf({ data, rules, startTime, songLength }, true, null);
    };
    const failing = {
      ...DEFAULT_TIMELINE_RULES,
      failure: { ...DEFAULT_TIMELINE_RULES.failure, effectMs: 2500 },
    };
    const made = new ProjectHost(
      { play: AUTO_PLAY },
      builtinSceneLooks(),
      () => failing,
      () => 1000 / 60,
      (open) =>
        startNewProject(
          open,
          { scenes: builtinSceneLooks(), autoPlay: true, prefs: loadPrefs() },
          { source: () => Promise.resolve(null) },
        ),
      () => ({ title: 'Song', subtitle: 'Auto', beatmapMd5: null }),
    );
    hosts.push(made);
    await made.ready();
    const none = factsFor([]);
    const look = { ...LOAD_LOOK, skipIntro: true };
    const { state } = made.attach(none, context, look);
    // A clip that covers the play and one across its end, besides what a new project has.
    const timeline = structuredClone(state.committed.timeline);
    const track = timeline.video.find((t) => t.clips.some((c) => c.kind === 'element'))!;
    const model = track.clips.find((c) => c.kind === 'element')!;
    const play = timeline.video.flatMap((t) => t.clips).find((c) => c.kind === 'playfield')!;
    const playEnd = play.start + (none.play.end - none.play.start);
    const extra = (id: string, start: number, duration: number) => {
      const clip = structuredClone(model);
      Object.assign(clip, { id, start, duration, replay: null });
      timeline.video.push({ ...structuredClone(track), id: `t-${id}`, clips: [clip] });
    };
    extra('cover', play.start, playEnd - play.start);
    extra('across', playEnd - 3000, 9000);
    state.commit({ timeline }, 'Clips');
    const mods: AppliedMod[] = [
      { acronym: 'HR' },
      { acronym: 'DT', settings: { speed_change: 1.3 } },
    ];
    const promised = new AutoModsVideo({
      data: dataFor([]),
      songLength,
      skipIntro: () => true,
      timeline: () => state.committed.timeline,
    }).lengthWith(mods);
    const wasEnd = timelineEnd(state.committed.timeline);
    state.commit({ auto: { ...state.committed.auto!, mods } }, 'Auto mods');
    made.attach(factsFor(mods), context, { ...look, autoMods: mods }, loadStart(made));
    expect(promised).not.toBeNull();
    expect(promised).not.toBe(wasEnd);
    expect(timelineEnd(state.committed.timeline)).toBe(promised);
  });

  it('keeps what the project has when it is opened again, whatever the settings are', async () => {
    savePrefs(withSettings(SETTINGS));
    const first = await opened(AUTO_PLAY);
    hosts.push(first.made);
    first.state.commit({ layoutPresetId: 'edited' }, 'Edit');
    await flushProjects();
    const id = first.made.id!;
    savePrefs(withSettings({ ...DEFAULT_PREFS.auto, mods: [{ acronym: 'HD' }] }));
    const second = await opened(AUTO_PLAY, id);
    hosts.push(second.made);
    expect(second.state.committed.auto).toEqual(SETTINGS);
  });

  it('lays a project out for the play of its own mods, not of the settings', async () => {
    // A play with DT is shorter and starts earlier than the same play without mods.
    const dt: PlayFacts = {
      ...FACTS,
      play: { start: -667, end: 6000, failTime: null, clockRate: 1.5 },
    };
    const dtLook = { ...LOAD_LOOK, autoMods: [{ acronym: 'DT' }] };
    savePrefs(withSettings({ ...SETTINGS, mods: [{ acronym: 'DT' }] }));
    const first = await opened(AUTO_PLAY, undefined, dt, dtLook);
    hosts.push(first.made);
    expect(first.made.auto!.mods).toEqual([{ acronym: 'DT' }]);
    first.state.commit({ layoutPresetId: 'edited' }, 'Edit');
    await flushProjects();
    const stored = JSON.stringify(first.state.committed.timeline);
    // The settings have no mods now. What the loader asks the host for is the project's.
    savePrefs(withSettings({ ...SETTINGS, mods: [] }));
    const again = await opened(AUTO_PLAY, first.made.id!, dt, dtLook);
    hosts.push(again.made);
    expect(again.made.auto!.mods).toEqual([{ acronym: 'DT' }]);
    expect(again.origin).toBe('kept');
    expect(JSON.stringify(again.state.committed.timeline)).toBe(stored);
    // Laid out for the settings' play instead, the same project would not fit.
    const wrong = await opened(AUTO_PLAY, first.made.id!, FACTS, LOAD_LOOK);
    hosts.push(wrong.made);
    expect(wrong.origin).not.toBe('kept');
  });

  it('gives an Auto project saved without a play the settings, and a replay project none', async () => {
    const stored = { ...json(loadProject('k', builtinSceneLooks())), skipIntro: true };
    delete (stored as { auto?: unknown }).auto;
    main.files.set('aaaaaaaaaaaa', { project: stored, meta: metaOf(AUTO_PLAY), version: 2 });
    main.files.set('bbbbbbbbbbbb', { project: stored, meta: metaOf(REPLAY_PLAY), version: 2 });
    savePrefs(withSettings(SETTINGS));
    const auto = await opened(AUTO_PLAY, 'aaaaaaaaaaaa');
    hosts.push(auto.made);
    expect(auto.state.committed.auto).toEqual(SETTINGS);
    const replay = await opened(REPLAY_PLAY, 'bbbbbbbbbbbb');
    hosts.push(replay.made);
    expect(replay.state.committed.auto).toBeNull();
  });
});

describe('reading a stored play', () => {
  const read = (auto: unknown) =>
    openProject(builtinSceneLooks(), { ...json(loadProject('k', builtinSceneLooks())), auto }).auto;

  it('is normalised as the settings are: what is not valid takes the default', () => {
    expect(
      read({ mods: 'HR', cursor: { style: 'bogus', seed: -4 }, naturalPreset: 'nope' }),
    ).toEqual({ ...DEFAULT_PREFS.auto, cursor: { ...DEFAULT_PREFS.auto.cursor, seed: 1 } });
  });

  it('is none when the project has none, or something that is not a play', () => {
    expect(read(null)).toBeNull();
    expect(read(undefined)).toBeNull();
    expect(read([1, 2])).toBeNull();
    expect(read('natural')).toBeNull();
  });
});

describe('the Auto options in the studio', () => {
  const projectWith = (auto: AutoSettings) => ({ ...loadProject('k', builtinSceneLooks()), auto });
  const lazer = (auto: AutoSettings): AutoSettings => ({
    ...auto,
    cursor: { ...auto.cursor, style: 'lazer' },
  });

  it('change the project and not the settings, as a step that can be undone', () => {
    const before = loadPrefs();
    const state = newState(projectWith(SETTINGS));
    new AutoCommit(() => state).set(lazer(SETTINGS));
    expect(state.committed.auto).toEqual(lazer(SETTINGS));
    expect(state.undoLabel).toBe(AUTO_STEP_LABEL);
    expect(loadPrefs()).toBe(before);
    expect(loadPrefs().auto).toEqual(DEFAULT_PREFS.auto);
    state.undo();
    expect(state.committed.auto).toEqual(SETTINGS);
    state.redo();
    expect(state.committed.auto).toEqual(lazer(SETTINGS));
  });

  it('are one step while they follow each other, as a slider sends them', () => {
    let at = 0;
    const state = newState(projectWith(SETTINGS));
    const commit = new AutoCommit(
      () => state,
      () => at,
    );
    const seeds = [10, 11, 12, 13];
    for (const seed of seeds) {
      commit.set({ ...SETTINGS, cursor: { ...SETTINGS.cursor, seed } });
      at += 200;
    }
    expect(state.committed.auto!.cursor.seed).toBe(13);
    state.undo();
    expect(state.committed.auto).toEqual(SETTINGS);
    expect(state.undoLabel).toBeNull();
  });

  it('are another step after a pause, after another edit, and after an undo', () => {
    let at = 0;
    const state = newState(projectWith(SETTINGS));
    const commit = new AutoCommit(
      () => state,
      () => at,
    );
    const seed = (value: number): AutoSettings => ({
      ...SETTINGS,
      cursor: { ...SETTINGS.cursor, seed: value },
    });
    commit.set(seed(1));
    at += 5000;
    commit.set(seed(2));
    state.undo();
    expect(state.committed.auto!.cursor.seed).toBe(1);
    state.commit({ layoutPresetId: 'other' }, 'Edit');
    at += 100;
    commit.set(seed(3));
    expect(state.undoLabel).toBe(AUTO_STEP_LABEL);
    state.undo();
    expect(state.committed.layoutPresetId).toBe('other');
    // After an undo the step that was undone is not merged into.
    state.undo();
    at += 100;
    commit.set(seed(4));
    state.undo();
    expect(state.committed.auto!.cursor.seed).toBe(1);
  });

  it('leave another project alone: two projects keep their own, and the settings are unchanged', () => {
    const a = newState(projectWith(SETTINGS));
    const b = newState(projectWith(SETTINGS));
    const settings = loadPrefs().auto;
    new AutoCommit(() => a).set({ ...SETTINGS, mods: [{ acronym: 'FL' }] });
    expect(a.committed.auto!.mods).toEqual([{ acronym: 'FL' }]);
    expect(b.committed.auto).toEqual(SETTINGS);
    expect(loadPrefs().auto).toBe(settings);
  });

  it('do nothing before the studio has a project', () => {
    expect(() => new AutoCommit(() => null).set(SETTINGS)).not.toThrow();
    expect(() => new AutoCommit(() => null).setMods(SETTINGS)).not.toThrow();
  });
});

describe('the mods Apply writes in the studio', () => {
  const projectWith = (auto: AutoSettings) => ({ ...loadProject('k', builtinSceneLooks()), auto });
  const seed = (value: number): AutoSettings => ({
    ...SETTINGS,
    cursor: { ...SETTINGS.cursor, seed: value },
  });
  const modded = (auto: AutoSettings): AutoSettings => ({
    ...auto,
    mods: [{ acronym: 'HD' }, { acronym: 'DT', settings: { speed_change: 1.3 } }],
  });

  it('are a step of their own, called Auto mods, and the settings stay as they are', () => {
    const before = loadPrefs();
    const state = newState(projectWith(SETTINGS));
    new AutoCommit(() => state).setMods(modded(SETTINGS));
    expect(state.committed.auto).toEqual(modded(SETTINGS));
    expect(state.undoLabel).toBe(AUTO_MODS_STEP_LABEL);
    expect(AUTO_MODS_STEP_LABEL).toBe('Auto mods');
    expect(loadPrefs()).toBe(before);
    state.undo();
    expect(state.committed.auto).toEqual(SETTINGS);
    state.redo();
    expect(state.committed.auto).toEqual(modded(SETTINGS));
  });

  it('do not join the cursor step a moment before them: one undo brings back the mods only', () => {
    let at = 0;
    const state = newState(projectWith(SETTINGS));
    const commit = new AutoCommit(
      () => state,
      () => at,
    );
    commit.set(seed(5));
    at += 100;
    commit.setMods(modded(seed(5)));
    expect(state.undoLabel).toBe(AUTO_MODS_STEP_LABEL);
    state.undo();
    expect(state.committed.auto).toEqual(seed(5));
    expect(state.undoLabel).toBe(AUTO_STEP_LABEL);
    state.undo();
    expect(state.committed.auto).toEqual(SETTINGS);
  });

  it('are not joined by a cursor change a moment after them', () => {
    let at = 0;
    const state = newState(projectWith(SETTINGS));
    const commit = new AutoCommit(
      () => state,
      () => at,
    );
    commit.setMods(modded(SETTINGS));
    at += 100;
    commit.set(modded(seed(9)));
    expect(state.undoLabel).toBe(AUTO_STEP_LABEL);
    state.undo();
    expect(state.committed.auto).toEqual(modded(SETTINGS));
    expect(state.undoLabel).toBe(AUTO_MODS_STEP_LABEL);
  });

  it('leave another project alone', () => {
    const a = newState(projectWith(SETTINGS));
    const b = newState(projectWith(SETTINGS));
    new AutoCommit(() => a).setMods(modded(SETTINGS));
    expect(b.committed.auto).toEqual(SETTINGS);
  });
});

describe('what a play needs when its Auto settings are replaced', () => {
  it('is nothing for the same settings, the cursor for another cursor, and a reload for other mods', () => {
    const other = { ...SETTINGS, cursor: { ...SETTINGS.cursor, seed: 3 } };
    expect(autoChange(SETTINGS, { ...SETTINGS })).toBe('none');
    expect(autoChange(SETTINGS, other)).toBe('regenerate');
    expect(autoChange(SETTINGS, { ...SETTINGS, mods: [] })).toBe('reload');
    // The cursor does not decide it when the mods differ.
    expect(autoChange(SETTINGS, { ...other, mods: [{ acronym: 'FL' }] })).toBe('reload');
  });
});

describe('starting a project', () => {
  const scenes = builtinSceneLooks();
  const start = (stored: unknown, autoPlay: boolean) =>
    startNewProject(
      openProject(scenes, stored),
      { scenes, autoPlay, prefs: withSettings(SETTINGS) },
      { source: () => Promise.resolve(null) },
    );
  const keptAuto: AutoSettings = { ...SETTINGS, mods: [{ acronym: 'HD' }], naturalPreset: 'loose' };
  const stored = (auto: unknown) => ({ ...json(loadProject('k', scenes)), auto });

  it('seeds a new Auto project with a copy of the settings and a new replay project with none', async () => {
    const auto = (await start(null, true)).auto;
    expect(auto).toEqual(SETTINGS);
    expect(auto).not.toBe(SETTINGS);
    expect((await start(null, false)).auto).toBeNull();
  });

  it('leaves the Auto play of a stored project as it is, and takes none from a replay project', async () => {
    expect((await start(stored(keptAuto), true)).auto).toEqual(keptAuto);
    expect((await start(stored(keptAuto), false)).auto).toBeNull();
  });

  it('gives a stored Auto project that has none the settings, once', async () => {
    expect((await start(stored(null), true)).auto).toEqual(SETTINGS);
    expect((await start(stored(null), false)).auto).toBeNull();
  });
});

describe('a change of the options', () => {
  const dancer = (auto: AutoSettings): AutoSettings => ({
    ...auto,
    cursor: { ...auto.cursor, style: 'dancer' },
  });

  it('is the project’s, in the player as in the studio: one step, and undone by one undo', () => {
    const studio = newState({ ...loadProject('k', builtinSceneLooks()), auto: SETTINGS });
    const commit = new AutoCommit(() => studio);
    commit.set(dancer(SETTINGS));
    expect(studio.committed.auto!.cursor.style).toBe('dancer');
    studio.undo();
    expect(studio.committed.auto!.cursor.style).toBe(SETTINGS.cursor.style);
  });

  it('goes nowhere before the playback has loaded: there is no project to change', () => {
    expect(() => new AutoCommit(() => null).set(dancer(SETTINGS))).not.toThrow();
  });
});

describe('a layout preset’s cursor part', () => {
  const SCENES = builtinSceneLooks();
  const CURSOR = { ...DEFAULT_PREFS.auto.cursor, style: 'dancer' } as const;
  const parts: LayoutPresetParts = { cursor: { auto: CURSOR } };
  const autoProject = () => ({ ...loadProject('k', SCENES), auto: SETTINGS });

  it('is applied to an Auto project’s own cursor, keeping its mods and its preset', () => {
    const change = projectFromParts(parts, autoProject(), DEFAULT_PREFS, editContext());
    expect(change.auto).toEqual({ ...SETTINGS, cursor: CURSOR });
    expect(change.auto!.cursor).not.toBe(CURSOR);
  });

  it('is ignored by a replay project, which has no Auto play', () => {
    const replay = { ...loadProject('k', SCENES), auto: null };
    expect(projectFromParts(parts, replay, DEFAULT_PREFS, editContext())).not.toHaveProperty(
      'auto',
    );
  });

  it('changes nothing when the project has that cursor already', () => {
    const same = { ...autoProject(), auto: { ...SETTINGS, cursor: json(CURSOR) } };
    expect(projectFromParts(parts, same, DEFAULT_PREFS, editContext())).not.toHaveProperty('auto');
  });

  it('no longer reaches the settings', () => {
    const prefs = withSettings(SETTINGS);
    expect(prefsFromParts(parts, prefs)).toBe(prefs);
  });

  it('is saved from the project’s cursor when it plays Auto, else from the settings', () => {
    const prefs = { ...DEFAULT_PREFS, auto: { ...DEFAULT_PREFS.auto, cursor: CURSOR } };
    const saved = (project: { auto: AutoSettings | null }) =>
      currentParts({
        project: { ...loadProject('k', SCENES), ...project },
        prefs,
        frameMs: 1000 / 60,
        skinName: null,
        rules: { base: prefs.export.timeline, failed: false },
      }).cursor;
    expect(saved({ auto: SETTINGS })).toEqual({ auto: SETTINGS.cursor });
    expect(saved({ auto: null })).toEqual({ auto: CURSOR });
  });
});

describe('an export of an Auto play', () => {
  const target = { setId: 'set-1', filename: 'diff.osu', skinId: 'builtin:clean' };
  const PLAYED = Date.UTC(2026, 5, 1, 12);

  it('plays what the project says, and reads no settings', async () => {
    savePrefs(withSettings({ ...SETTINGS, mods: [{ acronym: 'EZ' }] }));
    const source = await exportSourceOf({ target, replay: null }, PLAYED, {
      ...SETTINGS,
      mods: [{ acronym: 'DT' }],
    });
    expect(source).toMatchObject({
      kind: 'auto',
      mods: [{ acronym: 'DT' }],
      cursor: SETTINGS.cursor,
      playedAt: PLAYED,
    });
  });

  it('is what it was before: an upgraded project gives the source the settings gave', async () => {
    const prefs = withSettings(SETTINGS);
    savePrefs(prefs);
    // The source as it was made from the settings, before the project kept the play.
    const before = {
      kind: 'auto',
      beatmap: { setId: 'set-1', md5: 'd'.repeat(32) },
      mods: [...prefs.auto.mods],
      cursor: prefs.auto.cursor,
      playedAt: PLAYED,
      utcOffset: expect.any(Number),
    };
    main.files.set('aaaaaaaaaaaa', {
      project: storedByEarlierVersion(),
      meta: metaOf(AUTO_PLAY),
      version: 1,
    });
    const upgraded = (await loadStoredProject('aaaaaaaaaaaa')) as { project: unknown };
    const { auto } = openProject(builtinSceneLooks(), upgraded.project);
    expect(await exportSourceOf({ target, replay: null }, PLAYED, auto)).toEqual(before);
  });

  it('refuses a project that has no Auto play', async () => {
    await expect(exportSourceOf({ target, replay: null }, PLAYED, null)).rejects.toThrow(
      /no Auto settings/,
    );
  });
});
