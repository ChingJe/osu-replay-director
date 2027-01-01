// A new video of two plays between its cards: nothing overlaps, and no time is left without a picture.
import { describe, expect, it } from 'vitest';
import { clipEnd, clipPlaces } from '../src/edit/clips.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import type { EditTimeline, SceneClip, SongClip, VideoClip } from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay } from '../src/edit/fit-play.ts';
import { sidesOf } from '../src/edit/plays.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { TimelineRules } from '../src/edit/rules.ts';
import { builtinLayoutPresetById } from '../src/layout-presets/builtin-two-plays-presets.ts';
import { firstLooksOf } from '../src/edit/card-look.ts';
import { LOOK_IDS, themeIdOfLook } from '../src/theme/looks.ts';
import { facts } from './edit-fixtures.ts';
import { CTX, ok } from './edit-ops-fixtures.ts';
import { newVideo, twoPlays } from './two-plays-fixtures.ts';

const cardsOfTwo = (id = 'arc-of-two') =>
  firstLooksOf(builtinLayoutPresetById(`builtin:${id}`)!.parts.scenes);

const problemOf = (timeline: EditTimeline) =>
  editTimelineProblem(timeline, { looks: 'stored', assets: [], severalPlays: true });

const LONG = facts({ start: 1000, end: 61_000 });
const SHORT = facts({ start: 2500, end: 47_000 });
const fails = (at: number) => facts({ start: 1000, end: at, failTime: at });

const clipOf = <C extends VideoClip | SongClip>(timeline: EditTimeline, id: string): C =>
  clipPlaces(timeline).get(id)!.clip as unknown as C;
const spanOf = (timeline: EditTimeline, id: string): [number, number] => {
  const clip = clipOf<VideoClip>(timeline, id);
  return [clip.start, clipEnd(clip, timeline.clockRate)];
};
const transitionsOf = (timeline: EditTimeline, id: string): string[] =>
  timeline.video.flatMap(({ transitions }) =>
    transitions.flatMap(({ at, kind, durationMs }) =>
      at.edge !== 'join' && at.clip === id ? [`${at.edge} ${kind} ${durationMs}`] : [],
    ),
  );
const rulesWith = (change: Partial<TimelineRules>): TimelineRules => ({
  ...DEFAULT_TIMELINE_RULES,
  ...change,
});

describe('a new video of two plays with its cards', () => {
  const video = newVideo(LONG, SHORT, { cards: cardsOfTwo(), left: 2 });

  it('opens with a card, shows both plays, and ends with their results', () => {
    expect(problemOf(video)).toBeNull();
    expect(spanOf(video, 'beatmap-card')).toEqual([0, 3000]);
    expect(spanOf(video, 'playfield-1')).toEqual([3000, 63_000]);
    expect(spanOf(video, 'playfield-2')).toEqual([4500, 49_000]);
    expect(spanOf(video, 'comparison-clip')).toEqual([3000, 63_000]);
    expect(spanOf(video, 'results')).toEqual([63_000, 72_000]);
    for (const id of ['beatmap-card', 'results']) {
      const card = clipOf<SceneClip>(video, id);
      expect(card.styleId).toBe(`builtin:${card.scene}.arc-pair`);
      expect(sidesOf(card)).toEqual([2, 1]);
    }
  });

  it('has a background under every moment, which changes with the cards', () => {
    const { clips, transitions } = video.video.find(({ id }) => id === 'background')!;
    expect(clips.map((clip) => [clip.id, clip.start, clipEnd(clip, 1)])).toEqual([
      ['background-beatmap-card', 0, 3000],
      ['background-gameplay', 3000, 63_000],
      ['background-results', 63_000, 72_000],
    ]);
    expect(transitions.map(({ at }) => at.edge)).toEqual(['join', 'join']);
  });

  it('joins the cards and the plays as a video of one does', () => {
    expect(transitionsOf(video, 'beatmap-card')).toEqual([
      'start dipToBlack 500',
      'end crossDissolve 500',
    ]);
    expect(transitionsOf(video, 'results')).toEqual([
      'start crossDissolve 500',
      'end dipToBlack 1000',
    ]);
    expect(transitionsOf(video, 'playfield-1')).toEqual([
      'start crossDissolve 500',
      'end crossDissolve 500',
    ]);
    expect(transitionsOf(video, 'playfield-2')).toEqual([]);
    expect(transitionsOf(video, 'comparison-clip')).toHaveLength(2);
    expect(clipOf<SongClip>(video, 'gameplay-audio-1')).toMatchObject({
      start: 3000,
      fadeInMs: 500,
    });
  });

  it('plays the song on under the results, and the preview under the opening when asked', () => {
    const song = clipOf<SongClip>(video, 'results-music');
    expect(song).toMatchObject({ start: 63_000, duration: 9000, inPoint: 61_000, speed: 'play' });
    expect(clipPlaces(video).has('beatmap-card-music')).toBe(false);
    const { intro } = DEFAULT_TIMELINE_RULES;
    const heard = newVideo(LONG, SHORT, {
      cards: cardsOfTwo(),
      rules: rulesWith({ intro: { ...intro, music: 'preview' } }),
    });
    expect(clipOf<SongClip>(heard, 'beatmap-card-music')).toMatchObject({
      start: 0,
      duration: 3000,
      fadeInMs: 500,
      fadeOutMs: 500,
    });
    expect(heard.links).toContainEqual(
      expect.objectContaining({
        clips: expect.arrayContaining(['beatmap-card', 'beatmap-card-music']) as unknown,
      }),
    );
  });

  it('shows the results after the last failure effect, without the song', () => {
    const late = newVideo(fails(40_000), fails(50_000), { cards: cardsOfTwo() });
    expect(spanOf(late, 'fail-2')).toEqual([52_000, 53_500]);
    expect(spanOf(late, 'results')).toEqual([53_500, 62_500]);
    expect(clipPlaces(late).has('results-music')).toBe(false);
    expect(transitionsOf(late, 'playfield-2')).toEqual(['start crossDissolve 500']);
    const early = newVideo(LONG, fails(30_000), { cards: cardsOfTwo() });
    expect(spanOf(early, 'results')).toEqual([63_000, 72_000]);
    expect(clipOf<SongClip>(early, 'results-music').inPoint).toBe(61_000);
  });

  it('leaves out a card the rules have switched off', () => {
    const { intro, outro } = DEFAULT_TIMELINE_RULES;
    const bare = newVideo(LONG, SHORT, {
      cards: cardsOfTwo(),
      rules: rulesWith({
        intro: { ...intro, beatmapCard: { enabled: false, duration: 3000 } },
        outro: { ...outro, results: { enabled: false, duration: 9000 } },
      }),
    });
    expect(bare).toEqual(newVideo(LONG, SHORT, { left: 1 }));
  });

  it.each(LOOK_IDS)('has cards for two plays in the look %s, in both shapes', (look) => {
    for (const shape of ['horizontal', 'vertical'] as const) {
      const ending = shape === 'vertical' ? '-vertical' : '';
      const made = newVideo(LONG, SHORT, {
        look,
        shape,
        cards: cardsOfTwo(`${look}-of-two${ending}`),
      });
      expect(problemOf(made)).toBeNull();
      for (const id of ['beatmap-card', 'results']) {
        const { styleId, theme } = clipOf<SceneClip>(made, id);
        expect(styleId).toMatch(shape === 'vertical' ? /-pair-vertical$/u : /-pair$/u);
        expect(theme.baseId).toBe(themeIdOfLook(look));
      }
      expect(spanOf(made, 'results')[0]).toBe(63_000);
    }
  });
});

