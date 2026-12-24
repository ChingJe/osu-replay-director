/** What a vertical version is made of, from projects as the studio makes them for real plays. */
import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS, builtinSceneLooks } from '@ord/core';
import type { SkinInfo } from '@ord/core';
import {
  applyEdit,
  backgroundsOfCards,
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
import type { StudioProject } from '../src/project/project.ts';
import { currentStyles } from '../src/render/pack/installed-packs.ts';
import { verticalStart } from '../src/studio/versions/vertical-start.ts';
import { random } from '../../../test-support/random.ts';
import { FACTS, editContext, loadProject } from './project-fixtures.ts';

const SCENES = builtinSceneLooks();

function startOf(
  layoutPresetId: string | null = null,
  skins: readonly SkinInfo[] = [],
  facts = FACTS,
) {
  const load = () => Promise.reject(new Error('no skin'));
  const source = {
    fitter: new PresetFitter(new SkinBoxes(load), currentStyles),
    listSkins: async () => skins,
    prefs: () => DEFAULT_PREFS,
    context: () => editContext(facts),
  };
  return verticalStart(source, layoutPresetId);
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
  ])('is what a project of %s is made vertical with: %s', (id, name) => {
    expect(startOf(id).name).toBe(name);
  });

  it('is there for each of the seven looks', () => {
    const vertical = BUILTIN_LAYOUT_PRESETS.filter(({ shape }) => shape === 'vertical');
    const offered = vertical.map(({ id }) => startOf(id.replace('-vertical', '')).name);
    expect(offered).toEqual(vertical.map(({ name }) => name));
    expect(offered).toHaveLength(7);
  });

  it('gives its places and styles, and keeps the skin, the colours, the sound and the marks', async () => {
    const was = { ...newProject(), inOut: { in: 11_000, out: null } };
    for (const clip of elementClipsOf(was.timeline))
      clip.theme = { ...clip.theme, accent: '#123456' } as never;
    const start = startOf();
    await start.prepare(was);
    const { project } = start.make(was)!;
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
    const start = startOf('builtin:hairline');
    await start.prepare(was);
    const accuracy = elementClipsOf(start.make(was)!.project.timeline).filter(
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
    const start = startOf();
    await start.prepare(was);
    const made = start.make(was)!.project;
    expect(results(made).behind).toEqual({ dim: 0, blur: 10 });
    expect(backgroundsOfCards(made.timeline).has(results(made).id)).toBe(false);
    // One that was moved keeps the background it came with, and is not darkened twice.
    const moved = edited(was, { op: 'endVideoAt', at: 15_000 });
    const own = start.make(moved)!.project;
    expect(results(own).behind).toBeUndefined();
    expect(backgroundsOfCards(own.timeline).has(results(own).id)).toBe(true);
    const bare = structuredClone(moved);
    const under = backgroundsOfCards(bare.timeline).get(results(bare).id)!;
    for (const track of bare.timeline.video) {
      track.clips = track.clips.filter((clip) => clip.id !== under);
    }
    bare.timeline.links = [];
    expect(results(start.make(bare)!.project).behind).toEqual({ dim: 0, blur: 10 });
  });
});

describe('every built-in layout preset', () => {
  it('goes on whatever the user grouped', async () => {
    const next = random(11);
    const start = startOf();
    const fitter = new PresetFitter(
      new SkinBoxes(() => Promise.reject(new Error('no skin'))),
      currentStyles,
    );
    const on = { fitter, skins: [], prefs: DEFAULT_PREFS, context: editContext() };
    for (let round = 0; round < 25; round++) {
      const wide = randomlyGrouped(next);
      await start.prepare(wide);
      const tall = start.make(wide)!.project;
      expect(shapeOf(tall.timeline)).toBe('vertical');
      for (const { id, parts, shape } of BUILTIN_LAYOUT_PRESETS) {
        const preset = { ...(shape && { shape }), parts: { tracks: parts.tracks, scenes: parts.scenes } };
        const project = shape === 'vertical' ? tall : wide;
        const { timeline } = withPreset(preset, project, on).project;
        const problem = editTimelineProblem(timeline, { looks: 'stored', assets: [] });
        expect(problem, `${id}, round ${round}`).toBeNull();
        const clips = new Set(clipsOf(timeline).map((clip) => clip.id));
        const texts = elementClipsOf(wide.timeline).filter(({ type }) => type === 'text');
        for (const text of texts) expect(clips).toContain(text.id);
      }
    }
  });
});
