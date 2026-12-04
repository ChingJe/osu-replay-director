// The background clip: the beatmap's picture under each scene of a new time line, its checks, its
// layer in the frame plan, how the edits treat it, and how it follows the scenes when they move.
import { DEFAULT_PLAYFIELD_SEED } from '../src/edit/playfield-look.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { describe, expect, it } from 'vitest';
import { applyTimelineRules } from '../src/edit/apply-rules.ts';
import { buildEditTimeline, DEFAULT_BACKGROUNDS } from '../src/edit/build-timeline.ts';
import type { BackgroundLook } from '../src/edit/build-timeline.ts';
import { cardClipsOf, orderedCardsOf } from '../src/edit/card-look.ts';
import { builtinSceneChoices } from '../src/scenes/scene-styles.ts';
import type { SceneKind } from '../src/scene-kinds.ts';
import type { SceneChoice } from '../src/scenes/scene-styles.ts';
import { checkEditTimeline } from '../src/edit/check-edit-timeline.ts';
import { clipEnd } from '../src/edit/clips.ts';
import type { BackgroundClip, EditTimeline } from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay } from '../src/edit/fit-play.ts';
import { applyLayoutPresetScenes } from '../src/edit/preset-scenes-apply.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { TimelineRules } from '../src/edit/rules.ts';
import { firstProblem } from '../src/field-checks.ts';
import {
  background,
  FACTS,
  facts,
  gameplay,
  scene,
  timeline,
  videoTrack,
} from './edit-fixtures.ts';
import { input, kinds, layersAt, ofKind } from './edit-plan-fixtures.ts';
import { ok, refused } from './edit-ops-fixtures.ts';

function rules(change: (rules: TimelineRules) => void = () => {}): TimelineRules {
  const copy = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
  change(copy);
  return copy;
}

function build(extra: Partial<Parameters<typeof buildEditTimeline>[0]> = {}): EditTimeline {
  return buildEditTimeline({
    cards: builtinSceneChoices(),
    rules: rules(),
    tracks: DEFAULT_PRESET_TRACKS,
    facts: FACTS,
    ...extra,
  });
}

const backgroundTrack = (value: EditTimeline) =>
  value.video.find((track) => track.id === 'background')!;
const span = (clip: BackgroundClip) => [clip.id, clip.start, clip.start + clip.duration];

describe('buildEditTimeline: the background track', () => {
  it('is the lowest track, with a clip under each scene, ending where the scene ends', () => {
    const value = build();
    expect(value.video[0]!.id).toBe('background');
    expect(backgroundTrack(value).name).toBe('Background');
    const clips = backgroundTrack(value).clips as BackgroundClip[];
    expect(clips.map(span)).toEqual([
      ['background-player-card', 0, 5000],
      ['background-beatmap-card', 5000, 10_000],
      ['background-gameplay', 10_000, 70_000],
      ['background-results', 70_000, 79_000],
    ]);
  });

  it('draws the gameplay background to the end of the failure effect', () => {
    const value = build({ facts: facts({ end: 31_000, failTime: 31_000 }) });
    const clips = backgroundTrack(value).clips as BackgroundClip[];
    // 30 s of play from 10 s, then the 1.5 s failure effect, then the results.
    expect(clips.map(span)).toEqual([
      ['background-player-card', 0, 5000],
      ['background-beatmap-card', 5000, 10_000],
      ['background-gameplay', 10_000, 41_500],
      ['background-results', 41_500, 50_500],
    ]);
  });

  it('leaves out the clip of a card that is off, and moves the rest up', () => {
    const value = build({
      rules: rules((r) => {
        r.intro.playerCard.enabled = false;
        r.outro.results.enabled = false;
      }),
    });
    const clips = backgroundTrack(value).clips as BackgroundClip[];
    expect(clips.map(span)).toEqual([
      ['background-beatmap-card', 0, 5000],
      ['background-gameplay', 5000, 65_000],
    ]);
  });

  it('starts each clip with the dimming and blur it is given, the default ones otherwise', () => {
    const plain = backgroundTrack(build()).clips as BackgroundClip[];
    expect(plain.map((clip) => [clip.dim, clip.blur])).toEqual([
      [0.7, 28],
      [0.7, 28],
      [0.7, 0],
      [0.7, 28],
    ]);
    const given = backgroundTrack(
      build({
        backgrounds: {
          gameplay: { dim: 0.4, blur: 0, colour: null },
          cards: {
            playerCard: { dim: 0.1, blur: 10, colour: '#112233' },
            beatmapCard: { dim: 0.2, blur: 20, colour: '#223344' },
            results: { dim: 0.3, blur: 30, colour: '#334455' },
          },
        },
      }),
    ).clips as BackgroundClip[];
    expect(given.map((clip) => [clip.dim, clip.blur])).toEqual([
      [0.1, 10],
      [0.2, 20],
      [0.4, 0],
      [0.3, 30],
    ]);
    // The cards take their colour for a beatmap without a picture from their templates; the play
    // draws none.
    expect(given.map((clip) => clip.colour)).toEqual(['#112233', '#223344', null, '#334455']);
    expect(plain.map((clip) => clip.colour)).toEqual(['#0c1220', '#0c1220', null, '#0c1220']);
  });

  it('passes its own check, with no overlap and no gap between the clips', () => {
    for (const play of [FACTS, facts({ end: 31_000, failTime: 31_000 })]) {
      const value = build({ facts: play });
      expect(
        firstProblem(() => checkEditTimeline(value, 'timeline', { looks: 'stored', assets: [] })),
      ).toBeNull();
      const clips = backgroundTrack(value).clips;
      clips.slice(1).forEach((clip, index) => {
        expect(clip.start).toBeCloseTo(clipEnd(clips[index]!, 1), 9);
      });
    }
  });
});

