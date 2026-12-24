/** What the tests of how a vertical version opens and ends share. */
import { expect } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS, builtinSceneLooks } from '@ord/core';
import {
  applyEdit,
  clipEnd,
  editTimelineProblem,
  playfieldClipsOf,
  replayClipOrigin,
} from '@ord/core/edit';
import type { EditTimeline, PlayFacts, SceneClip, TimelineEdit, VideoClip } from '@ord/core/edit';
import { needsPlayback } from '../../core/src/edit/replay.ts';
import { PresetFitter } from '../src/layout-presets/fit-preset.ts';
import { withPreset } from '../src/layout-presets/preset-on-project.ts';
import { SkinBoxes } from '../src/layout-presets/skin-boxes.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { openProject as openStored, projectOf } from '../src/project/project.ts';
import type { StudioProject } from '../src/project/project.ts';
import { currentStyles } from '../src/render/pack/installed-packs.ts';
import { verticalStarts } from '../src/studio/versions/vertical-start.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';
import { CLIP_FILE } from '../../core/test/edit-fixtures.ts';
import { FACTS, PLAYER_DIM, editContext, loadProject } from './project-fixtures.ts';

const SCENES = builtinSceneLooks();
export const FRAME = 1000 / 60;
export const TAIL = 2000;
/** Where the play starts in a new horizontal project: after two cards of 5 s. */
export const INTRO = 10_000;

export const PASSED: PlayFacts = {
  ...FACTS,
  play: { ...FACTS.play, end: 29_000 },
  decidedAt: 27_040,
};
export const FAILED: PlayFacts = { ...PASSED, play: { ...PASSED.play, failTime: 20_000 } };
delete FAILED.decidedAt;
export const DOUBLE_TIME: PlayFacts = {
  ...PASSED,
  play: { ...PASSED.play, end: 30_000, clockRate: 1.5 },
};
export const SKIPPED: PlayFacts = { ...PASSED, play: { ...PASSED.play, start: 6123 } };

const fitter = new PresetFitter(
  new SkinBoxes(() => Promise.reject(new Error('no skin'))),
  currentStyles,
);

export function horizontal(facts: PlayFacts, preset = BUILTIN_LAYOUT_PRESETS[0]!): StudioProject {
  const { tracks, scenes } = preset.parts;
  return withPreset({ parts: { tracks, scenes } }, loadProject('new', SCENES, null, facts), {
    fitter,
    skins: [],
    prefs: DEFAULT_PREFS,
    context: editContext(facts),
  }).project;
}

export async function vertical(was: StudioProject, facts: PlayFacts, name = 'Arc Vertical') {
  const before = JSON.stringify(was);
  const preset = BUILTIN_LAYOUT_PRESETS.find((each) => each.name === name);
  const starts = verticalStarts(
    {
      fitter,
      listSkins: async () => [],
      prefs: () => DEFAULT_PREFS,
      read: async () => null,
      context: () => editContext(facts),
    },
    preset?.id.replace(/-vertical$/, '') ?? null,
  );
  const start = starts.find((each) => each.name === name);
  if (start === undefined) throw new Error(`no start called ${name}`);
  await start.prepare(was);
  const { project } = start.make(was)!;
  expect(JSON.stringify(was)).toBe(before);
  const { timeline } = project;
  expect(editTimelineProblem(timeline, { looks: 'stored', assets: [CLIP_FILE] })).toBeNull();
  // The file opens again as it is.
  const stored = openStored(SCENES, JSON.parse(JSON.stringify(project)));
  const again = projectOf(stored, LONG_INTRO_RULES, facts, PLAYER_DIM);
  expect(again.origin).toBe('kept');
  expect(again.project.timeline).toEqual(timeline);
  return project;
}

export const clipsOf = (timeline: EditTimeline): VideoClip[] =>
  timeline.video.flatMap((t) => t.clips);
export const cardsOf = (timeline: EditTimeline, scene: string): SceneClip[] =>
  clipsOf(timeline).filter(
    (clip): clip is SceneClip => clip.kind === 'scene' && clip.scene === scene,
  );
export const find = (timeline: EditTimeline, id: string) =>
  [...timeline.video, ...timeline.audio]
    .flatMap((track): { id: string; start: number }[] => track.clips)
    .find((clip) => clip.id === id);
export const span = (
  timeline: EditTimeline,
  clip: Parameters<typeof clipEnd>[0],
): [number, number] => [clip.start, clipEnd(clip, timeline.clockRate)];
export function expectSpan(
  [start, end]: [number, number],
  from: number,
  to: number,
  within = 1e-3,
): void {
  expect(Math.abs(start - from)).toBeLessThanOrEqual(within);
  expect(Math.abs(end - to)).toBeLessThanOrEqual(within);
}
export function edited(
  project: StudioProject,
  facts: PlayFacts,
  ...edits: TimelineEdit[]
): StudioProject {
  let { timeline } = project;
  for (const edit of edits) {
    const result = applyEdit(timeline, edit, editContext(facts));
    if (!result.ok) throw new Error(result.reason);
    timeline = result.timeline;
  }
  return { ...project, timeline };
}

/** Everything that reads the replay is at the same moment as the play, from the first frame. */
function expectInStep(timeline: EditTimeline): void {
  const [play] = playfieldClipsOf(timeline);
  const origin = replayClipOrigin(play!, timeline.clockRate);
  // A card put after a failed play shows the final result and reads nothing.
  const readers = clipsOf(timeline).filter((clip) => needsPlayback(clip, timeline.playExtent.end));
  expect(readers.length).toBeGreaterThan(1);
  for (const clip of readers) {
    expect(replayClipOrigin(clip, timeline.clockRate), clip.id).toBeCloseTo(origin, 2);
  }
  const sound = timeline.audio
    .flatMap((track) => track.clips)
    .find((clip) => clip.kind === 'gameplayAudio' && clip.part === 'play')!;
  expect(sound).toMatchObject({ start: play!.start, inPoint: play!.inPoint, fadeInMs: 0 });
}

/** The first frame is the play itself: nothing but the elements fades in, and nothing of the opening is left. */
export function expectOpensOnPlay(timeline: EditTimeline, inPoint: number): void {
  const [play] = playfieldClipsOf(timeline);
  expect([play!.start, play!.inPoint]).toEqual([0, inPoint]);
  expectInStep(timeline);
  expect(cardsOf(timeline, 'playerCard')).toEqual([]);
  for (const track of timeline.video) {
    for (const { at } of track.transitions) {
      if (at.edge !== 'start') continue;
      const clip = clipsOf(timeline).find(({ id }) => id === at.clip)!;
      if (clip.kind !== 'element') expect(clip.start, at.clip).toBeGreaterThan(0);
    }
  }
}
