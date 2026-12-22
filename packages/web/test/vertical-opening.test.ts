/** How a vertical version made with a built-in vertical layout preset opens and ends. */
import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS, builtinSceneLooks, shapeOfLayoutPreset } from '@ord/core';
import {
  applyEdit,
  backgroundsOfCards,
  clipEnd,
  editTimelineProblem,
  playfieldClipsOf,
  replayClipOrigin,
  readsReplay,
  timelineEnd,
} from '@ord/core/edit';
import type { EditTimeline, PlayFacts, SceneClip, TimelineEdit, VideoClip } from '@ord/core/edit';
import { PresetFitter } from '../src/layout-presets/fit-preset.ts';
import { withPreset } from '../src/layout-presets/preset-on-project.ts';
import { SkinBoxes } from '../src/layout-presets/skin-boxes.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { timelineWithStoryboard } from '../src/project/new-project-media.ts';
import { openProject as openStored, projectOf } from '../src/project/project.ts';
import type { StudioProject } from '../src/project/project.ts';
import { currentStyles } from '../src/render/pack/installed-packs.ts';
import { verticalStarts } from '../src/studio/versions/vertical-start.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';
import { CLIP_FILE, audioTrack, media } from '../../core/test/edit-fixtures.ts';
import { FACTS, PLAYER_DIM, editContext, loadProject } from './project-fixtures.ts';

const SCENES = builtinSceneLooks();
const FRAME = 1000 / 60;
const TAIL = 2000;
/** Where the play starts in a new horizontal project: after two cards of 5 s. */
const INTRO = 10_000;

const PASSED: PlayFacts = { ...FACTS, play: { ...FACTS.play, end: 29_000 }, decidedAt: 27_040 };
const FAILED: PlayFacts = { ...PASSED, play: { ...PASSED.play, failTime: 20_000 } };
delete FAILED.decidedAt;
const DOUBLE_TIME: PlayFacts = {
  ...PASSED,
  play: { ...PASSED.play, end: 30_000, clockRate: 1.5 },
};
const SKIPPED: PlayFacts = { ...PASSED, play: { ...PASSED.play, start: 6123 } };

const fitter = new PresetFitter(
  new SkinBoxes(() => Promise.reject(new Error('no skin'))),
  currentStyles,
);

function horizontal(facts: PlayFacts, preset = BUILTIN_LAYOUT_PRESETS[0]!): StudioProject {
  const { tracks, scenes } = preset.parts;
  return withPreset({ parts: { tracks, scenes } }, loadProject('new', SCENES, null, facts), {
    fitter,
    skins: [],
    prefs: DEFAULT_PREFS,
    context: editContext(facts),
  }).project;
}

