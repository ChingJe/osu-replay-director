// A results card that shows the replay (`SceneClip.replay`): where its range comes from and what
// each edit does to it, the `Final result` tag, and what the frame plan says of the two.
import { onePlay } from '../src/edit/plays.ts';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { EditTimeline, ElementClip, SceneClip } from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay } from '../src/edit/fit-play.ts';
import { clipLayers, framePlanAt } from '../src/edit/frame-plan.ts';
import type { ClipLayer } from '../src/edit/frame-plan.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { videoEndsRefusal } from '../src/edit/ops/video-ends.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import { playMomentAt } from '../src/edit/replay.ts';
import { trackTransitions } from '../src/edit/transition-windows.ts';
import {
  background,
  element,
  facts,
  gameplay,
  playAudio,
  audioTrack,
  scene,
  timeline,
  transition,
  videoTrack,
} from './edit-fixtures.ts';
import { clipOf, CTX, ok, problemOf, refused } from './edit-ops-fixtures.ts';

/** The last judgement of the fixtures' play, beatmap ms; the replay goes on to 61 s. */
const DECIDED = 59_000;
const PLAY = facts({}, { decidedAt: DECIDED });
const CONTEXT = { ...CTX, facts: onePlay(PLAY) };

const results = (id: string, start: number, extra: Partial<SceneClip> = {}): SceneClip =>
  scene(id, start, 5000, { scene: 'results', ...extra });

/** The play from 3 s (beatmap 1 s) to `stop`, a pp counter over it, and `cards` on top. */
function project(cards: SceneClip[], stop = 63_000): EditTimeline {
  return timeline({
    video: [
      videoTrack('play', [gameplay('g', 3000, 1000, stop - 2000)]),
      videoTrack('hud', [element('pp', 'pp', 3000, stop - 3000, { replay: { inPoint: 1000 } })]),
      videoTrack('cards', cards),
    ],
    audio: [audioTrack('game', [playAudio('ga', 3000, 1000, stop - 2000)])],
  });
}
const card = (value: EditTimeline, id = 'r') => clipOf(value, id) as SceneClip;
const pp = (value: EditTimeline) => clipOf(value, 'pp') as ElementClip;
const set = (
  patch: Extract<TimelineEdit, { op: 'setReplay' }>['patch'],
  ...clips: string[]
): TimelineEdit => ({ op: 'setReplay', clips, patch });
const replay = { source: 'replay' } as const;
const match = { startsAt: 'match' } as const;
const end = (at: number) => ({ op: 'endVideoAt', at }) as const;
const BEHIND = { behind: { dim: 0.7, blur: 28 } };

function layerOf(
  value: EditTimeline,
  id: string,
  time: number,
  play: PlayFacts = PLAY,
): ClipLayer | undefined {
  const plan = framePlanAt(
    {
      timeline: value,
      facts: onePlay(play),
      frameMs: 20,
      offline: new Map(),
      resolvedRects: new Map(),
    },
    time,
    time,
  );
  return clipLayers(plan.layers).find((layer) => layer.clipId === id);
}
const tagged = (value: EditTimeline, id: string, time: number, play = PLAY): boolean =>
  (layerOf(value, id, time, play) as { finalTag?: true }).finalTag === true;