describe('the check of a background clip', () => {
  const problem = (change: (clip: Record<string, unknown>) => void) => {
    const value = timeline({
      video: [videoTrack('background', [background('b', 0, 5000)])],
    }) as unknown as EditTimeline;
    change(value.video[0]!.clips[0] as unknown as Record<string, unknown>);
    return firstProblem(() =>
      checkEditTimeline(value, 'timeline', { looks: 'stored', assets: [] }),
    );
  };

  it('takes a dimming from 0 to 1 and a blur from 0 to 100', () => {
    expect(problem(() => {})).toBeNull();
    expect(problem((c) => (c.dim = 0))).toBeNull();
    expect(problem((c) => (c.dim = 1))).toBeNull();
    expect(problem((c) => (c.blur = 100))).toBeNull();
    expect(problem((c) => (c.dim = 1.01))).toMatch(/dim must be a number from 0 to 1/);
    expect(problem((c) => (c.dim = -0.1))).toMatch(/dim/);
    expect(problem((c) => (c.blur = 101))).toMatch(/blur must be a number from 0 to 100/);
    expect(problem((c) => (c.blur = Number.NaN))).toMatch(/blur/);
  });

  it('takes a colour as #rrggbb, or null for none', () => {
    expect(problem((c) => (c.colour = '#0c1220'))).toBeNull();
    expect(problem((c) => (c.colour = null))).toBeNull();
    expect(problem((c) => (c.colour = 'red'))).toMatch(/colour/);
    expect(problem((c) => delete c.colour)).toMatch(/colour must be present/);
  });

  it('wants exactly its own fields', () => {
    expect(problem((c) => delete c.dim)).toMatch(/dim must be present/);
    expect(problem((c) => delete c.blur)).toMatch(/blur must be present/);
    expect(problem((c) => (c.inPoint = 0))).toMatch(/must be an object with the fields/);
    expect(problem((c) => (c.duration = 99))).toMatch(/duration/);
  });
});

describe('framePlanAt: the background layer', () => {
  const value = input(
    timeline({
      video: [
        videoTrack('background', [
          background('b1', 0, 3000, { dim: 0.5, blur: 12, colour: '#0c1220' }),
          background('b2', 3000, 3000, { dim: 0.9 }),
        ]),
        videoTrack('main', [scene('card', 0, 3000), gameplay('g', 3000, 1000, 4000)]),
      ],
    }),
  );

  it('draws the clip at the time with its dimming and blur, under the other tracks', () => {
    const early = layersAt(value, 1000);
    expect(kinds(early)).toEqual(['background', 'scene']);
    expect(ofKind(early, 'background')[0]).toMatchObject({
      clipId: 'b1',
      track: 0,
      dim: 0.5,
      blur: 12,
      colour: '#0c1220',
    });
    const late = layersAt(value, 4000);
    expect(kinds(late)).toEqual(['background', 'play']);
    expect(ofKind(late, 'background')[0]).toMatchObject({ clipId: 'b2', dim: 0.9, blur: 0 });
  });

  it('is not drawn where there is no clip, nor from a disabled clip or a disabled track', () => {
    expect(kinds(layersAt(value, 7000))).toEqual([]);
    const off = structuredClone(value);
    off.timeline.video[0]!.clips[0]!.disabled = true;
    expect(kinds(layersAt(off, 1000))).toEqual(['scene']);
    const hidden = structuredClone(value);
    hidden.timeline.video[0]!.disabled = true;
    expect(kinds(layersAt(hidden, 1000))).toEqual(['scene']);
  });

  it('puts the clip’s fades in its opacity', () => {
    const faded = structuredClone(value);
    faded.timeline.video[0]!.clips[0]!.fadeInMs = 1000;
    expect(ofKind(layersAt(faded, 500), 'background')[0]!.placement.opacity).toBe(0.5);
    expect(ofKind(layersAt(faded, 2000), 'background')[0]!.placement.opacity).toBe(1);
  });
});