async function vertical(was: StudioProject, facts: PlayFacts, name = 'Arc Vertical') {
  const before = JSON.stringify(was);
  const start = verticalStarts({
    fitter,
    listSkins: async () => [],
    prefs: () => DEFAULT_PREFS,
    context: () => editContext(facts),
  }).find((each) => each.name === name)!;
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

const clipsOf = (timeline: EditTimeline): VideoClip[] => timeline.video.flatMap((t) => t.clips);
const cardsOf = (timeline: EditTimeline, scene: string): SceneClip[] =>
  clipsOf(timeline).filter(
    (clip): clip is SceneClip => clip.kind === 'scene' && clip.scene === scene,
  );
const find = (timeline: EditTimeline, id: string) =>
  [...timeline.video, ...timeline.audio]
    .flatMap((track): { id: string; start: number }[] => track.clips)
    .find((clip) => clip.id === id);
const span = (timeline: EditTimeline, clip: Parameters<typeof clipEnd>[0]): [number, number] => [
  clip.start,
  clipEnd(clip, timeline.clockRate),
];
function expectSpan([start, end]: [number, number], from: number, to: number, within = 1e-3): void {
  expect(Math.abs(start - from)).toBeLessThanOrEqual(within);
  expect(Math.abs(end - to)).toBeLessThanOrEqual(within);
}
function edited(project: StudioProject, facts: PlayFacts, ...edits: TimelineEdit[]): StudioProject {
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
  const readers = clipsOf(timeline).filter(readsReplay);
  expect(readers.length).toBeGreaterThan(1);
  for (const clip of readers) {
    expect(replayClipOrigin(clip, timeline.clockRate), clip.id).toBeCloseTo(origin, 2);
  }
  const sound = timeline.audio
    .flatMap((track) => track.clips)
    .find((clip) => clip.kind === 'gameplayAudio' && clip.part === 'play')!;
  expect(sound).toMatchObject({ start: play!.start, inPoint: play!.inPoint, fadeInMs: 0 });
}

/** The first frame is the play itself: nothing leads into it, and nothing of the opening is left. */
function expectOpensOnPlay(timeline: EditTimeline, inPoint: number): void {
  const [play] = playfieldClipsOf(timeline);
  expect([play!.start, play!.inPoint]).toEqual([0, inPoint]);
  expectInStep(timeline);
  expect(cardsOf(timeline, 'playerCard')).toEqual([]);
  for (const track of timeline.video) {
    for (const { at } of track.transitions) {
      if (at.edge === 'start') expect(find(timeline, at.clip)!.start, at.clip).toBeGreaterThan(0);
    }
  }
}

const HORIZONTAL = BUILTIN_LAYOUT_PRESETS.filter(
  (preset) => shapeOfLayoutPreset(preset) === 'horizontal',
);

describe.each(HORIZONTAL.map((preset) => [preset.name, preset] as const))(
  'a vertical version of a project in %s',
  (_, preset) => {
    it.each([
      ['a pass', PASSED],
      ['a pass at another speed', DOUBLE_TIME],
      ['a play from after its intro', SKIPPED],
    ])('opens on %s and ends with the results over it', async (_case, facts) => {
      const { timeline } = await vertical(horizontal(facts, preset), facts);
      const { play } = facts;
      expectOpensOnPlay(timeline, play.start);
      const [card, ...others] = cardsOf(timeline, 'beatmapCard');
      expect(others).toEqual([]);
      expectSpan(span(timeline, card!), 0, 2000);
      expect(card!.behind).toBeUndefined();
      expect(card!.styleId).toBe('builtin:beatmapCard.arc-vertical');
      const cards = timeline.video.find((track) => track.clips.some(({ id }) => id === card!.id))!;
      const ways = cards.transitions.filter(({ at }) => at.edge !== 'join' && at.clip === card!.id);
      expect(ways).toMatchObject([{ kind: 'crossDissolve', durationMs: 500, at: { edge: 'end' } }]);
      // No sound but the play's until the results.
      const [results] = cardsOf(timeline, 'results');
      const early = timeline.audio.flatMap((t) => t.clips).filter((c) => c.start < results!.start);
      expect(early.map(({ kind }) => kind)).toEqual(['gameplayAudio']);

      const object = play.end - TAIL * play.clockRate;
      const over = (Math.max(object, facts.decidedAt!) - play.start) / play.clockRate;
      expect(results!.start).toBeGreaterThanOrEqual(over - 1e-3);
      expect(results!.start).toBeLessThan(over + FRAME);
      expect(results).toMatchObject({ finalTag: true, behind: { dim: 0.7, blur: 28 } });
      const end = results!.start + 5000;
      expectSpan(span(timeline, results!), results!.start, end);
      expect(timelineEnd(timeline)).toBeCloseTo(end, 3);
      expect(backgroundsOfCards(timeline).size).toBe(0);
      expect(clipEnd(playfieldClipsOf(timeline)[0]!, timeline.clockRate)).toBeCloseTo(end, 3);
    });

    it('keeps the failure effect between a failed play and its results', async () => {
      const { timeline } = await vertical(horizontal(FAILED, preset), FAILED);
      expectOpensOnPlay(timeline, FAILED.play.start);
      expectSpan(span(timeline, cardsOf(timeline, 'beatmapCard')[0]!), 0, 2000);
      const fail = clipsOf(timeline).find((clip) => clip.kind === 'fail')!;
      expectSpan(span(timeline, fail), 21_000, 22_500);
      const [results] = cardsOf(timeline, 'results');
      expectSpan(span(timeline, results!), 22_500, 27_500, FRAME);
      expect(timelineEnd(timeline)).toBeCloseTo(clipEnd(results!, 1), 3);
      // Nothing is left to show under it but its own background.
      expect(results!.behind).toBeUndefined();
      expect(backgroundsOfCards(timeline).has(results!.id)).toBe(true);
    });
  },
);

describe('what an opening is left as it is for', () => {
  /** The opening, moved into the vertical version whole. */
  const expectKept = ({ timeline }: StudioProject, was: StudioProject): void => {
    expect(playfieldClipsOf(timeline)[0]!.start).toBe(INTRO);
    for (const scene of ['playerCard', 'beatmapCard']) {
      const spans = (of: EditTimeline) => cardsOf(of, scene).map((card) => span(of, card));
      expect(spans(timeline)).toEqual(spans(was.timeline));
    }
    // The end is another matter.
    const [results] = cardsOf(timeline, 'results');
    expect(results!.duration).toBeCloseTo(5000, 3);
  };

  it.each(['text', 'image', 'video'] as const)('keeps a %s before the play', async (type) => {
    const was = edited(horizontal(PASSED), PASSED, { op: 'addElement', type, at: 1000 });
    const mine = clipsOf(was.timeline).find(
      (clip) => clip.kind === 'element' && clip.type === type,
    )!;
    Object.assign(mine, { start: 1000, duration: 3000 });
    const ids = new Set(clipsOf(horizontal(PASSED).timeline).map(({ id }) => id));
    const added = clipsOf(was.timeline).filter(({ id }) => !ids.has(id));
    expect(added).toHaveLength(1);
    const made = await vertical(was, PASSED);
    expectKept(made, was);
    expect(find(made.timeline, added[0]!.id)!.start).toBeCloseTo(added[0]!.start, 3);
  });

  it('keeps a sound of the library before the play', async () => {
    const was = structuredClone(horizontal(PASSED));
    was.timeline.audio.push(audioTrack('voice', [media('hello', 2000, 3000)]));
    const made = await vertical(was, PASSED);
    expectKept(made, was);
    expect(find(made.timeline, 'hello')).toEqual(find(was.timeline, 'hello'));
  });

  it('moves nothing when a track is locked', async () => {
    const was = structuredClone(horizontal(PASSED));
    was.timeline.audio.find((track) => track.id === 'card-music')!.locked = true;
    const { timeline } = await vertical(was, PASSED);
    expect(playfieldClipsOf(timeline)[0]!.start).toBe(INTRO);
    expect(cardsOf(timeline, 'playerCard')).toHaveLength(1);
    expect(timeline.audio.find((t) => t.id === 'card-music')).toEqual(
      was.timeline.audio.find((t) => t.id === 'card-music'),
    );
    expect(cardsOf(timeline, 'results')[0]!.start).toBe(cardsOf(was.timeline, 'results')[0]!.start);
  });
});

describe('cards the horizontal version has otherwise', () => {
  const off = (project: StudioProject, scene: string, ...edits: ('delete' | 'off')[]) => {
    const clips = cardsOf(project.timeline, scene).map(({ id }) => id);
    return edited(
      project,
      PASSED,
      ...edits.map((op): TimelineEdit =>
        op === 'delete'
          ? { op: 'delete', clips, alone: false }
          : { op: 'setEnabled', clips, enabled: false, alone: false },
      ),
    );
  };

  it('puts no beatmap card in when there was none, and still starts with the play', async () => {
    const { timeline } = await vertical(off(horizontal(PASSED), 'beatmapCard', 'delete'), PASSED);
    expectOpensOnPlay(timeline, PASSED.play.start);
    expect(cardsOf(timeline, 'beatmapCard')).toEqual([]);
  });

  it('leaves a beatmap card that is off switched off, at its new place', async () => {
    const { timeline } = await vertical(off(horizontal(PASSED), 'beatmapCard', 'off'), PASSED);
    expectOpensOnPlay(timeline, PASSED.play.start);
    const [card] = cardsOf(timeline, 'beatmapCard');
    expect(card!.disabled).toBe(true);
    expectSpan(span(timeline, card!), 0, 2000);
  });

  it('does not make a card longer than the user did', async () => {
    const wide = horizontal(PASSED);
    const cut = (scene: string, ms: number): TimelineEdit => {
      const [card] = cardsOf(wide.timeline, scene);
      const to = card!.start + ms;
      return { op: 'trim', clips: [card!.id], edge: 'end', to, alone: false };
    };
    const was = edited(wide, PASSED, cut('beatmapCard', 1500), cut('results', 3000));
    const { timeline } = await vertical(was, PASSED);
    expectSpan(span(timeline, cardsOf(timeline, 'beatmapCard')[0]!), 0, 1500, FRAME);
    expect(cardsOf(timeline, 'results')[0]!.duration).toBeCloseTo(3000, 3);
  });

  it('puts no results card in, and leaves one that is off where it is', async () => {
    const none = await vertical(off(horizontal(PASSED), 'results', 'delete'), PASSED);
    expect(cardsOf(none.timeline, 'results')).toEqual([]);
    expect(timelineEnd(none.timeline)).toBeCloseTo(30_000, 3);
    const hidden = await vertical(off(horizontal(PASSED), 'results', 'off'), PASSED);
    expect(cardsOf(hidden.timeline, 'results')[0]).toMatchObject({
      disabled: true,
      duration: 9000,
    });
    expect(timelineEnd(hidden.timeline)).toBeCloseTo(30_000, 3);
  });

  it('leaves a results card the user moved, with its length', async () => {
    const wide = horizontal(PASSED);
    const [card] = cardsOf(wide.timeline, 'results');
    for (const edit of [
      { op: 'endVideoAt', at: 25_000 },
      { op: 'move', clips: [card!.id], delta: 600, alone: false },
    ] as unknown as TimelineEdit[]) {
      const was = edited(wide, PASSED, edit);
      const [from] = cardsOf(was.timeline, 'results');
      expect(from!.start).not.toBe(card!.start);
      const { timeline } = await vertical(was, PASSED);
      const [to] = cardsOf(timeline, 'results');
      expect(to!.start).toBeCloseTo(from!.start - INTRO, 3);
      expect(to!.duration).toBe(from!.duration);
      expect(to!.styleId).toBe('builtin:results.arc-vertical');
    }
  });

  it('takes nothing the user put after the play', async () => {
    const wide = horizontal(PASSED);
    const [results] = cardsOf(wide.timeline, 'results');
    const was = edited(wide, PASSED, {
      op: 'addElement',
      type: 'text',
      at: results!.start + 6000,
    });
    const { timeline } = await vertical(was, PASSED);
    const texts = (of: EditTimeline) =>
      clipsOf(of).filter((clip) => clip.kind === 'element' && clip.type === 'text');
    expect(texts(timeline)).toHaveLength(1);
    expect(clipEnd(texts(timeline)[0]!, 1) - texts(timeline)[0]!.start).toBeCloseTo(
      clipEnd(texts(was.timeline)[0]!, 1) - texts(was.timeline)[0]!.start,
      3,
    );
    expect(cardsOf(timeline, 'results')[0]!.duration).toBe(9000);
  });
});

describe('the rest of a vertical version', () => {
  it('takes the marks along with the play, and holds them in the shorter video', async () => {
    const at = async (inOut: StudioProject['inOut']) =>
      (await vertical({ ...horizontal(PASSED), inOut }, PASSED)).inOut;
    expect(await at({ in: 12_000, out: 30_000 })).toEqual({ in: 2000, out: 20_000 });
    expect(await at({ in: 3000, out: null })).toEqual({ in: 0, out: null });
    expect(await at({ in: null, out: 4000 })).toEqual({ in: null, out: null });
    const { out } = await at({ in: 12_000, out: 48_000 });
    expect(out).toBeCloseTo(33_050, 0);
  });

  it('has the storyboard, switched off, and its sounds as they were', async () => {
    const facts: PlayFacts = { ...PASSED, storyboard: { back: true, front: true, samples: [] } };
    const project = horizontal(facts);
    const drawn = timelineWithStoryboard({
      project,
      prefs: DEFAULT_PREFS,
      rulesBase: LONG_INTRO_RULES,
      context: editContext(facts),
    })!;
    const { timeline } = await vertical({ ...project, timeline: drawn.timeline }, facts);
    const boards = clipsOf(timeline).filter((clip) => clip.kind === 'storyboard');
    expect(boards.map(({ disabled, start }) => [disabled, start])).toEqual([
      [true, 0],
      [true, 0],
    ]);
    expectOpensOnPlay(timeline, facts.play.start);
  });

  it.each([400, 900, 1500, 2600, 4000, 6500])(
    'makes something of a play whose objects last %i ms',
    async (ms) => {
      for (const failed of [false, true]) {
        const start = -500;
        const play = {
          start,
          end: start + ms + TAIL,
          failTime: null as number | null,
          clockRate: 1,
        };
        if (failed) play.failTime = start + Math.max(500, ms);
        const facts: PlayFacts = { ...FACTS, play };
        const { timeline } = await vertical(horizontal(facts), facts);
        const cards = [...cardsOf(timeline, 'beatmapCard'), ...cardsOf(timeline, 'results')];
        expect(cards).toHaveLength(2);
        expect(cards[0]!.duration).toBeGreaterThanOrEqual(1000);
        expect(clipEnd(cards[0]!, 1)).toBeLessThanOrEqual(cards[1]!.start + 1e-3);
        const opens = playfieldClipsOf(timeline)[0]!.start === 0;
        expect(opens).toBe(
          cards[1]!.start >= 1000 && (failed ? play.failTime! - start : ms) >= 1000,
        );
      }
    },
  );
});
