/** What a vertical version is made of, from projects as the studio makes them for real plays. */
import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS, builtinSceneLooks } from '@ord/core';
import type { SkinInfo } from '@ord/core';
import {
  applyEdit,
  backgroundsOfCards,
  clipDuration,
  cardClipsOf,
  editTimelineProblem,
  elementClipsOf,
  shapeOf,
  timelineEnd,
} from '@ord/core/edit';
import type { EditTimeline, PlayFacts, TimelineEdit, VideoClip } from '@ord/core/edit';
import { PresetFitter } from '../src/layout-presets/fit-preset.ts';
import { withPreset } from '../src/layout-presets/preset-on-project.ts';
import { SkinBoxes } from '../src/layout-presets/skin-boxes.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import {
  projectMediaParamsOf,
  timelineWithStoryboard,
  timelineWithVideo,
} from '../src/project/new-project-media.ts';
import { openProject as openStored, projectOf } from '../src/project/project.ts';
import type { StudioProject } from '../src/project/project.ts';
import { currentStyles } from '../src/render/pack/installed-packs.ts';
import { verticalStarts } from '../src/studio/versions/vertical-start.ts';
import { random } from '../../../test-support/random.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';
import { FACTS, PLAYER_DIM, editContext, loadProject, withElement } from './project-fixtures.ts';

const SCENES = builtinSceneLooks();
/** Where the whole horizontal picture is in the vertical frame. */
const BAND = { x: 0, y: 656.25, width: 1080, height: 607.5 };
const ADDED = 3;

function starts(
  layoutPresetId: string | null = null,
  skins: readonly SkinInfo[] = [],
  facts = FACTS,
) {
  const load = () => Promise.reject(new Error('no skin'));
  const source = {
    fitter: new PresetFitter(new SkinBoxes(load), currentStyles),
    listSkins: async () => skins,
    prefs: () => DEFAULT_PREFS,
    read: async () => null,
    context: () => editContext(facts),
  };
  return verticalStarts(source, layoutPresetId);
}

async function shrunk(project: StudioProject, skins: readonly SkinInfo[] = []) {
  const [, start] = starts(null, skins);
  await start!.prepare(project);
  return start!.make(project)!;
}

const newProject = (facts: PlayFacts = FACTS): StudioProject =>
  loadProject('new', SCENES, null, facts);
const clipsOf = (timeline: EditTimeline): VideoClip[] =>
  timeline.video.flatMap((track) => track.clips);
const kind = (timeline: EditTimeline, wanted: VideoClip['kind']): VideoClip[] =>
  clipsOf(timeline).filter((clip) => clip.kind === wanted);
const edited = (project: StudioProject, edit: TimelineEdit): StudioProject => {
  const result = applyEdit(project.timeline, edit, editContext());
  if (!result.ok) throw new Error(result.reason);
  return { ...project, timeline: result.timeline };
};

/** A project with texts, folders and removed tracks as `next` has them. */
function randomlyGrouped(next: () => number): StudioProject {
  let project = newProject();
  for (let step = 0; step < 6; step++) {
    const { timeline } = project;
    const track = () => timeline.video[Math.floor(next() * timeline.video.length)]!.id;
    const at = next() * timelineEnd(timeline);
    const edit = [
      { op: 'addElement', type: 'text', at },
      { op: 'group', tracks: [track(), track()], name: 'Mine' },
      { op: 'removeTrack', track: track() },
    ][Math.floor(next() * 3)] as TimelineEdit;
    const result = applyEdit(timeline, edit, editContext());
    if (result.ok) project = { ...project, timeline: result.timeline };
  }
  return project;
}