describe('editing a background clip', () => {
  const base = (): EditTimeline =>
    timeline({
      video: [
        videoTrack('background', [
          background('b1', 0, 6000, { dim: 0.5, blur: 12 }),
          background('b2', 6000, 4000),
        ]),
      ],
    });

  it('splits it in two that share its dimming and blur', () => {
    const result = ok(base(), { op: 'split', clips: ['b1'], at: 2000, alone: false });
    const clips = result.timeline.video[0]!.clips as BackgroundClip[];
    expect(clips.map(span).slice(0, 2)).toEqual([
      ['b1', 0, 2000],
      [clips[1]!.id, 2000, 6000],
    ]);
    expect(clips.slice(0, 2).map((clip) => [clip.dim, clip.blur])).toEqual([
      [0.5, 12],
      [0.5, 12],
    ]);
  });

  it('trims either end and sets the length by a trim', () => {
    const start = ok(base(), {
      op: 'trim',
      clips: ['b2'],
      edge: 'start',
      to: 7000,
      alone: false,
    });
    expect(span(start.timeline.video[0]!.clips[1] as BackgroundClip)).toEqual(['b2', 7000, 10_000]);
    const end = ok(base(), {
      op: 'trim',
      clips: ['b1'],
      edge: 'end',
      to: 4000,
      alone: false,
    });
    expect(span(end.timeline.video[0]!.clips[0] as BackgroundClip)).toEqual(['b1', 0, 4000]);
  });

  it('sets its dimming and blur, within their limits, as one step', () => {
    const dimmed = ok(base(), {
      op: 'setClip',
      clip: 'b1',
      patch: { dim: 0.25, blur: 40 },
      alone: false,
    });
    expect((dimmed.timeline.video[0]!.clips[0] as BackgroundClip).dim).toBe(0.25);
    expect((dimmed.timeline.video[0]!.clips[0] as BackgroundClip).blur).toBe(40);
    expect(dimmed.label).toBe('Set dimming, blur of ‘Background’');
    expect(
      refused(base(), { op: 'setClip', clip: 'b1', patch: { dim: 1.5 }, alone: false }),
    ).toMatch(/Not a valid dimming/);
    expect(
      refused(base(), { op: 'setClip', clip: 'b1', patch: { blur: -1 }, alone: false }),
    ).toMatch(/Not a valid blur/);
  });

  it('refuses a dimming on any other clip', () => {
    const cards = timeline({ video: [videoTrack('main', [scene('c', 0, 3000)])] });
    expect(refused(cards, { op: 'setClip', clip: 'c', patch: { dim: 0.2 }, alone: false })).toMatch(
      /is not a background clip, so it has no dimming/,
    );
  });

  it('can be added to a video track, and deleted', () => {
    const { id: _id, ...clip } = background('x', 1000, 2000);
    const added = ok(timeline({ video: [videoTrack('v', [])] }), {
      op: 'addClip',
      track: 'v',
      clip,
    });
    expect(added.timeline.video[0]!.clips.map((entry) => entry.kind)).toEqual(['background']);
    expect(added.label).toBe('Add Background');
    const gone = ok(base(), { op: 'delete', clips: ['b2'], alone: false });
    expect(gone.timeline.video[0]!.clips.map((entry) => entry.id)).toEqual(['b1']);
  });
});

