// The background that follows the cursor a little: the path kept of a play's frames, the shift of
// the picture in the frame plan, the field's checks and how the edits treat it.
import { describe, expect, it } from 'vitest';
import { checkEditTimeline } from '../src/edit/check-edit-timeline.ts';
import { clipProperties } from '../src/edit/clip-properties.ts';
import { cursorAt, cursorPathOf } from '../src/edit/cursor-path.ts';
import type { CursorPath } from '../src/edit/cursor-path.ts';
import type { BackgroundClip, EditTimeline } from '../src/edit/edit-timeline.ts';
import { framePlanAt } from '../src/edit/frame-plan.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import { onePlay as factsOfOne } from '../src/edit/plays.ts';
import type { PlaysFacts } from '../src/edit/plays.ts';
import { firstProblem } from '../src/field-checks.ts';
import type { GameFrame } from '../src/game/types.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import {
  background,
  fail,
  facts,
  gameplay,
  scene,
  timeline,
  transition,
  videoTrack,
} from './edit-fixtures.ts';
import { ok, refused } from './edit-ops-fixtures.ts';
import { FRAME, input, layersAt, ofKind } from './edit-plan-fixtures.ts';
import { ofSecond, second, twoPlays } from './two-plays-fixtures.ts';

const at = (time: number, x: number, y = 192): GameFrame => ({
  time,
  position: { x, y },
  keys: [],
});

/** A cursor that stays at (`x`, `y`) osu! pixels. */
const still = (x: number, y = 192) => cursorPathOf([at(0, x, y), at(100_000, x, y)]);

const playWith = (cursor: PlayFacts['cursor'], failTime: number | null = null): PlayFacts =>
  facts({ start: 0, end: 100_000, failTime }, cursor === undefined ? {} : { cursor });

const playFacts = (cursor: PlayFacts['cursor'], failTime: number | null = null): PlaysFacts =>
  factsOfOne(playWith(cursor, failTime));

const FOLLOW = 0.05;

/** The average of `path` around the video time `time`, summed up in small steps. */
function summed(path: CursorPath, beatmapAt: (video: number) => number, time: number): number {
  const step = 0.02;
  let sum = 0;
  let total = 0;
  for (let s = -350 + step / 2; s < 350; s += step) {
    const weight = 1 + Math.cos((Math.PI * s) / 350);
    sum += weight * cursorAt(path, beatmapAt(time + s))!.x;
    total += weight;
  }
  return (FOLLOW * sum) / total;
}

/** A background under one play, on screen from 2000 to 6000 ms of the video (beatmap 1000 on). */
const onePlay = (follow: number | null = FOLLOW): EditTimeline =>
  timeline({
    playExtent: { start: 0, end: 100_000 },
    video: [
      videoTrack('background', [background('b', 0, 10_000, follow === null ? {} : { follow })]),
      videoTrack('main', [gameplay('g', 2000, 1000, 5000)]),
    ],
  });

function followAt(value: EditTimeline, known: PlaysFacts, t: number) {
  const [layer] = ofKind(layersAt(input(value, { facts: known }), t), 'background');
  return layer!.follow!;
}

describe('cursorPathOf', () => {
  it('keeps the position as a share of the playfield, from -1 to 1, held outside it', () => {
    const path = cursorPathOf([at(0, 256, 192), at(10, 512, 0), at(20, 900, 600)]);
    expect(cursorAt(path, 0)).toEqual({ x: 0, y: 0 });
    expect(cursorAt(path, 10)).toEqual({ x: 1, y: -1 });
    expect(cursorAt(path, 20)).toEqual({ x: 1, y: 1 });
  });

  it('runs straight between two frames and holds its ends', () => {
    const path = cursorPathOf([at(100, 0), at(300, 512)]);
    expect(cursorAt(path, 150)!.x).toBeCloseTo(-0.5, 6);
    expect(cursorAt(path, 0)!.x).toBe(-1);
    expect(cursorAt(path, 1000)!.x).toBe(1);
  });

  it('leaves out frames with no position, a position that is not finite, or a time gone back', () => {
    const path = cursorPathOf([
      at(0, 256),
      { time: 10, position: null, keys: [] },
      at(20, Number.NaN),
      at(30, Number.POSITIVE_INFINITY),
      at(100, 512),
      at(50, 0),
    ]);
    expect(cursorAt(path, 50)!.x).toBeCloseTo(0.5, 6);
    expect(cursorAt(path, 100)!.x).toBe(1);
  });

  it('is nowhere without a frame', () => {
    expect(cursorAt(cursorPathOf([]), 0)).toBeNull();
  });
});