describe('where a results card reads the replay from', () => {
  it('takes the moment of the play under it', () => {
    const made = ok(project([results('r', 20_000)]), set(replay, 'r'), CONTEXT);
    expect(card(made.timeline).replay).toEqual({ inPoint: 18_000 });
    expect(made.label).toBe('Show the replay in ‘Results’');
    const back = ok(made.timeline, set({ source: 'result' }, 'r'), CONTEXT).timeline;
    expect(back).toEqual(project([results('r', 20_000)]));
  });

  it('does not start earlier to end inside the replay', () => {
    const made = ok(project([results('r', 62_000)]), set(replay, 'r'), CONTEXT).timeline;
    expect(card(made).replay).toEqual({ inPoint: 60_000 });
  });

  it('takes where the last play before it stopped, else the start of the replay', () => {
    const after = ok(project([results('r', 45_000)], 40_000), set(replay, 'r'), CONTEXT).timeline;
    expect(card(after).replay).toEqual({ inPoint: 38_000 });
    const before = project([results('r', 0)]);
    before.video[0]!.clips[0]!.start = 10_000;
    expect(playMomentAt(before, 0, 1)).toBeNull();
    expect(card(ok(before, set(replay, 'r'), CONTEXT).timeline).replay).toEqual({ inPoint: 1000 });
  });

  it('reads the play at its speed', () => {
    const fast = project([results('r', 20_000)]);
    fast.clockRate = 1.5;
    fast.video[0]!.clips = [gameplay('g', 3000, 1000, 61_000)];
    fast.video[1]!.clips = [];
    const made = ok(fast, set(replay, 'r'), CONTEXT).timeline;
    expect(card(made).replay).toEqual({ inPoint: 1000 + 17_000 * 1.5 });
    const [, right] = ok(made, { op: 'split', clips: ['r'], at: 22_000, alone: true }, CONTEXT)
      .timeline.video[2]!.clips;
    expect((right as SceneClip).replay).toEqual({ inPoint: 1000 + 19_000 * 1.5 });
  });

  it('follows a cut and a trim of its start', () => {
    const base = ok(project([results('r', 20_000)]), set(replay, 'r'), CONTEXT).timeline;
    const cut = ok(base, { op: 'split', clips: ['r'], at: 22_000, alone: true }, CONTEXT).timeline;
    expect(cut.video[2]!.clips.map((clip) => (clip as SceneClip).replay)).toEqual([
      { inPoint: 18_000 },
      { inPoint: 20_000 },
    ]);
    const trim = (value: EditTimeline, to: number) =>
      ok(value, { op: 'trim', clips: ['r'], edge: 'start', to, alone: true }, CONTEXT).timeline;
    const shorter = trim(base, 21_500);
    expect(card(shorter).replay).toEqual({ inPoint: 19_500 });
    expect(card(trim(shorter, 20_000)).replay).toEqual({ inPoint: 18_000 });
  });

  it('keeps its range when it is moved alone, and matches again when asked', () => {
    const base = ok(project([results('r', 20_000)]), set(replay, 'r'), CONTEXT).timeline;
    const away = ok(base, { op: 'move', clips: ['r'], delta: 3100, alone: true }, CONTEXT).timeline;
    expect(card(away).replay).toEqual({ inPoint: 18_000 });
    const made = ok(away, set(match, 'r'), CONTEXT);
    expect(card(made.timeline).replay).toEqual({ inPoint: 21_100 });
    expect(made.label).toBe('Match ‘Results’ to the play');
  });

  it('is copied once: the play moved afterwards takes neither the card nor the element along', () => {
    const base = ok(
      project([results('r', 20_000, { replay: { inPoint: 5000 } })]),
      set(match, 'r', 'pp'),
      CONTEXT,
    ).timeline;
    expect(card(base).replay).toEqual({ inPoint: 18_000 });
    const moved = ok(
      base,
      { op: 'move', clips: ['g'], delta: 2000, alone: true },
      CONTEXT,
    ).timeline;
    expect(card(moved)).toEqual(card(base));
    expect(pp(moved)).toEqual(pp(base));
  });

  it('matches each of several clips to its own place, in one step', () => {
    const two = project([
      results('r', 20_000, { replay: { inPoint: 1000 } }),
      results('s', 30_000, { replay: { inPoint: 1000 } }),
    ]);
    const made = ok(two, set(match, 'r', 's'), CONTEXT);
    expect(card(made.timeline, 'r').replay).toEqual({ inPoint: 18_000 });
    expect(card(made.timeline, 's').replay).toEqual({ inPoint: 28_000 });
    expect(made.label).toBe('Match 2 clips to the play');
  });

  it('does not pull an element that matches back into the replay', () => {
    const late = project([]);
    pp(late).start = 60_000;
    pp(late).duration = 20_000;
    expect(pp(ok(late, set(match, 'pp'), CONTEXT).timeline).replay).toEqual({ inPoint: 58_000 });
  });

  it('starts at the time typed, held within the replay', () => {
    const base = project([results('r', 20_000, { replay: { inPoint: 18_000 } })]);
    const at = (startsAt: number) =>
      card(ok(base, set({ startsAt }, 'r'), CONTEXT).timeline).replay!.inPoint;
    expect(at(12_340)).toBe(12_340);
    expect(at(-5000)).toBe(1000);
    expect(at(500_000)).toBe(61_000);
    expect(refused(base, set({ startsAt: Number.NaN }, 'r'), CONTEXT)).toMatch(/^Not a valid/);
  });

  it('refuses clips that have no such choice', () => {
    const other = project([scene('b', 0, 3000, { scene: 'beatmapCard' }), results('r', 20_000)]);
    expect(refused(other, set(replay, 'b'), CONTEXT)).toMatch(/has no source/);
    expect(refused(other, set(match, 'r'), CONTEXT)).toMatch(/does not count along/);
    expect(refused(other, set({ finalTag: true }, 'pp'), CONTEXT)).toMatch(/not a results card/);
  });

  it('is the card’s own: another card keeps its source and tag', () => {
    const two = project([results('r', 20_000), results('s', 30_000, { finalTag: true })]);
    const made = ok(
      ok(two, set(replay, 'r'), CONTEXT).timeline,
      set({ finalTag: true }, 'r'),
      CONTEXT,
    ).timeline;
    expect(card(made, 's')).toEqual(card(two, 's'));
    const both = ok(made, set({ finalTag: false }, 'r', 's'), CONTEXT);
    expect(both.label).toBe('Hide the “Final result” tag of 2 clips');
    expect('finalTag' in card(both.timeline, 'r')).toBe(false);
    expect('finalTag' in card(both.timeline, 's')).toBe(false);
  });
});