describe('the background follows its scenes', () => {
  const ctx = {
    facts: FACTS,
    frameMs: 1000 / 60,
    styles: BUILTIN_STYLES,
    boxOnStyleChange: () => 'keep' as const,
    keepsAspect: () => false,
    fallbackTheme: CLASSIC_THEME,
    fallbackSkin: DEFAULT_PLAYFIELD_SEED,
    mediaLengths: new Map(),
    resolvedRects: new Map(),
  };

  it('is moved by a different card length when the rules are applied', () => {
    const value = build();
    const short = rules((r) => {
      r.intro.playerCard.duration = 3000;
      r.outro.results.duration = 4000;
    });
    const result = applyTimelineRules(value, short, ctx);
    if (!result.ok) throw new Error(result.reason);
    const clips = backgroundTrack(result.timeline).clips as BackgroundClip[];
    expect(clips.map(span)).toEqual([
      ['background-player-card', 0, 3000],
      ['background-beatmap-card', 3000, 8000],
      ['background-gameplay', 8000, 68_000],
      ['background-results', 68_000, 72_000],
    ]);
  });

  it('is moved with a failure effect that is made longer', () => {
    const failing = build({ facts: facts({ end: 31_000, failTime: 31_000 }) });
    const longer = rules((r) => {
      r.failure.effectMs = 2500;
    });
    const result = applyTimelineRules(failing, longer, ctx);
    if (!result.ok) throw new Error(result.reason);
    const clips = backgroundTrack(result.timeline).clips as BackgroundClip[];
    expect(clips.map(span).slice(2)).toEqual([
      ['background-gameplay', 10_000, 42_500],
      ['background-results', 42_500, 51_500],
    ]);
  });

  it('is stretched with the play when its rate changes', () => {
    const value = build();
    const fitted = fitTimelineToPlay(value, facts({ clockRate: 1.5 }));
    const clips = backgroundTrack(fitted).clips as BackgroundClip[];
    // 60 s of play at 1.5 last 40 s: the gameplay's picture and the results after it follow.
    expect(clips.map(span)).toEqual([
      ['background-player-card', 0, 5000],
      ['background-beatmap-card', 5000, 10_000],
      ['background-gameplay', 10_000, 50_000],
      ['background-results', 50_000, 59_000],
    ]);
  });

  it('keeps the background of the scenes before the play when the play starts later', () => {
    const value = build();
    const fitted = fitTimelineToPlay(value, facts({ start: 4000 }));
    const clips = backgroundTrack(fitted).clips as BackgroundClip[];
    // The play is 3 s shorter at its start: the gameplay's picture is, and the results move up.
    expect(clips.map(span)).toEqual([
      ['background-player-card', 0, 5000],
      ['background-beatmap-card', 5000, 10_000],
      ['background-gameplay', 10_000, 67_000],
      ['background-results', 67_000, 76_000],
    ]);
  });
});

const cardsTrack = (value: EditTimeline) => value.video.find((track) => track.id === 'cards')!;

