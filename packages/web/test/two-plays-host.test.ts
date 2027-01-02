/** A project with two plays opened, saved, switched to and left, with real files. */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { builtinLayoutPresetById, builtinSceneLooks } from '@ord/core';
import type { ProjectMeta, ProjectPlay } from '@ord/core';
import {
  DEFAULT_TIMELINE_RULES,
  buildTwoPlaysTimeline,
  clipPlaces,
  firstLooksOf,
} from '@ord/core/edit';
import type { EditTimeline, ElementClip, SceneClip } from '@ord/core/edit';
import { collectGarbage } from '../../../test-support/garbage.ts';
import { projectFolder } from '../../../test-support/project-folder.ts';
import { nextTurn } from '../../../test-support/timing.ts';
import { ofSecond, second } from '../../core/test/two-plays-fixtures.ts';
import type { LoadLook } from '../src/project/load-look.ts';
import {
  createNewProject,
  createProjectNow,
  flushProjects,
  openedFirst,
} from '../src/project/project-files.ts';
import type { StudioProject } from '../src/project/project.ts';
import type { VerticalStart } from '../src/studio/versions/file-host.ts';
import { ProjectHost } from '../src/studio/versions/project-host.ts';
import { twoPlaysStart } from '../src/studio/versions/two-plays-start.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { NamedReplay } from '../src/ui/replay-names.ts';
import { ID_A, ID_B, META } from './project-files-fake.ts';
import { FACTS, LOAD_LOOK } from './project-fixtures.ts';

vi.mock('../src/ui/toast.ts', () => ({ showToast: () => ({ dismiss: () => {} }) }));

const ID_C = 'cccccccccccc';
const [ENTRY] = second(-1000, 9000);
const REPLAY = ENTRY!.replay;
const PLAY: ProjectPlay = { kind: 'replay', hash: 'a'.repeat(32) };
const ONE: ProjectMeta = { ...META, plays: [PLAY], name: 'One' };
const TWO: ProjectMeta = {
  ...META,
  plays: [PLAY, REPLAY],
  players: ['First Player', 'Second Player'],
  name: 'Both',
};
const replayBy = (playerName: string, acronym = 'HD'): NamedReplay => ({
  playerName,
  mods: [{ acronym }],
  client: 'stable',
  counts: { n300: 1, n100: 0, n50: 0, geki: 0, katu: 0, miss: 0 },
  timestamp: 0,
});
const OTHERS = [
  { play: 2, facts: FACTS, replay: REPLAY, info: replayBy('Second Player', 'HR') },
] as const;
const LOADED = { skinId: 'stable:Other', ignoreBeatmapSkin: false, ignoreBeatmapColours: false };
const BOTH_LOOK: LoadLook = { ...LOAD_LOOK, others: [{ ...LOADED, hash: REPLAY.hash }] };
const context = () => ({ mediaLengths: new Map(), resolvedRects: new Map() });

const factsUntil = (end: number) => ({ ...FACTS, play: { ...FACTS.play, end } });
const endOfSecond = () => host.state!.timeline.others![0]!.playExtent.end;

let firstPlayer: string;
let folder: string;
let fileOf: (id: string) => string;
let listed: string[];
let host: ProjectHost;
let alone: StudioProject;
let both: StudioProject;

function newHost(id?: string): ProjectHost {
  return new ProjectHost(
    { play: PLAY, id },
    builtinSceneLooks(),
    () => DEFAULT_TIMELINE_RULES,
    () => 1000 / 60,
    (opened) => Promise.resolve(opened),
    () => ({
      title: 'Song',
      subtitle: 'Replay by First Player',
      replay: replayBy(firstPlayer),
      beatmapMd5: null,
    }),
  );
}

/** Loads the plays the project asks for, as the playback does; the second lasts until `end`. */
function attach(end = FACTS.play.end): void {
  const others: (typeof OTHERS)[number][] =
    host.others.length === 0 ? [] : [{ ...OTHERS[0], facts: factsUntil(end) }];
  host.attach(FACTS, context, others.length === 0 ? LOAD_LOOK : BOTH_LOOK, undefined, others);
}