describe('the moment a play is at after several of its clips', () => {
  it('is where the clip that ended last stopped, whatever its track', () => {
    const value = timeline({
      video: [
        videoTrack('low', [gameplay('a', 0, 40_000, 45_000), gameplay('b', 8000, 1000, 5000)]),
        videoTrack('high', [gameplay('c', 6000, 20_000, 24_000)]),
      ],
    });
    // a ends at 5 s, c at 10 s and b at 12 s.
    expect([5500, 10_000, 13_000].map((t) => playMomentAt(value, t, 1))).toEqual([
      45_000, 3000, 5000,
    ]);
    const [, high] = value.video;
    high!.clips.push(gameplay('d', 14_000, 30_000, 31_000));
    expect([13_500, 15_000].map((t) => playMomentAt(value, t, 1))).toEqual([5000, 31_000]);
  });
});

describe('a card that reads the replay when the play changes', () => {
  const step = (value: EditTimeline): number =>
    card(value).replay!.inPoint - playMomentAt(value, card(value).start, 1)!;

  it('stays in step at another speed, and as long as it was over the same beatmap time', () => {
    const base = project([results('r', 20_000, { replay: { inPoint: 18_000 } })]);
    const fast = fitTimelineToPlay(base, onePlay(facts({ clockRate: 1.5 })));
    expect(card(fast).replay!.inPoint).toBe(18_000);
    expect(step(fast)).toBeCloseTo(0, 6);
    expect(problemOf(fast)).toBeNull();
  });

  it('stays in step when the intro is skipped', () => {
    const base = project([results('r', 20_000, { replay: { inPoint: 18_000 } })]);
    expect(step(fitTimelineToPlay(base, onePlay(facts({ start: 11_000 }))))).toBeCloseTo(0, 6);
    const opening = project([results('r', 3000, { replay: { inPoint: 1000 } })]);
    expect(
      card(fitTimelineToPlay(opening, onePlay(facts({ start: 11_000 })))).replay!.inPoint,
    ).toBe(11_000);
  });

  it('is stretched with the play it lies over, like the other clips over it', () => {
    const base = project([results('r', 20_000, { replay: { inPoint: 18_000 } })]);
    base.video.push(videoTrack('texts', [element('t', 'text', 20_000, 5000)]));
    const fast = fitTimelineToPlay(base, onePlay(facts({ clockRate: 1.5 })));
    expect(card(fast).duration).toBeCloseTo(5000 / 1.5, 6);
    const text = clipOf(fast, 't') as ElementClip;
    expect([card(fast).start, card(fast).duration]).toEqual([text.start, text.duration]);
  });

  it('stays in step when the card before it pushes it on', () => {
    // At twice the speed a card of the shortest length has no room to be stretched with the play.
    const base = project([
      results('p', 20_000, { duration: 1000, replay: { inPoint: 18_000 } }),
      results('r', 21_000, { replay: { inPoint: 19_000 } }),
      results('s', 62_500, { duration: 1000, replay: { inPoint: 60_500 } }),
      results('t', 63_500, { replay: { inPoint: 61_000 } }),
    ]);
    const fast = fitTimelineToPlay(base, onePlay(facts({ clockRate: 2 })));
    const [pushed, last] = [card(fast), card(fast, 't')];
    expect(pushed.start).toBeGreaterThan(3000 + (19_000 - 1000) / 2);
    expect(step(fast)).toBeCloseTo(0, 6);
    expect(last.replay!.inPoint).toBe(61_000);
    expect(problemOf(fast)).toBeNull();
  });

  it('keeps the length of a card, and stays after the play it follows', () => {
    const base = project([results('r', 63_000, { replay: { inPoint: 61_000 } })]);
    const fast = fitTimelineToPlay(base, onePlay(facts({ clockRate: 1.5, end: 65_000 })));
    expect(card(fast).duration).toBe(5000);
    expect(card(fast).replay!.inPoint).toBe(65_000);
  });
});

