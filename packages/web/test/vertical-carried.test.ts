/** What a new vertical version takes of the horizontal one besides the look of its layout preset. */
import { describe, expect, it } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import { cardClipsOf, elementClipsOf } from '@ord/core/edit';
import type { EditTimeline, PlayFacts, SceneClip, VideoClip } from '@ord/core/edit';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import {
  projectMediaParamsOf,
  timelineWithStoryboard,
  timelineWithVideo,
} from '../src/project/new-project-media.ts';
import type { StudioProject } from '../src/project/project.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';
import { PASSED, FAILED, clipsOf, horizontal, vertical } from './vertical-opening-fixtures.ts';
import { editContext, loadProject, withElement } from './project-fixtures.ts';

const FRAME = { x: 0, y: 0, width: 1080, height: 1920 };
const ADDED = ['vertical-backdrop', 'vertical-title', 'vertical-player'];
const BOARDED: PlayFacts = { ...PASSED, storyboard: { back: true, front: true, samples: [] } };

const ofKind = (timeline: EditTimeline, kind: VideoClip['kind']): VideoClip[] =>
  clipsOf(timeline).filter((clip) => clip.kind === kind);

/** A horizontal project with the beatmap's storyboard and video on it. */
function withMedia(): { project: StudioProject; video: string } {
  const project = loadProject('new', builtinSceneLooks(), null, BOARDED);
  const context = editContext(BOARDED);
  const prefs = DEFAULT_PREFS;
  const drawn = timelineWithStoryboard({
    project,
    prefs,
    rulesBase: LONG_INTRO_RULES,
    context,
  });
  const placed = timelineWithVideo({
    timeline: drawn!.timeline,
    media: [],
    asset: { sha256: 'a'.repeat(64), type: 'mp4', name: 'video.mp4' },
    offsetMs: 0,
    lengthMs: 5000,
    params: projectMediaParamsOf(project, LONG_INTRO_RULES, false, prefs),
    context,
  });
  if (placed.status !== 'placed') throw new Error(placed.status);
  const made = { ...project, timeline: placed.timeline, media: placed.media };
  return { project: made, video: placed.select[0]! };
}

describe('a new vertical version', () => {
  it('adds no blurred background and no texts of its own', async () => {
    const was = horizontal(PASSED);
    const { timeline } = await vertical(was, PASSED);
    expect(timeline.video.map(({ id }) => id).filter((id) => ADDED.includes(id))).toEqual([]);
    expect(elementClipsOf(timeline).filter(({ type }) => type === 'text')).toEqual([]);
  });

  it('keeps each text and picture of the user’s at its place in a picture 0.5625 times as large', async () => {
    let { timeline } = horizontal(PASSED);
    const text = withElement(timeline, 'text');
    const picture = withElement(text.timeline, 'image', 'b'.repeat(64));
    timeline = picture.timeline;
    const of = (line: EditTimeline, id: string) =>
      elementClipsOf(line).find((clip) => clip.id === id)!;
    of(timeline, picture.id).transform.rect = { x: 100, y: 100, width: 400, height: 200 };
    const made = (await vertical({ ...horizontal(PASSED), timeline }, PASSED)).timeline;
    expect(of(made, picture.id).transform.rect).toEqual({
      x: 56.25,
      y: 712.5,
      width: 225,
      height: 112.5,
    });
    expect(of(made, picture.id).anchor).toBe('center');
    expect(of(made, text.id).transform.rect).not.toBeNull();
  });

  it('has the beatmap’s storyboard on, and fills the frame with it and the video', async () => {
    const { project, video } = withMedia();
    const { timeline } = await vertical(project, BOARDED);
    const boards = ofKind(timeline, 'storyboard');
    expect(boards).toHaveLength(2);
    expect(boards.map((clip) => [clip.disabled ?? false, clip.transform.rect])).toEqual([
      [false, null],
      [false, null],
    ]);
    expect(clipsOf(timeline).find(({ id }) => id === video)!.transform.rect).toEqual(FRAME);
  });

  it('keeps a storyboard that was switched off so', async () => {
    const { project } = withMedia();
    const [back] = ofKind(project.timeline, 'storyboard');
    back!.disabled = true;
    const { timeline } = await vertical(project, BOARDED);
    expect(ofKind(timeline, 'storyboard').map((clip) => clip.disabled ?? false)).toEqual(
      ofKind(project.timeline, 'storyboard').map((clip) => clip.disabled ?? false),
    );
  });

  it('gives a card without a vertical style the whole frame, with what was typed in it', async () => {
    const was = horizontal(PASSED);
    const results = (line: EditTimeline): SceneClip =>
      cardClipsOf(line).find((card) => card.scene === 'results')!;
    Object.assign(results(was.timeline), {
      styleId: 'builtin:results.classic',
      options: {},
      player: { name: 'Typed Name' },
      beatmap: { favourites: 1234 },
    });
    const made = results((await vertical(was, PASSED)).timeline);
    expect(made.styleId).toBe('builtin:results.arc-vertical');
    expect(made.transform.rect).toBeNull();
    expect(made.transform.crop).toEqual({ value: [0, 0, 0, 0], keys: [] });
    expect(made.player).toEqual({ name: 'Typed Name' });
    expect(made.beatmap).toEqual({ favourites: 1234 });
  });

  it('rests the failure effect over the play', async () => {
    const was = horizontal(FAILED);
    const { timeline } = await vertical(was, FAILED);
    expect(ofKind(timeline, 'fail').map((clip) => clip.transform)).toEqual(
      ofKind(was.timeline, 'fail').map((clip) => clip.transform),
    );
  });

  it('records the vertical layout preset it is made with', async () => {
    expect((await vertical(horizontal(PASSED), PASSED)).layoutPresetId).toBe(
      'builtin:arc-vertical',
    );
    expect((await vertical(horizontal(PASSED), PASSED, 'Riso Vertical')).layoutPresetId).toBe(
      'builtin:riso-vertical',
    );
  });
});