describe('the cards of a video of two plays', () => {
  const PLAYS = twoPlays(LONG, fails(50_000));
  const CONTEXT = { ...CTX, facts: PLAYS };
  const made = (input = {}) => newVideo(LONG, fails(50_000), { cards: cardsOfTwo(), ...input });

  /** The stretches of the video without a background, ms. */
  const blanks = (timeline: EditTimeline): string[] => {
    const found: string[] = [];
    let until = 0;
    for (const clip of timeline.video.find(({ id }) => id === 'background')!.clips) {
      if (clip.start > until + 0.01) found.push(`${until}-${clip.start}`);
      until = Math.max(until, clipEnd(clip, timeline.clockRate));
    }
    return found;
  };
  const startsAfterPlays = (timeline: EditTimeline): void => {
    const ends = timeline.video
      .flatMap(({ clips }) => clips)
      .filter(({ kind }) => kind === 'playfield' || kind === 'fail')
      .map((clip) => clipEnd(clip, timeline.clockRate));
    expect(clipOf<SceneClip>(timeline, 'results').start).toBeCloseTo(Math.max(...ends), 6);
    expect(blanks(timeline)).toEqual([]);
    expect(problemOf(timeline)).toBeNull();
  };

  it.each(['horizontal', 'vertical'] as const)(
    'end a %s video earlier with "End here"',
    (shape) => {
      const ended = ok(made({ shape }), { op: 'endVideoAt', at: 30_000 }, CONTEXT);
      startsAfterPlays(ended.timeline);
      expect(clipOf<SceneClip>(ended.timeline, 'results').start).toBe(30_000);
    },
  );

  it.each(['horizontal', 'vertical'] as const)(
    'begin a %s video later with "Start here"',
    (shape) => {
      const begun = ok(made({ shape }), { op: 'startVideoAt', at: 20_000 }, CONTEXT);
      expect(spanOf(begun.timeline, 'beatmap-card')).toEqual([0, 3000]);
      expect(spanOf(begun.timeline, 'playfield-1')).toEqual([3000, 46_000]);
      startsAfterPlays(begun.timeline);
    },
  );

  it('change sides with everything else, and stay where they are', () => {
    const video = made();
    const swapped = ok(video, { op: 'swapSides' }, CONTEXT).timeline;
    for (const id of ['beatmap-card', 'results']) {
      expect(sidesOf(clipOf<SceneClip>(video, id))).toEqual([1, 2]);
      expect(sidesOf(clipOf<SceneClip>(swapped, id))).toEqual([2, 1]);
      expect(spanOf(swapped, id)).toEqual(spanOf(video, id));
    }
    startsAfterPlays(swapped);
  });

  it('stay around the plays when those are fitted to other ranges', () => {
    for (const end of [40_000, 75_000]) {
      const fitted = fitTimelineToPlay(made(), twoPlays(facts({ start: 0, end }), fails(38_000)));
      startsAfterPlays(fitted);
      expect(spanOf(fitted, 'beatmap-card')).toEqual([0, 3000]);
    }
  });
});