describe('ending the video with a card that reads the replay', () => {
  it('sets it to the moment of the playhead, in step with the elements', () => {
    const base = project([results('r', 63_000, { ...BEHIND, replay: { inPoint: 61_000 } })]);
    const made = ok(base, end(20_000), CONTEXT).timeline;
    expect(card(made).start).toBe(20_000);
    expect(card(made).replay).toEqual({ inPoint: 18_000 });
    expect(videoEndsRefusal(made, 20_000, 'end', 20)).toBe('The video already ends here');
    // Put out of step by hand, the command has something to do again.
    const apart = ok(made, set({ startsAt: 4000 }, 'r'), CONTEXT).timeline;
    expect(ok(apart, end(20_000), CONTEXT).timeline).toEqual(made);
  });

  it('goes back by the same amount as the play when the start is cut', () => {
    const base = project([results('r', 20_000, { ...BEHIND, replay: { inPoint: 18_000 } })]);
    const made = ok(base, { op: 'startVideoAt', at: 10_000 }, CONTEXT).timeline;
    expect(card(made).start).toBe(13_000);
    expect(card(made).replay).toEqual({ inPoint: playMomentAt(made, 13_000, 1)! });
  });
});

describe('the tag of a final result', () => {
  const early = project([results('r', 20_000, { finalTag: true })]);

  it('needs the clip’s own tag, the result as its source, and a play that is not over', () => {
    expect(tagged(early, 'r', 21_000)).toBe(true);
    expect(tagged(project([results('r', 20_000)]), 'r', 21_000)).toBe(false);
    expect(tagged(ok(early, set(replay, 'r'), CONTEXT).timeline, 'r', 21_000)).toBe(false);
    // The play is over at 61 s of the video, 2 s before its clip ends.
    expect(tagged(project([results('r', 61_000, { finalTag: true })]), 'r', 61_500)).toBe(false);
    expect(tagged(project([results('r', 60_980, { finalTag: true })]), 'r', 61_500)).toBe(true);
    expect(tagged(project([results('r', 63_000, { finalTag: true })]), 'r', 64_000)).toBe(false);
  });

  it('stays while the play ends under the card, on both halves of a cut', () => {
    const over = project([results('r', 59_000, { finalTag: true })]);
    expect(tagged(over, 'r', 63_900)).toBe(true);
    const cut = ok(over, { op: 'split', clips: ['r'], at: 62_000, alone: true }, CONTEXT).timeline;
    const [left, right] = cut.video[2]!.clips;
    expect(tagged(cut, left!.id, 60_000)).toBe(true);
    expect(tagged(cut, right!.id, 63_000)).toBe(true);
  });

  it('goes by the end of a failed play too, and by the last play before the card', () => {
    const failed = facts({ end: 41_000, failTime: 41_000 });
    const stopped = (start: number, stop: number) =>
      tagged(project([results('r', start, { finalTag: true })], stop), 'r', start + 100, failed);
    expect(stopped(43_000, 43_000)).toBe(false);
    expect(stopped(43_000, 40_000)).toBe(true);
  });

  it('is written when the card goes from after the play to before its end, and only then', () => {
    const after = project([results('r', 63_000, BEHIND)]);
    const first = ok(after, end(20_000), CONTEXT).timeline;
    expect(card(first).finalTag).toBe(true);
    const off = ok(first, set({ finalTag: false }, 'r'), CONTEXT).timeline;
    expect('finalTag' in card(ok(off, end(30_000), CONTEXT).timeline)).toBe(false);
    expect('finalTag' in card(ok(after, end(62_000), CONTEXT).timeline)).toBe(false);
  });
});