/** `timeline` with the last playfield clip read from the second play. */
function withSecond(timeline: Readonly<EditTimeline>): EditTimeline {
  const both = structuredClone(timeline) as EditTimeline;
  both.others = second(-1000, 9000);
  for (const track of both.video) {
    track.clips = track.clips.map((clip) =>
      clip.kind === 'playfield'
        ? { ...ofSecond(clip), look: { ...clip.look, skinId: 'stable:Other' } }
        : clip,
    );
  }
  return both;
}

beforeEach(async () => {
  firstPlayer = 'First Player';
  folder = await mkdtemp(path.join(os.tmpdir(), 'ord-two-plays-'));
  const projects = projectFolder(path.join(folder, 'projects'), async () => null);
  fileOf = projects.fileOf;
  listed = [`stable:${'a'.repeat(32)}`, `lazer:${REPLAY.hash}`];
  const invoke = (channel: string, request: unknown) =>
    channel === 'library.listReplays'
      ? Promise.resolve({ ok: true, value: listed.map((id) => ({ id })) })
      : projects.ord.invoke(channel as never, request as never);
  vi.stubGlobal('window', { ord: { ...projects.ord, invoke }, addEventListener: () => {} });
  host = newHost();
  await host.ready();
  attach();
  const project = host.state!.committed;
  alone = { ...project, layoutPresetId: 'a' };
  both = { ...project, layoutPresetId: 'b', timeline: withSecond(project.timeline) };
  host.dispose();
  await createProjectNow(ID_A, ONE, alone);
  await createProjectNow(ID_B, TWO, both);
});
afterEach(async () => {
  host.dispose();
  await flushProjects();
  vi.unstubAllGlobals();
  await rm(folder, { recursive: true, force: true });
});

const stored = async (id: string) => {
  const text = await readFile(fileOf(id), 'utf8');
  return JSON.parse(text) as { version: number; meta: ProjectMeta; project: { timeline: object } };
};

it('asks for the other play with the look of its own clips, and says so before it is loaded', async () => {
  host = newHost(ID_B);
  await host.ready();
  const wanted = [
    { play: 2, replay: REPLAY, look: expect.objectContaining({ skinId: 'stable:Other' }) },
  ];
  expect(host.others).toEqual(wanted);
  attach();
  expect(host.others).toEqual(wanted);
  expect(host.state!.timeline.others).toEqual([ENTRY]);
});

it('goes by the second play as it was loaded last, in this version and in one switched to', async () => {
  host = newHost(ID_B);
  await host.ready();
  attach();
  expect(endOfSecond()).toBe(9000);
  attach(8000);
  expect(endOfSecond()).toBe(8000);
  await createProjectNow(ID_C, { ...TWO, name: 'Both again' }, both);
  expect(await host.file.switchTo(ID_C)).toBe(true);
  expect(host.id).toBe(ID_C);
  expect(endOfSecond()).toBe(8000);
});

it('keeps nothing of a loaded play but its facts, while it is open and once it is left', async () => {
  host = newHost(ID_B);
  await host.ready();
  // In a function of its own, which holds none of the play once it returns.
  const load = (): WeakRef<object> => {
    const parts = { frames: new Array<number>(1000).fill(0) };
    host.attach(FACTS, context, BOTH_LOOK, undefined, [{ ...OTHERS[0], ...{ parts } }]);
    return new WeakRef(parts);
  };
  const loaded = [load(), load()];
  // A WeakRef keeps its target until the current job ends.
  await nextTurn();
  collectGarbage();
  expect(loaded.map((ref) => ref.deref())).toEqual([undefined, undefined]);
  expect(host.state!.timeline.others).toHaveLength(1);
  loaded.push(load());
  host.dispose();
  await nextTurn();
  collectGarbage();
  expect(loaded.at(-1)!.deref()).toBeUndefined();
});

it('makes a vertical version of both beside that of the first play alone, and opens it the next time', async () => {
  const vertical = (project: StudioProject): StudioProject => ({
    ...project,
    timeline: { ...project.timeline, shape: 'vertical' },
  });
  const start: VerticalStart = {
    name: 'Same',
    prepare: async () => {},
    make: (project) => ({ project: vertical(project), notes: [] }),
  };
  await createProjectNow(ID_C, { ...ONE, name: 'One upright' }, vertical(alone));
  host = newHost(ID_B);
  await host.ready();
  attach();
  expect(await host.file.createVertical(start)).toMatchObject({ created: true });
  const made = host.id!;
  expect([ID_B, ID_C]).not.toContain(made);
  expect(await stored(made)).toMatchObject({ meta: { plays: [PLAY, REPLAY] } });
  expect(await host.file.switchTo(ID_B)).toBe(true);
  expect(await host.file.createVertical(start)).toMatchObject({ created: false });
  expect(host.id).toBe(made);
});