/** What holds of every project made smaller, whatever is in it. */
async function expectSame(was: StudioProject, facts: PlayFacts = FACTS): Promise<StudioProject> {
  const before = structuredClone(was);
  const { project } = await shrunk(was);
  expect(was).toEqual(before);
  expect(shapeOf(project.timeline)).toBe('vertical');
  // Everything but the picture is the horizontal project's.
  const { timeline: _t, scenes: _s, ...rest } = project;
  const { timeline: _wt, scenes: _ws, ...wasRest } = was;
  expect(rest).toEqual(wasRest);
  expect(project.timeline.audio).toEqual(was.timeline.audio);
  expect(project.timeline.links).toEqual(was.timeline.links);
  expect(timelineEnd(project.timeline)).toBe(timelineEnd(was.timeline));
  const times = (timeline: EditTimeline) =>
    new Map(
      timeline.video.flatMap((track) =>
        track.clips.map((clip) => [
          clip.id,
          [track.id, track.locked, clip.start, clipDuration(clip, 1), clip.disabled ?? false],
        ]),
      ),
    );
  const now = times(project.timeline);
  for (const [id, facts] of times(was.timeline)) expect(now.get(id), id).toEqual(facts);
  expect(now.size).toBe(times(was.timeline).size + ADDED);
  // The file opens again as it is: nothing is refitted, repaired or made new.
  const stored = openStored(SCENES, JSON.parse(JSON.stringify(project)));
  const again = projectOf(stored, LONG_INTRO_RULES, facts, PLAYER_DIM);
  expect(again.origin).toBe('kept');
  expect(again.project.timeline).toEqual(project.timeline);
  return project;
}