describe('a new project', () => {
  it('tells a final result in a vertical video only', () => {
    const made = (shape?: 'vertical') => {
      const built = buildEditTimeline({
        cards: builtinSceneChoices(),
        rules: DEFAULT_TIMELINE_RULES,
        tracks: DEFAULT_PRESET_TRACKS,
        facts: PLAY,
        ...(shape === undefined ? {} : { shape }),
      });
      return built.video.flatMap((track) => track.clips).filter((clip) => 'finalTag' in clip);
    };
    expect(made()).toEqual([]);
    expect(made('vertical').map((clip) => clip.id)).toEqual(['results']);
  });
});

describe('the frame plan and the checks', () => {
  it('reads the playback of the play under the card, and says nothing new of other cards', () => {
    const base = project([results('r', 20_000)]);
    const plain = layerOf(base, 'r', 21_000)!;
    expect(Object.keys(plain).sort()).toEqual([
      'clipId',
      'kind',
      'look',
      'placement',
      'scene',
      'sceneDuration',
      'sceneTime',
      'track',
    ]);
    const live = ok(base, set(replay, 'r'), CONTEXT).timeline;
    const play = layerOf(live, 'g', 21_000) as Extract<ClipLayer, { kind: 'play' }>;
    expect(layerOf(live, 'r', 21_000)).toEqual({
      ...plain,
      data: { kind: 'replay', time: play.time, session: play.session },
    });
    // Over the end of the replay it holds the last state.
    const held = ok(project([results('r', 56_000)]), set(replay, 'r'), CONTEXT).timeline;
    expect(card(held).replay).toEqual({ inPoint: 54_000 });
    expect(layerOf(held, 'r', 60_900)).toMatchObject({ data: { time: 58_900 } });
    // Put after the play it starts on the final result, and reads no playback for it.
    const late = ok(project([results('r', 62_000)]), set(replay, 'r'), CONTEXT).timeline;
    expect(card(late).replay).toEqual({ inPoint: 60_000 });
    expect(layerOf(late, 'r', 66_000)).not.toHaveProperty('data');
  });

  it('counts a card out of step among the plays at once', () => {
    const apart = Array.from({ length: 4 }, (_, n) =>
      videoTrack(`c${n}`, [results(`r${n}`, 20_000, { replay: { inPoint: 2000 + n * 1000 } })]),
    );
    const base = project([]);
    base.video.push(...apart.slice(0, 3));
    expect(problemOf(base)).toBeNull();
    base.video.push(apart[3]!);
    expect(problemOf(base)).toMatch(/at most 4 replays at once/);
  });

  it('takes the two fields on a results card only, and a range inside the replay', () => {
    const bad = (extra: object, kind: 'results' | 'playerCard' = 'results'): string | null =>
      problemOf(project([scene('r', 20_000, 5000, { scene: kind, ...extra } as object)]));
    expect(bad({ replay: { inPoint: 1000 }, finalTag: true })).toBeNull();
    expect(bad({ replay: { inPoint: 1000 } }, 'playerCard')).toMatch(/replay/);
    expect(bad({ finalTag: true }, 'playerCard')).toMatch(/finalTag/);
    expect(bad({ finalTag: false })).toMatch(/finalTag/);
    expect(bad({ replay: null })).toMatch(/replay/);
    expect(bad({ replay: { inPoint: 0 } })).toMatch(/inside the replay/);
  });

  it('fades with its own fades only: a cut of the play does not reach it', () => {
    const base = project([
      results('r', 20_000, { replay: { inPoint: 18_000 } }),
      results('s', 25_000, { replay: { inPoint: 23_000 } }),
    ]);
    base.video.unshift(videoTrack('back', [background('b', 0, 70_000)]));
    const track = base.video[3]!;
    track.transitions = [
      transition('t', 'crossDissolve', 400, {
        edge: 'join',
        left: 'r',
        right: 's',
        align: 'center',
      }),
    ];
    expect(trackTransitions(track, 1, 20, base)[0]!.plays).toBe(true);
    const mixed = layerOf(base, 's', 24_900);
    expect(mixed).toMatchObject({ data: { time: 22_900 } });
  });
});