it('writes both plays and their players', async () => {
  host = newHost(ID_B);
  await host.ready();
  attach();
  expect(host.state!.commit({ layoutPresetId: 'edited' }, 'Edit').ok).toBe(true);
  await flushProjects();
  expect(await stored(ID_B)).toMatchObject({
    version: 3,
    meta: { plays: [PLAY, REPLAY], players: ['First Player', 'Second Player'], name: 'Both' },
    project: { layoutPresetId: 'edited' },
  });
});

it('opens a version with other plays by loading them, with its own file, once this one is written', async () => {
  host = newHost(ID_A);
  await host.ready();
  attach();
  expect(host.others).toEqual([]);
  const startedOver = vi.fn();
  host.onStartedOver(startedOver);
  host.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
  expect(await host.file.switchTo(ID_B)).toBe(true);
  expect(startedOver).toHaveBeenCalledOnce();
  expect(await stored(ID_A)).toMatchObject({ project: { layoutPresetId: 'edited' } });
  await host.ready();
  expect(host.id).toBe(ID_B);
  expect(host.others).toHaveLength(1);
  attach();
  expect(host.name).toBe('Both');
  expect(host.state!.committed.layoutPresetId).toBe('b');
  host.state!.commit({ layoutPresetId: 'edited b' }, 'Edit');
  await flushProjects();
  expect(await stored(ID_B)).toMatchObject({ version: 3, project: { layoutPresetId: 'edited b' } });
  expect(await stored(ID_A)).toMatchObject({ version: 2, project: { layoutPresetId: 'edited' } });
});

it('goes back to a version of the first play alone the same way', async () => {
  host = newHost(ID_B);
  await host.ready();
  attach();
  expect(await host.file.switchTo(ID_A)).toBe(true);
  await host.ready();
  attach();
  expect(host.id).toBe(ID_A);
  expect(host.state!.timeline.others).toBeUndefined();
});

it('stays where it is when a replay of the other version is not in the library', async () => {
  host = newHost(ID_A);
  await host.ready();
  attach();
  listed = listed.slice(0, 1);
  await expect(host.file.switchTo(ID_B)).rejects.toThrow(
    'The replay of Second Player is not in the library. Import it, then open the project again.',
  );
  expect(host.id).toBe(ID_A);
  expect(host.state!.committed.layoutPresetId).toBe('a');
});