describe('Shrink this layout', () => {
  it('keeps the whole of a default project, with its cards and marks', async () => {
    const project = { ...newProject(), inOut: { in: 2000, out: 9000 } };
    const made = await expectSame(project);
    expect(made.inOut).toEqual({ in: 2000, out: 9000 });
    const cards = cardClipsOf(made.timeline).map((card) => card.scene);
    expect(cards).toEqual(cardClipsOf(project.timeline).map((card) => card.scene));
    expect(cards).toContain('results');
    // The card has the background it had: nothing more is darkened under it.
    expect(cardClipsOf(made.timeline).every((card) => card.behind === undefined)).toBe(true);
    const [backdrop, ...backgrounds] = kind(made.timeline, 'background');
    expect(made.timeline.video[0]!.clips).toEqual([backdrop]);
    expect(clipDuration(backdrop!, 1)).toBe(timelineEnd(project.timeline));
    // A card in a vertical style fills the frame, and so does the background under it.
    const full = new Set(
      cardClipsOf(made.timeline)
        .filter((card) => currentStyles().get(card.styleId)?.orientation === 'vertical')
        .map((card) => backgroundsOfCards(made.timeline).get(card.id)),
    );
    expect(full.size).toBe(2);
    expect(backgrounds).toHaveLength(4);
    for (const { id, transform } of backgrounds) {
      expect(transform.rect, id).toEqual(full.has(id) ? null : BAND);
    }
  });

  it('keeps a failed replay’s failure effect over the smaller play', async () => {
    const facts = { ...FACTS, play: { ...FACTS.play, failTime: 7000 } };
    const project = newProject(facts);
    const [failure] = kind(project.timeline, 'fail');
    expect(failure).toBeDefined();
    const made = await expectSame(project, facts);
    const [play] = kind(made.timeline, 'playfield');
    expect(kind(made.timeline, 'fail')[0]!.transform.rect).toEqual(play!.transform.rect);
  });

  it.each([
    ['the opening cards', ['playerCard', 'beatmapCard']],
    ['the results card', ['results']],
    ['any card', ['playerCard', 'beatmapCard', 'results']],
  ])('keeps a project without %s', async (_, scenes) => {
    const project = newProject();
    const clips = cardClipsOf(project.timeline)
      .filter((card) => scenes.includes(card.scene))
      .map((card) => card.id);
    const without = edited(project, { op: 'delete', clips } as TimelineEdit);
    expect(cardClipsOf(without.timeline)).toHaveLength(3 - scenes.length);
    await expectSame(without);
  });

  it.each([
    ['the results card', (track: EditTimeline['video'][number]) => track.clips],
    ['the track of the cards', (track: EditTimeline['video'][number]) => [track]],
  ])('is no longer than a project with %s off', async (_, off) => {
    const project = structuredClone(newProject());
    const full = timelineEnd(project.timeline);
    for (const track of project.timeline.video) {
      if (track.id === 'cards') for (const each of off(track)) each.disabled = true;
      for (const clip of track.clips) {
        if (clip.kind === 'background' && clip.start > 0) clip.disabled = true;
      }
    }
    for (const track of project.timeline.audio) track.clips = [];
    project.timeline.links = [];
    expect(timelineEnd(project.timeline)).toBeLessThan(full);
    await expectSame(project);
  });

  it('opens whatever the user grouped, the added texts over the group of the cards', async () => {
    const next = random(5);
    let grouped = 0;
    for (let round = 0; round < 60; round++) {
      const project = randomlyGrouped(next);
      grouped += project.timeline.groups.length;
      const { project: made } = await shrunk(project);
      expect(editTimelineProblem(made.timeline, { looks: 'stored', assets: [] })).toBeNull();
      expect(made.timeline.groups).toEqual(project.timeline.groups);
      const members = (timeline: EditTimeline) =>
        timeline.video.filter(({ group }) => group !== null).map(({ id, group }) => [id, group]);
      expect(members(made.timeline)).toEqual(members(project.timeline));
    }
    expect(grouped).toBeGreaterThan(60);
  });

  it('makes what is on locked tracks smaller too, and keeps them locked', async () => {
    const project = structuredClone(newProject());
    for (const track of project.timeline.video) track.locked = true;
    const open = await shrunk(newProject());
    const made = await expectSame(project);
    const all = (timeline: EditTimeline) =>
      clipsOf(timeline).map(({ id, transform }) => [id, transform]);
    expect(all(made.timeline)).toEqual(all(open.project.timeline));
  });

  it('puts a storyboard and the beatmap’s video where the horizontal picture is', async () => {
    const facts: PlayFacts = { ...FACTS, storyboard: { back: true, front: true, samples: [] } };
    const project = newProject(facts);
    const context = editContext(facts);
    const drawn = timelineWithStoryboard({
      project,
      prefs: DEFAULT_PREFS,
      rulesBase: LONG_INTRO_RULES,
      context,
    });
    const placed = timelineWithVideo({
      timeline: drawn!.timeline,
      media: [],
      asset: { sha256: 'a'.repeat(64), type: 'mp4', name: 'video.mp4' },
      offsetMs: 0,
      lengthMs: 5000,
      params: projectMediaParamsOf(project, LONG_INTRO_RULES, false, DEFAULT_PREFS),
      context,
    });
    if (placed.status !== 'placed') throw new Error(placed.status);
    const made = await expectSame(
      { ...project, timeline: placed.timeline, media: placed.media },
      facts,
    );
    const boards = kind(made.timeline, 'storyboard');
    expect(boards).toHaveLength(2);
    expect(boards.map((clip) => clip.transform.rect)).toEqual([BAND, BAND]);
    const video = clipsOf(made.timeline).find((clip) => clip.id === placed.select[0]);
    expect(video!.transform.rect).toEqual(BAND);
  });

  it('keeps the clips the user put in, each at its place in the smaller picture', async () => {
    const { timeline, id } = withElement(newProject().timeline, 'text');
    const made = await expectSame({ ...newProject(), timeline });
    const text = elementClipsOf(made.timeline).find((clip) => clip.id === id);
    expect(text!.transform.rect).not.toBeNull();
  });

  it('says which skin could not be read, and makes the version all the same', async () => {
    const project = structuredClone(newProject());
    const clip = elementClipsOf(project.timeline).find((each) => each.type === 'score')!;
    Object.assign(clip, { styleId: 'builtin:score.skin', options: {}, skinId: 'lost' });
    clip.transform.rect = null;
    const made = await shrunk(project, [{ id: 'lost', name: 'Lost skin' } as SkinInfo]);
    expect(made.notes).toContain(
      'the skin “Lost skin” could not be read, so its elements were not scaled down',
    );
    expect(shapeOf(made.project.timeline)).toBe('vertical');
  });
});

