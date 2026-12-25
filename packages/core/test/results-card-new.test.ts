// A results card made new shows the replay. After the play it looks and costs what one showing the
// result does.
import { onePlay } from '../src/edit/plays.ts';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { buildEditTimeline, DEFAULT_BACKGROUNDS } from '../src/edit/build-timeline.ts';
import { checkEditTimeline } from '../src/edit/check-edit-timeline.ts';
import { timelineEnd } from '../src/edit/clips.ts';
import type { EditTimeline, SceneClip } from '../src/edit/edit-timeline.ts';
import type { PlanInput } from '../src/edit/frame-plan.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import { buildFramePlan } from '../src/edit/plan/build.ts';
import { FramePlanner } from '../src/edit/plan/planner.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import { followPlayOnResults } from '../src/edit/replay.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { TimelineRules } from '../src/edit/rules.ts';
import { firstProblem } from '../src/field-checks.ts';
import {
  element,
  facts,
  gameplay,
  scene,
  timeline,
  transition,
  videoTrack,
} from './edit-fixtures.ts';
import { clipOf, CTX } from './edit-ops-fixtures.ts';

const DECIDED = 59_000;
const PASSED = facts({}, { decidedAt: DECIDED });
const PLAYS: readonly [string, PlayFacts][] = [
  ['a pass', PASSED],
  ['a pass whose judgements are not known', facts({})],
  ['a failed play', facts({ failTime: 40_000 }, { decidedAt: 40_000 })],
  ['a result later than the end', facts({ failTime: 40_000 }, { decidedAt: 40_400 })],
  ['DT', facts({ clockRate: 1.5 }, { decidedAt: DECIDED })],
  ['HT', facts({ clockRate: 0.75 }, { decidedAt: DECIDED })],
  ['a custom rate', facts({ start: 1234.567, clockRate: 1.15 }, { decidedAt: DECIDED })],
];

const build = (play: PlayFacts, rules: Readonly<TimelineRules>): EditTimeline =>
  buildEditTimeline({
    cards: builtinSceneChoices(),
    rules,
    tracks: DEFAULT_PRESET_TRACKS,
    facts: play,
  });

const resultsOf = (value: EditTimeline): SceneClip =>
  value.video
    .flatMap((track) => track.clips)
    .find((clip): clip is SceneClip => clip.kind === 'scene' && clip.scene === 'results')!;

const endOfPlay = (play: PlayFacts): number =>
  Math.min(play.play.end, play.play.failTime ?? play.play.end);

/** `value` with the results cards showing the result, as cards of before did. */
function asResult(value: EditTimeline): EditTimeline {
  const copy = structuredClone(value);
  delete resultsOf(copy).replay;
  return copy;
}

const input = (value: EditTimeline, play: PlayFacts): PlanInput => ({
  timeline: value,
  facts: onePlay(play),
  frameMs: 1000 / 60,
  offline: new Map(),
  resolvedRects: new Map(),
});

/**
 * Every frame of `value` is planned and gone through as if its card showed the result, at the
 * frame's own time and at those of motion blur's subframes.
 */
function expectSameAsResult(value: EditTimeline, play: PlayFacts): void {
  const [mine, result] = [value, asResult(value)].map((each) => input(each, play));
  const planners = [new FramePlanner(mine!), new FramePlanner(result!)];
  const frames = Math.ceil(timelineEnd(value) / mine!.frameMs);
  const differs: number[] = [];
  for (let frame = 0; frame < frames; frame++) {
    const at = frame * mine!.frameMs;
    for (const time of [at - 8, at, at + 8]) {
      const [a, b] = [mine!, result!].map((each, n) =>
        JSON.stringify([
          buildFramePlan(each, time, at),
          planners[n]!.advance(planners[n]!.select(at), time),
        ]),
      );
      if (a !== b) differs.push(time);
    }
  }
  expect(differs.slice(0, 5)).toEqual([]);
}