describe('applyLayoutPresetScenes', () => {
  // The background a style starts with, by style: the test's own table, as the application's comes
  // from the style's definition.
  const backgrounds: Record<string, BackgroundLook> = {
    'builtin:playerCard.arc': { dim: 0.1, blur: 10, colour: '#111111' },
    'builtin:beatmapCard.arc': { dim: 0.2, blur: 20, colour: '#222222' },
    'builtin:results.arc': { dim: 0.3, blur: 30, colour: '#333333' },
    'builtin:results.block': { dim: 0.4, blur: 40, colour: '#444444' },
    'builtin:results.hairline': { dim: 0.5, blur: 50, colour: '#555555' },
  };
  const backgroundOf = (_scene: SceneKind, choice: Readonly<SceneChoice>): BackgroundLook =>
    backgrounds[choice.styleId]!;
  // The look of each card of a kind, in order (one each here); `scenes` is the first of each.
  const BLOCK_X = {
    styleId: 'builtin:results.block',
    options: { accent: 'x' },
    theme: CLASSIC_THEME,
  };
  const looks = {
    playerCard: [builtinSceneChoices().playerCard],
    beatmapCard: [builtinSceneChoices().beatmapCard],
    results: [BLOCK_X],
  };
  const scenes = { ...builtinSceneChoices(), results: BLOCK_X };

  it('puts the look of each kind on its cards and the background of that style under them', () => {
    const before = build();
    const after = applyLayoutPresetScenes(before, looks, backgroundOf);
    const clips = backgroundTrack(after).clips as BackgroundClip[];
    expect(clips.map((clip) => [clip.id, clip.dim, clip.blur, clip.colour])).toEqual([
      ['background-player-card', 0.1, 10, '#111111'],
      ['background-beatmap-card', 0.2, 20, '#222222'],
      ['background-gameplay', 0.7, 0, null],
      ['background-results', 0.4, 40, '#444444'],
    ]);
    expect(cardClipsOf(after).map((card) => [card.id, card.styleId, card.options])).toEqual([
      ['player-card', 'builtin:playerCard.arc', scenes.playerCard.options],
      ['beatmap-card', 'builtin:beatmapCard.arc', scenes.beatmapCard.options],
      ['results', 'builtin:results.block', { accent: 'x' }],
    ]);
    // The timeline given is as it was.
    expect(cardClipsOf(before).map((card) => card.styleId)).toEqual([
      'builtin:playerCard.arc',
      'builtin:beatmapCard.arc',
      'builtin:results.arc',
    ]);
    expect(backgroundTrack(before).clips.map((clip) => (clip as BackgroundClip).dim)).toEqual([
      0.7, 0.7, 0.7, 0.7,
    ]);
  });

  it('restyles every card of a kind, a disabled one too, and keeps their times and places', () => {
    const before = build();
    const results = cardClipsOf(before).find((card) => card.scene === 'results')!;
    const second = { ...structuredClone(results), id: 'results-2', start: 200_000, disabled: true };
    second.transform.opacity.value = 0.5;
    second.name = 'Second';
    second.options = { accent: 'own' };
    cardsTrack(before).clips.push(second);
    const after = applyLayoutPresetScenes(before, looks, backgroundOf);
    const twin = cardClipsOf(after).find((card) => card.id === 'results-2')!;
    expect(twin).toEqual({
      ...second,
      styleId: 'builtin:results.block',
      options: { accent: 'x' },
    });
    // Each card has its own options, not one object.
    const [first] = cardClipsOf(after).filter((card) => card.scene === 'results');
    expect(first!.options).not.toBe(twin.options);
    // `second` has no background clip of its own and nothing else is touched for it.
    expect(backgroundTrack(after).clips).toHaveLength(4);
  });

  it('gives the n-th card of a kind the n-th look and the cards past the last the last look', () => {
    const before = build();
    const results = cardClipsOf(before).find((card) => card.scene === 'results')!;
    for (const [id, start] of [
      ['results-2', 200_000],
      ['results-3', 300_000],
    ] as const) {
      cardsTrack(before).clips.push({ ...structuredClone(results), id, start });
    }
    const arc = { styleId: 'builtin:results.arc', options: {}, theme: CLASSIC_THEME };
    const hair = { styleId: 'builtin:results.hairline', options: {}, theme: CLASSIC_THEME };
    const styleIds = (value: EditTimeline) =>
      orderedCardsOf(value, 'results').map((card) => card.styleId);
    // Three cards, two looks: the last look is repeated.
    expect(
      styleIds(applyLayoutPresetScenes(before, { ...looks, results: [arc, hair] }, backgroundOf)),
    ).toEqual(['builtin:results.arc', 'builtin:results.hairline', 'builtin:results.hairline']);
    // Fewer cards than looks: the first looks are used, in order.
    expect(
      styleIds(
        applyLayoutPresetScenes(
          before,
          { ...looks, results: [hair, arc, BLOCK_X, arc] },
          backgroundOf,
        ),
      ),
    ).toEqual(['builtin:results.hairline', 'builtin:results.arc', 'builtin:results.block']);
    // By the order of the cards, whatever order they are listed in.
    const moved = structuredClone(before);
    cardClipsOf(moved).find((card) => card.id === 'results-3')!.start = 10_000;
    const out = applyLayoutPresetScenes(
      moved,
      { ...looks, results: [arc, hair, BLOCK_X] },
      backgroundOf,
    );
    expect(orderedCardsOf(out, 'results').map((card) => [card.id, card.styleId])).toEqual([
      ['results-3', 'builtin:results.arc'],
      ['results', 'builtin:results.hairline'],
      ['results-2', 'builtin:results.block'],
    ]);
  });

  it('is the same as building from the look', () => {
    const built = build({
      cards: scenes,
      backgrounds: {
        ...DEFAULT_BACKGROUNDS,
        cards: {
          playerCard: backgrounds['builtin:playerCard.arc']!,
          beatmapCard: backgrounds['builtin:beatmapCard.arc']!,
          results: backgrounds['builtin:results.block']!,
        },
      },
    });
    expect(applyLayoutPresetScenes(build(), looks, backgroundOf)).toEqual(built);
  });
});