const [base] = BUILTIN_LAYOUT_PRESETS;
const [VERTICAL] = BUILTIN_LAYOUT_PRESETS.filter(({ id }) => id === 'builtin:arc-vertical');

describe('a built-in vertical layout preset', () => {
  it.each<[string | null, string]>([
    ...BUILTIN_LAYOUT_PRESETS.filter(({ id }) =>
      BUILTIN_LAYOUT_PRESETS.some((other) => other.id === `${id}-vertical`),
    ).map(({ id, name }): [string, string] => [id, `${name} Vertical`]),
    ['builtin:stable-plus', 'Arc Vertical'],
    ['builtin:showcase', 'Arc Vertical'],
    ['builtin:no-hud', 'Arc Vertical'],
    ['a-preset-the-user-saved', 'Arc Vertical'],
    [null, 'Arc Vertical'],
  ])('is offered for a project of %s as %s, before shrinking', (id, name) => {
    expect(starts(id).map((start) => start.name)).toEqual([name, 'Shrink this layout']);
  });

  it('is there for each of the seven looks', () => {
    const vertical = BUILTIN_LAYOUT_PRESETS.filter(({ shape }) => shape === 'vertical');
    const offered = vertical.map(({ id }) => starts(id.replace('-vertical', ''))[0]!.name);
    expect(offered).toEqual(vertical.map(({ name }) => name));
    expect(offered).toHaveLength(7);
  });

  it('gives its places and styles, and keeps the skin, the colours, the sound and the marks', async () => {
    const was = { ...newProject(), inOut: { in: 11_000, out: null } };
    for (const clip of elementClipsOf(was.timeline))
      clip.theme = { ...clip.theme, accent: '#123456' } as never;
    const [start] = starts();
    await start!.prepare(was);
    const { project } = start!.make(was)!;
    expect(shapeOf(project.timeline)).toBe('vertical');
    // The play starts 10 s earlier than after the cards of the horizontal version.
    expect(project.inOut).toEqual({ in: 1000, out: null });
    const stems = (timeline: EditTimeline) =>
      timeline.audio.map(({ id, volumeDb, clips }) => [id, volumeDb, clips[0]?.kind]);
    expect(stems(project.timeline)).toEqual(stems(was.timeline));
    const looks = (timeline: EditTimeline) =>
      kind(timeline, 'playfield').map((clip) => (clip as { skinId?: string }).skinId);
    expect(looks(project.timeline)).toEqual(looks(was.timeline));
    const themes = elementClipsOf(project.timeline).map(({ theme }) => theme);
    expect(new Set(themes.map((theme) => JSON.stringify(theme))).size).toBe(1);
    const styles = new Set(elementClipsOf(project.timeline).map(({ styleId }) => styleId));
    const saved = VERTICAL!.parts.tracks.video.flatMap((track) =>
      'clips' in track ? track.clips.map((clip) => clip.styleId) : [],
    );
    for (const styleId of styles) expect(saved).toContain(styleId);
  });

  it('takes Hairline’s accuracy without its name, as the layout preset has it', async () => {
    const was = newProject();
    const [start] = starts('builtin:hairline');
    await start!.prepare(was);
    const accuracy = elementClipsOf(start!.make(was)!.project.timeline).filter(
      ({ type }) => type === 'accuracy',
    );
    expect(accuracy.map(({ styleId, options }) => [styleId, options.label])).toEqual([
      ['builtin:accuracy.hairline', false],
    ]);
  });

  it('blurs the play under a results card, wherever that has no background of its own', async () => {
    const results = (project: StudioProject) =>
      cardClipsOf(project.timeline).find((card) => card.scene === 'results')!;
    const was = newProject();
    const [start] = starts();
    await start!.prepare(was);
    const made = start!.make(was)!.project;
    expect(results(made).behind).toEqual({ dim: 0, blur: 10 });
    expect(backgroundsOfCards(made.timeline).has(results(made).id)).toBe(false);
    // One that was moved keeps the background it came with, and is not darkened twice.
    const moved = edited(was, { op: 'endVideoAt', at: 15_000 });
    const own = start!.make(moved)!.project;
    expect(results(own).behind).toBeUndefined();
    expect(backgroundsOfCards(own.timeline).has(results(own).id)).toBe(true);
    const bare = structuredClone(moved);
    const under = backgroundsOfCards(bare.timeline).get(results(bare).id)!;
    for (const track of bare.timeline.video) {
      track.clips = track.clips.filter((clip) => clip.id !== under);
    }
    bare.timeline.links = [];
    expect(results(start!.make(bare)!.project).behind).toEqual({ dim: 0, blur: 10 });
  });
});