describe('the results card of a new project', () => {
  it.each(PLAYS)('reads the replay from the end of the play: %s', (_, play) => {
    for (const rules of [DEFAULT_TIMELINE_RULES, LONG_INTRO_RULES]) {
      const built = build(play, rules);
      expect(resultsOf(built).replay).toEqual({ inPoint: endOfPlay(play) });
      expect(resultsOf(built).finalTag).toBeUndefined();
    }
  });

  it.each(PLAYS)('draws and costs what one showing the result does: %s', (_, play) => {
    expectSameAsResult(build(play, DEFAULT_TIMELINE_RULES), play);
  });

  it.each(PLAYS)('also where it dissolves out of the card before it: %s', (_, play) => {
    const built = build(play, DEFAULT_TIMELINE_RULES);
    const track = built.video.find(({ clips }) => clips.includes(resultsOf(built)))!;
    const card = resultsOf(built);
    const before = scene('before', card.start - 2000, 2000);
    track.clips = [...track.clips.filter((clip) => clip.start < before.start - 2000), before, card];
    track.transitions = [
      transition('into', 'crossDissolve', 1000, {
        edge: 'join',
        left: 'before',
        right: card.id,
        align: 'center',
      }),
    ];
    expectSameAsResult(built, play);
  });
});

describe('the results card of a new version', () => {
  it('keeps the replay the user set', () => {
    const built = build(PASSED, DEFAULT_TIMELINE_RULES);
    resultsOf(built).replay = { inPoint: 1234 };
    followPlayOnResults(built);
    expect(resultsOf(built).replay).toEqual({ inPoint: 1234 });
  });
});

describe('a results card put in from Media', () => {
  const put = (at: number) => {
    const bare = build(PASSED, {
      ...DEFAULT_TIMELINE_RULES,
      outro: { ...DEFAULT_TIMELINE_RULES.outro, results: { enabled: false, duration: 5000 } },
    });
    const made = applyEdit(
      bare,
      {
        op: 'placeMedia',
        item: { kind: 'project', item: 'results' },
        at,
        track: null,
        params: {
          cards: builtinSceneChoices(),
          rules: DEFAULT_TIMELINE_RULES,
          gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
        },
      },
      { ...CTX, facts: onePlay(PASSED) },
    );
    if (!made.ok) throw new Error(made.reason);
    const card = clipOf(made.timeline, made.select![0]!) as SceneClip;
    const play = made.timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'playfield')!;
    return { card, play };
  };

  it('matches the moment of the play under its start', () => {
    const { card, play } = put(20_000);
    expect(card.replay).toEqual({ inPoint: play.inPoint + (card.start - play.start) });
    expect(card.finalTag).toBe(true);
  });

  it('matches the end of the play when put after it, and its start before it', () => {
    const after = put(200_000);
    expect(after.card.replay).toEqual({ inPoint: after.play.outPoint });
    const before = put(0);
    expect(before.card.replay).toEqual({ inPoint: PASSED.play.start });
  });
});

describe('the four replays at once', () => {
  /** Three elements beside the play, so that there are four replays, and a results card over it all. */
  const crowded = (inPoint: number) =>
    timeline({
      video: [
        videoTrack('play', [gameplay('g', 0, 1000, 61_000)]),
        ...[1, 2, 3].map((n) =>
          videoTrack(`hud${n}`, [
            element(`pp${n}`, 'pp', 0, 70_000, { replay: { inPoint: 1000 + n * 100 } }),
          ]),
        ),
        videoTrack('cards', [scene('r', 50_000, 5000, { scene: 'results', replay: { inPoint } })]),
      ],
    });
  const problem = (value: EditTimeline) =>
    firstProblem(() => checkEditTimeline(value, 'timeline', { looks: 'stored', assets: [] }));

  it('do not count a card that shows the final result', () => {
    expect(problem(crowded(61_000))).toBeNull();
    expect(problem(crowded(30_000))).toContain('at most 4 replays at once');
  });
});