describe('framePlanAt: a background that follows the cursor', () => {
  it('draws as before without the value, or with 0', () => {
    const plain = layersAt(input(onePlay(null), { facts: playFacts(undefined) }), 4000);
    for (const value of [onePlay(null), onePlay(0)]) {
      for (const known of [playFacts(undefined), playFacts(still(512))]) {
        const layers = layersAt(input(value, { facts: known }), 4000);
        expect(layers).toEqual(plain);
        expect(ofKind(layers, 'background')[0]).not.toHaveProperty('follow');
      }
    }
  });

  it('moves the picture to the side the cursor is on', () => {
    const shift = (x: number, y: number) => followAt(onePlay(), playFacts(still(x, y)), 4000);
    expect(shift(512, 192).x).toBeCloseTo(FOLLOW, 9);
    expect(shift(0, 192).x).toBeCloseTo(-FOLLOW, 9);
    expect(shift(256, 384).y).toBeCloseTo(FOLLOW, 9);
    expect(shift(256, 0).y).toBeCloseTo(-FOLLOW, 9);
    expect(shift(384, 288).x).toBeCloseTo(FOLLOW / 2, 9);
    expect(shift(256, 192).x).toBeCloseTo(0, 9);
  });

  it('enlarges the picture by enough that no edge of it shows at the largest shift', () => {
    for (const follow of [0.01, 0.1]) {
      for (const [x, y] of [
        [-900, -900],
        [900, 900],
        [0, 384],
        [512, 0],
      ] as const) {
        const got = followAt(onePlay(follow), playFacts(still(x, y)), 4000);
        expect(got.zoom).toBeCloseTo(1 + 2 * follow, 12);
        // What the enlarged picture hangs over the box on each side.
        const spare = (got.zoom - 1) / 2;
        expect(Math.abs(got.x)).toBeLessThanOrEqual(spare + 1e-12);
        expect(Math.abs(got.y)).toBeLessThanOrEqual(spare + 1e-12);
      }
    }
  });

  it('follows the cursor of the play each clip reads, the lowest track’s where two are shown', () => {
    const value: EditTimeline = {
      ...onePlay(),
      others: second(0, 100_000),
      video: [
        videoTrack('background', [background('b', 0, 10_000, { follow: FOLLOW })]),
        videoTrack('two', [ofSecond(gameplay('g2', 2000, 1000, 5000))]),
        videoTrack('one', [gameplay('g1', 2000, 1000, 9000)]),
      ],
    };
    const known = twoPlays(playWith(still(512)), playWith(still(0)));
    expect(followAt(value, known, 4000).x).toBeCloseTo(-FOLLOW, 9);
    expect(followAt(value, known, 8000).x).toBeCloseTo(FOLLOW, 9);
  });

  it('keeps the picture in the middle without a cursor, and where no play is shown', () => {
    expect(followAt(onePlay(), playFacts(undefined), 4000)).toEqual({ x: 0, y: 0, zoom: 1.1 });
    for (const t of [0, 1999, 6000, 9000]) {
      expect(followAt(onePlay(), playFacts(still(512, 384)), t)).toEqual({ x: 0, y: 0, zoom: 1.1 });
    }
  });

  it('comes in over the first half second of the play and goes over the last', () => {
    const known = playFacts(still(512));
    expect(followAt(onePlay(), known, 2000).x).toBeCloseTo(0, 9);
    expect(followAt(onePlay(), known, 2250).x).toBeCloseTo(FOLLOW / 2, 9);
    expect(followAt(onePlay(), known, 2500).x).toBeCloseTo(FOLLOW, 9);
    expect(followAt(onePlay(), known, 5750).x).toBeCloseTo(FOLLOW / 2, 9);
  });

  // The cursor jumps from the left to the right at beatmap 3000.
  const jump = cursorPathOf([at(0, 0), at(3000, 0), at(3000.001, 512), at(100_000, 512)]);

  it('averages the path over 0.35 s before and after', () => {
    const x = (t: number) => followAt(onePlay(), playFacts(jump), t).x;
    expect(x(3640)).toBeCloseTo(-FOLLOW, 9);
    expect(x(4000)).toBeCloseTo(0, 5);
    expect(x(4360)).toBeCloseTo(FOLLOW, 9);
    expect(x(3900)).toBeLessThan(x(4100));
  });

  it('weights the near part of the path more, by a raised cosine', () => {
    const step = cursorPathOf([at(0, 0), at(3000, 0), at(3000, 512), at(100_000, 512)]);
    // The jump is half the window behind: equal weights would give FOLLOW / 2.
    const x = followAt(onePlay(), playFacts(step), 4175).x;
    expect(x).toBeCloseTo(FOLLOW * (0.5 + 1 / Math.PI), 9);
  });

  const wave = cursorPathOf(
    Array.from({ length: 2001 }, (_, i) => at(i * 37, 256 + 256 * Math.sin(i / 3))),
  );

  it('is the integral of the window over the path, across a cut in the play and at any rate', () => {
    const value = timeline({
      playExtent: { start: 0, end: 100_000 },
      video: [
        videoTrack('background', [background('b', 0, 10_000, { follow: FOLLOW })]),
        videoTrack('main', [gameplay('g1', 0, 1000, 7000), gameplay('g2', 4000, 40_000, 46_000)]),
      ],
    });
    value.clockRate = 1.5;
    const beatmapAt = (video: number) =>
      video < 4000 ? 1000 + video * 1.5 : 40_000 + (video - 4000) * 1.5;
    for (const t of [1234.5, 3800, 4000, 4321]) {
      expect(followAt(value, playFacts(wave), t).x).toBeCloseTo(summed(wave, beatmapAt, t), 6);
    }
  });

  it.each([
    { held: 'the end of the replay', end: 4000, failTime: null },
    { held: 'the fail', end: 100_000, failTime: 4000 },
  ])('holds the cursor at $held of the play the clip reads', ({ end, failTime }) => {
    // Beatmap 4000 is at video 3000.
    const clip = gameplay('g', 0, 1000, 10_000);
    const line = (own: boolean): EditTimeline =>
      timeline({
        playExtent: { start: 0, end: own ? end : 100_000 },
        ...(own ? {} : { others: second(0, end) }),
        video: [
          videoTrack('background', [background('b', 0, 9000, { follow: FOLLOW })]),
          videoTrack('main', [own ? clip : ofSecond(clip)]),
        ],
      });
    const beatmapAt = (video: number) => Math.min(1000 + video, 4000);
    const whole = playWith(still(512));
    for (const t of [2500, 2800, 3000, 3200, 5000]) {
      const expected = summed(wave, beatmapAt, t);
      const held = playWith(wave, failTime);
      expect(followAt(line(true), factsOfOne(held), t).x).toBeCloseTo(expected, 6);
      expect(followAt(line(false), twoPlays(whole, held), t).x).toBeCloseTo(expected, 6);
    }
  });

  it('takes a play without a cursor for one that is in the middle', () => {
    const cut = timeline({
      playExtent: { start: 0, end: 100_000 },
      others: second(0, 100_000),
      video: [
        videoTrack('background', [background('b', 0, 9000, { follow: FOLLOW })]),
        videoTrack('main', [
          gameplay('g', 0, 1000, 5000),
          ofSecond(gameplay('g2', 4000, 5000, 10_000)),
        ]),
      ],
    });
    const right = playWith(still(512));
    for (const none of [undefined, cursorPathOf([])]) {
      const known = twoPlays(right, playWith(none));
      const middle = twoPlays(right, playWith(still(256)));
      for (const t of [3000, 3800, 4000, 4200, 4340, 6000]) {
        expect(followAt(cut, known, t).x).toBeCloseTo(followAt(cut, middle, t).x, 9);
      }
      expect(followAt(cut, known, 4000).x).toBeCloseTo(FOLLOW / 2, 6);
    }
  });

  // At 10 %: how far the step from one frame to the next may change, 3 px of a 1920 × 1080 picture.
  const unevenness = (value: EditTimeline, known: PlaysFacts) => {
    const places = Array.from({ length: 480 }, (_, i) => followAt(value, known, 1000 + i * FRAME));
    const worst = { x: 0, y: 0 };
    for (let i = 2; i < places.length; i += 1) {
      for (const axis of ['x', 'y'] as const) {
        const change = places[i]![axis] - 2 * places[i - 1]![axis] + places[i - 2]![axis];
        worst[axis] = Math.max(worst[axis], Math.abs(change));
      }
    }
    return worst;
  };
  const sides = cursorPathOf([at(0, 0, 0), at(20_000, 0, 0), at(20_001, 512, 384)]);
  const even = (...tracks: EditTimeline['video']) =>
    timeline({
      playExtent: { start: 0, end: 100_000 },
      video: [videoTrack('background', [background('b', 0, 20_000, { follow: 0.1 })]), ...tracks],
    });

  it.each([
    [
      'at a cut in the play',
      even(
        videoTrack('main', [gameplay('g1', 0, 1000, 5000), gameplay('g2', 4000, 40_000, 46_000)]),
      ),
      sides,
    ],
    [
      'where the play of another track takes over',
      even(
        videoTrack('main', [gameplay('g', 4000, 40_000, 46_000)]),
        videoTrack('second', [gameplay('h', 0, 1000, 11_000)]),
      ),
      sides,
    ],
    [
      'through a quick move of the cursor',
      even(videoTrack('main', [gameplay('g', 0, 0, 10_000)])),
      cursorPathOf([at(0, 0, 0), at(5000, 0, 0), at(5060, 512, 384)]),
    ],
  ])('moves evenly %s', (_, value, path) => {
    const worst = unevenness(value, playFacts(path));
    expect(worst.x).toBeGreaterThan(0);
    expect(worst.x).toBeLessThan(3 / 1920);
    expect(worst.y).toBeLessThan(3 / 1080);
  });

  it('gives a subframe the place of its own time', () => {
    const value = input(onePlay(), { facts: playFacts(jump) });
    const shiftAt = (t: number, frame: number) =>
      ofKind(framePlanAt(value, t, frame).layers, 'background')[0]!.follow!;
    expect(shiftAt(4100, 4000)).toEqual(shiftAt(4100, 4100));
    expect(shiftAt(4100, 4000).x).toBeGreaterThan(shiftAt(4000, 4000).x);
  });

  it('counts the 0.35 s in video time, whatever the play’s rate', () => {
    const value = onePlay();
    value.clockRate = 1.5;
    // Beatmap 3000 is shown at video 2000 + (3000 - 1000) / 1.5.
    const step = 2000 + 2000 / 1.5;
    const x = (t: number) => followAt(value, playFacts(jump), t).x;
    expect(x(step - 360)).toBeCloseTo(-FOLLOW, 9);
    expect(x(step - 300)).toBeGreaterThan(-FOLLOW + 1e-6);
  });

  // A sweep, so that every time of the play has its own place.
  const sweep = cursorPathOf(
    Array.from({ length: 1001 }, (_, i) => at(i * 100, 256 + 256 * Math.sin(i / 7))),
  );

  it('gives a frame the same place whichever frames were planned before it', () => {
    const value = input(onePlay(), { facts: playFacts(sweep) });
    const fromStart: unknown[] = [];
    for (let t = 0; t <= 4000; t += 100) fromStart.push(layersAt(value, t));
    expect(layersAt(input(onePlay(), { facts: playFacts(sweep) }), 4000)).toEqual(fromStart.at(-1));
    expect(layersAt(value, 2500)).toEqual(fromStart[25]);
  });

  it('holds the place of the fail through the failure effect', () => {
    const value = onePlay();
    value.video[1]!.clips = [gameplay('g', 2000, 1000, 5000), fail('f', 6000, 3000)];
    // Failed at beatmap 5000; the path goes on to the other side after it.
    const known = playFacts(
      cursorPathOf([at(0, 512), at(5000, 512), at(5001, 0), at(100_000, 0)]),
      5000,
    );
    for (const t of [6500, 7000, 8000]) {
      expect(followAt(value, known, t).x).toBeCloseTo(FOLLOW, 3);
    }
  });

  it('reads the play on the lowest track where two are on screen, leaving out a disabled one', () => {
    const value = onePlay();
    value.video.push(videoTrack('second', [gameplay('h', 2000, 50_000, 54_000)]));
    const known = playFacts(
      cursorPathOf([at(0, 0), at(20_000, 0), at(20_001, 512), at(100_000, 512)]),
    );
    expect(followAt(value, known, 4000).x).toBeCloseTo(-FOLLOW, 9);
    value.video[1]!.disabled = true;
    expect(followAt(value, known, 4000).x).toBeCloseTo(FOLLOW, 9);
    value.video[1]!.disabled = false;
    value.video[1]!.clips[0]!.disabled = true;
    expect(followAt(value, known, 4000).x).toBeCloseTo(FOLLOW, 9);
  });

  it('is not moved by splitting a play', () => {
    const value = onePlay();
    const cut = ok(value, { op: 'split', clips: ['g'], at: 3500, alone: false }).timeline;
    for (let t = 0; t < 7000; t += 130) {
      const whole = followAt(value, playFacts(sweep), t);
      const parts = followAt(cut, playFacts(sweep), t);
      expect(parts.x).toBeCloseTo(whole.x, 9);
      expect(parts.y).toBeCloseTo(whole.y, 9);
    }
  });

  it('never jumps: at cuts, in a dissolve, around cards and into the failure', () => {
    const value = timeline({
      playExtent: { start: 0, end: 100_000 },
      video: [
        videoTrack('background', [background('b', 0, 20_000, { follow: FOLLOW })]),
        videoTrack(
          'main',
          [
            scene('card', 0, 2000),
            gameplay('g1', 2000, 1000, 5000),
            gameplay('g2', 6000, 40_000, 44_000),
            gameplay('g3', 10_000, 70_000, 74_000),
            fail('f', 14_000, 1500),
            scene('results', 15_500, 4500, { scene: 'results' }),
          ],
          {
            transitions: [
              transition('t', 'crossDissolve', 600, {
                edge: 'join',
                left: 'g1',
                right: 'g2',
                align: 'center',
              }),
            ],
          },
        ),
      ],
    });
    const known = playFacts(sweep, 74_000);
    let last = followAt(value, known, 0);
    let largest = 0;
    for (let t = FRAME; t < 20_000; t += FRAME) {
      const next = followAt(value, known, t);
      largest = Math.max(largest, Math.abs(next.x - last.x), Math.abs(next.y - last.y));
      last = next;
    }
    // A cut jumping from one side to the other at once would move by up to 2 × FOLLOW.
    expect(largest).toBeGreaterThan(0);
    expect(largest).toBeLessThan(FOLLOW * 0.12);
  });
});