describe('every built-in layout preset', () => {
  it('goes on whatever the user grouped, horizontal or vertical', async () => {
    const next = random(11);
    const [start] = starts();
    const fitter = new PresetFitter(
      new SkinBoxes(() => Promise.reject(new Error('no skin'))),
      currentStyles,
    );
    const on = { fitter, skins: [], prefs: DEFAULT_PREFS, context: editContext() };
    for (let round = 0; round < 25; round++) {
      const wide = randomlyGrouped(next);
      const { project: tall } = await shrunk(wide);
      await start!.prepare(wide);
      expect(shapeOf(start!.make(wide)!.project.timeline)).toBe('vertical');
      for (const { id, parts } of BUILTIN_LAYOUT_PRESETS) {
        const preset = { parts: { tracks: parts.tracks, scenes: parts.scenes } };
        for (const project of [wide, tall]) {
          await fitter.prepare(preset, project.timeline, []);
          const { timeline } = withPreset(preset, project, on).project;
          const problem = editTimelineProblem(timeline, { looks: 'stored', assets: [] });
          expect(problem, `${id}, round ${round}`).toBeNull();
          const clips = new Set(clipsOf(timeline).map((clip) => clip.id));
          const texts = elementClipsOf(wide.timeline).filter(({ type }) => type === 'text');
          for (const text of texts) expect(clips).toContain(text.id);
        }
      }
    }
  });
});

describe('a horizontal layout preset on a vertical project, as the command line applies it', () => {
  it('goes through the same change of size as in the studio', async () => {
    const wide = newProject();
    const { project: tall } = await shrunk(wide);
    const preset = { parts: { tracks: base!.parts.tracks, scenes: base!.parts.scenes } };
    const fitter = new PresetFitter(
      new SkinBoxes(() => Promise.reject(new Error('no skin'))),
      currentStyles,
    );
    const on = { fitter, skins: [], prefs: DEFAULT_PREFS, context: editContext() };
    await fitter.prepare(preset, tall.timeline, []);
    const put = withPreset(preset, tall, on).project;
    expect(shapeOf(put.timeline)).toBe('vertical');
    // The same as the preset put on the horizontal project, and that made smaller.
    const { project: other } = await shrunk(withPreset(preset, wide, on).project);
    const places = (timeline: EditTimeline) =>
      Object.fromEntries(
        elementClipsOf(timeline).map((clip) => [clip.type, [clip.transform, clip.styleId]]),
      );
    expect(places(put.timeline)).toEqual(places(other.timeline));
    expect(elementClipsOf(put.timeline).length).toBeGreaterThan(5);
  });
});