it('is made vertical and horizontal again in the look and on the sides it has', async () => {
  const styleOf = (id: string) =>
    (clipPlaces(host.state!.timeline).get(id)!.clip as ElementClip).styleId;
  const timeline = buildTwoPlaysTimeline({
    rules: DEFAULT_TIMELINE_RULES,
    facts: { first: FACTS, others: [{ play: 2, facts: factsUntil(8000) }] },
    second: REPLAY,
    players: ['First Player', 'Second Player'],
    look: 'riso',
    left: 2,
    cards: firstLooksOf(builtinLayoutPresetById('builtin:riso-of-two')!.parts.scenes),
  });
  const results = clipPlaces(timeline).get('results')!.clip as SceneClip;
  results.options = { ...results.options, compare: 'score' };
  await createProjectNow(ID_C, { ...TWO, name: 'Match' }, { ...both, timeline });
  host = newHost(ID_C);
  await host.ready();
  attach(8000);
  const source = { prefs: () => DEFAULT_PREFS, context: () => host.state!.editContext() };
  const start = twoPlaysStart(source, host.state!.timeline);
  expect(start.name).toBe('Riso Vertical');
  const shorter = { first: FACTS, others: [{ play: 2 as const, facts: factsUntil(7000) }] };
  const cut = twoPlaysStart(
    { ...source, context: () => ({ ...source.context(), facts: shorter }) },
    host.state!.timeline,
  ).make(host.state!.committed);
  expect(cut.project.timeline.others![0]!.playExtent.end).toBe(7000);
  expect(await host.file.createVertical(start)).toMatchObject({ created: true, notes: [] });
  const upright = host.state!.committed;
  expect(host.shape).toBe('vertical');
  expect(upright.layoutPresetId).toBeNull();
  expect(upright.scenes.results[0]!.theme.baseId).toContain('riso');
  expect(upright.scenes.results[0]!.styleId).toContain('-pair-vertical');
  const card = clipPlaces(upright.timeline).get('results')!.clip as SceneClip;
  expect(card).toMatchObject({
    start: results.start,
    styleId: 'builtin:results.riso-pair-vertical',
    options: { compare: 'score', 'left-play': 'second' },
    finalTag: true,
  });
  expect(styleOf('comparison-clip')).toContain('riso');
  const fields = ['playfield-2', 'playfield-1'].map(
    (id) => (clipPlaces(upright.timeline).get(id)!.clip as ElementClip).transform.rect!.y,
  );
  expect(fields[0]).toBeLessThan(fields[1]!);

  expect(await host.file.startHorizontal()).toBe(true);
  expect(host.others).toMatchObject([{ play: 2, replay: REPLAY }]);
  attach(8000);
  expect(host.id).toBeNull();
  expect(host.state!.timeline).toEqual({
    ...timeline,
    video: host.state!.timeline.video,
    audio: host.state!.timeline.audio,
  });
  const outline = (of: EditTimeline) => of.video.map(({ id, name }) => [id, name]);
  expect(outline(host.state!.timeline)).toEqual(outline(timeline));
  const placed = [...clipPlaces(host.state!.timeline)].flatMap(([id, { clip }]) =>
    'transform' in clip ? [[id, clip.transform.rect]] : [],
  );
  const was = [...clipPlaces(timeline)].flatMap(([id, { clip }]) =>
    'transform' in clip ? [[id, clip.transform.rect]] : [],
  );
  expect(placed).toEqual(was);
  host.state!.commit({ layoutPresetId: 'edited' }, 'Edit');
  await flushProjects();
  expect(await stored(host.id!)).toMatchObject({
    meta: { plays: [PLAY, REPLAY], players: ['First Player', 'Second Player'] },
  });
});

it('names the folders of two replays of one player so that they are told apart', async () => {
  firstPlayer = 'Second Player';
  host = newHost(ID_B);
  await host.ready();
  attach();
  expect(await host.file.startHorizontal()).toBe(true);
  attach();
  const { groups, video } = host.state!.timeline;
  expect(groups.map(({ name }) => name)).toEqual(['Second Player · HD', 'Second Player · HR']);
  expect(video.map(({ name }) => name)).toContain('Playfield · Second Player · HR');
});

it('names a new second player in the file before their play has loaded', async () => {
  host = newHost(ID_B);
  await host.ready();
  attach();
  const replay = { kind: 'replay', hash: 'c'.repeat(32) } as const;
  const names = {
    was: ['First Player', 'Second Player'],
    now: ['First Player', 'Third Player'],
  } as const;
  const rules = DEFAULT_TIMELINE_RULES;
  host.knowReplay(replay.hash, replayBy('Third Player'));
  expect(host.state!.edit({ op: 'setOpponent', replay, facts: FACTS, names, rules }).ok).toBe(true);
  await flushProjects();
  const { meta } = await stored(ID_B);
  expect(meta.plays).toEqual([PLAY, replay]);
  expect(meta.players).toEqual(['First Player', 'Third Player']);
});

it('takes a project made without a player for a new one the first time only', async () => {
  await createNewProject(ID_C, { ...TWO, name: 'Made' }, both);
  expect([null, ID_B, ID_C, ID_C].map(openedFirst)).toEqual([false, false, true, false]);
});

it('makes a time line of two plays that cannot be used again with both, opened or switched to', async () => {
  const broken = { ...both, timeline: { ...both.timeline, nobody: 1 } as EditTimeline };
  await createProjectNow(ID_C, { ...TWO, name: 'Broken' }, broken);
  for (const open of [
    async () => {
      host = newHost(ID_C);
      await host.ready();
    },
    async () => {
      host = newHost(ID_A);
      await host.ready();
      attach();
      expect(await host.file.switchTo(ID_C)).toBe(true);
      await host.ready();
    },
  ]) {
    await open();
    expect(host.others).toHaveLength(1);
    attach();
    expect(host.state!.timeline.others).toEqual([expect.objectContaining({ replay: REPLAY })]);
    host.dispose();
  }
});