describe('the follow value of a background clip', () => {
  const base = (): EditTimeline =>
    timeline({
      video: [videoTrack('background', [background('b1', 0, 6000), background('b2', 6000, 4000)])],
    });
  const clips = (value: EditTimeline) => value.video[0]!.clips as BackgroundClip[];
  const problem = (follow: unknown) => {
    const value = base();
    (clips(value)[0] as unknown as Record<string, unknown>).follow = follow;
    return firstProblem(() =>
      checkEditTimeline(value, 'timeline', { looks: 'stored', assets: [] }),
    );
  };

  it('is a number from 0 to 0.1, or absent', () => {
    expect(problem(0.1)).toBeNull();
    expect(problem(0)).toBeNull();
    expect(problem(0.11)).toMatch(/follow must be a number from 0 to 0.1/);
    expect(problem(-0.01)).toMatch(/follow/);
    expect(problem('0.05')).toMatch(/follow/);
    expect(problem(Number.NaN)).toMatch(/follow/);
  });

  it('is set on one clip only, and 0 takes it away', () => {
    const set = ok(base(), {
      op: 'setClip',
      clip: 'b1',
      patch: { follow: 0.04 },
      alone: false,
    });
    expect(clips(set.timeline)[0]!.follow).toBe(0.04);
    expect(clips(set.timeline)[1]).toEqual(clips(base())[1]);
    const back = ok(set.timeline, {
      op: 'setClip',
      clip: 'b1',
      patch: { follow: 0 },
      alone: false,
    });
    expect(clips(back.timeline)[0]).not.toHaveProperty('follow');
    expect(
      refused(base(), { op: 'setClip', clip: 'b1', patch: { follow: 0.2 }, alone: false }),
    ).toMatch(/Not a valid/);
  });

  it('is refused on any other clip', () => {
    const cards = timeline({ video: [videoTrack('main', [scene('c', 0, 3000)])] });
    expect(
      refused(cards, { op: 'setClip', clip: 'c', patch: { follow: 0.02 }, alone: false }),
    ).toMatch(/is not a background clip/);
  });

  it('is kept by both parts of a split', () => {
    const value = base();
    clips(value)[0]!.follow = 0.03;
    const cut = ok(value, { op: 'split', clips: ['b1'], at: 2000, alone: false });
    expect(clips(cut.timeline).map((clip) => clip.follow)).toEqual([0.03, 0.03, undefined]);
  });

  it('is listed among the clip properties of a background alone', () => {
    const property = clipProperties(BUILTIN_STYLES).find((entry) => entry.id === 'follow');
    expect(property?.owners).toEqual(['background']);
  });
});
