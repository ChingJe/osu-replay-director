/** What a new vertical version takes of the horizontal one besides the look of its layout preset. */
import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS, builtinSceneLooks, layoutPresetOfShape } from '@ord/core';
import { cardClipsOf, elementClipsOf } from '@ord/core/edit';
import type {
  EditTimeline,
  ElementClip,
  ElementClipType,
  PlayFacts,
  SceneClip,
  VideoClip,
} from '@ord/core/edit';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import {
  projectMediaParamsOf,
  timelineWithStoryboard,
  timelineWithVideo,
} from '../src/project/new-project-media.ts';
import type { StudioProject } from '../src/project/project.ts';
import { verticalStart } from '../src/studio/versions/vertical-start.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';
import {
  FAILED,
  PASSED,
  clipsOf,
  edited,
  horizontal,
  vertical,
} from './vertical-opening-fixtures.ts';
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

const STABLE_PLUS = BUILTIN_LAYOUT_PRESETS.find(({ id }) => id === 'builtin:stable-plus')!;
const SKIN_TRACKS = [
  'skin-score',
  'skin-accuracy',
  'skin-progress',
  'skin-health',
  'skin-combo',
  'skin-keys',
];

/** `project` with a text of the user's on the track `trackId`, after what the track holds. */
function withTextOn(project: StudioProject, trackId: string): [StudioProject, string] {
  const added = withElement(project.timeline, 'text');
  const { timeline } = added;
  const text = elementClipsOf(timeline).find(({ id }) => id === added.id)!;
  timeline.video = timeline.video.filter((track) => !track.clips.includes(text));
  const track = timeline.video.find(({ id }) => id === trackId)!;
  const element = track.clips[0] as ElementClip;
  element.duration = 12_000 - element.start;
  track.clips.push({ ...text, start: 12_000, duration: 2000 });
  return [{ ...project, timeline }, added.id];
}

/** The elements but the texts, by their track. */
const others = ({ timeline }: StudioProject): [string, ElementClipType][] =>
  timeline.video.flatMap((track) =>
    elementClipsOf({ video: [track] })
      .filter(({ type }) => type !== 'text')
      .map(({ type }): [string, ElementClipType] => [track.id, type]),
  );

const textsOf = ({ timeline }: StudioProject): string[] =>
  elementClipsOf(timeline)
    .filter(({ type }) => type === 'text')
    .map(({ id }) => id);

/** A vertical version in a saved layout preset with the elements of the built-in one. */
async function inSaved(wide: StudioProject): Promise<StudioProject> {
  const { tracks, scenes } = BUILTIN_LAYOUT_PRESETS.find(
    ({ id }) => id === 'builtin:arc-vertical',
  )!.parts;
  const parts = structuredClone({ tracks, scenes });
  const preset = layoutPresetOfShape(
    newLayoutPreset('Tall sample', parts, '1.0.0', null),
    'vertical',
  );
  const start = verticalStart(
    { listSkins: async () => [], prefs: () => DEFAULT_PREFS, context: () => editContext(PASSED) },
    STABLE_PLUS.id,
    { kind: 'saved', id: 'layoutPreset:7', preset },
  );
  await start.prepare();
  return start.make(wide)!.project;
}

describe('an element of the horizontal video that the vertical layout preset lacks', () => {
  const ways = [
    ['the built-in look', (wide: StudioProject) => vertical(wide, PASSED)],
    ['a saved look', inSaved],
  ] as const;

  it.each(ways)('stays behind, also on one track with a text, in %s', async (_, make) => {
    const bare = horizontal(PASSED, STABLE_PLUS);
    let wide = bare;
    const texts: string[] = [];
    for (const trackId of SKIN_TRACKS) {
      const [next, text] = withTextOn(wide, trackId);
      wide = next;
      texts.push(text);
    }
    const made = await make(wide);
    expect(textsOf(made).sort()).toEqual(texts.sort());
    expect(others(made)).toEqual(others(await make(bare)));
  });

  it('leaves no link, transition or group behind', async () => {
    let { timeline } = horizontal(PASSED);
    const stars: { id: string; trackId: string }[] = [];
    for (let added = 0; added < 3; added++) {
      const next = withElement(timeline, 'stars');
      timeline = next.timeline;
      const track = timeline.video.find(({ clips }) => clips.some(({ id }) => id === next.id))!;
      stars.push({ id: next.id, trackId: track.id });
    }
    const [shared, ...alone] = stars;
    const [mixed, text] = withTextOn({ ...horizontal(PASSED), timeline }, shared!.trackId);
    const wide = edited(
      mixed,
      PASSED,
      ...mixed.timeline.groups.map(({ id }) => ({ op: 'ungroup' as const, group: id })),
      { op: 'link', clips: [shared!.id, text] },
      {
        op: 'addTransition',
        track: shared!.trackId,
        kind: 'crossDissolve',
        durationMs: 200,
        at: { edge: 'start', clip: shared!.id },
      },
      { op: 'group', tracks: alone.map(({ trackId }) => trackId), name: 'Stars' },
    );
    const made = (await vertical(wide, PASSED)).timeline;
    const track = made.video.find(({ id }) => id === shared!.trackId)!;
    expect(track.clips.map(({ id }) => id)).toEqual([text]);
    expect(track.transitions).toEqual([]);
    expect(made.links.filter(({ clips }) => clips.includes(shared!.id))).toEqual([]);
    expect(made.groups.map(({ name }) => name)).not.toContain('Stars');
    expect(elementClipsOf(made).filter(({ id }) => stars.some((each) => each.id === id))).toEqual(
      [],
    );
  });
});
