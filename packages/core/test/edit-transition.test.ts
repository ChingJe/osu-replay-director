import { describe, expect, it } from 'vitest';
import type { EditTimeline, GameplayClip, Transition } from '../src/edit/edit-timeline.ts';
import { effectiveTransition } from '../src/edit/transition.ts';
import { element, facts, gameplay, timeline, videoTrack } from './edit-fixtures.ts';

const FRAME = 1000 / 60;
const PLAY = facts({ start: 0, end: 100_000 });
const AT = { facts: PLAY, frameMs: FRAME };

/** A track of gameplay clips touching one after the other: [inPoint, outPoint] each, and the joins. */
function cuts(ranges: [number, number][], transitions: Transition[], clockRate = 1): EditTimeline {
  let at = 0;
  const clips: GameplayClip[] = ranges.map(([inPoint, outPoint], index) => {
    const clip = gameplay(`c${index}`, at, inPoint, outPoint, {
      transitionIn: index === 0 ? null : transitions[index - 1]!,
    });
    at += (outPoint - inPoint) / clockRate;
    return clip;
  });
  return timeline({ clockRate, video: [videoTrack('v', clips)] });
}

describe('effectiveTransition', () => {
  it('gives a cut no window', () => {
    const value = cuts(
      [
        [0, 2000],
        [5000, 9000],
      ],
      [{ kind: 'cut' }],
    );
    expect(effectiveTransition(value, 'c1', AT)).toEqual({
      left: 'c0',
      right: 'c1',
      join: { kind: 'play' },
      cut: 2000,
      kind: 'cut',
      align: 'center',
      duration: 0,
      start: 2000,
      end: 2000,
      requested: 0,
      shortened: false,
      speed: null,
      fadeGameplaySound: false,
      hold: { left: 0, right: 0 },
    });
  });

  it('plays the set length when the clips have room', () => {
    for (const kind of ['fade', 'crossfade', 'timeJump'] as const) {
      const transition: Transition =
        kind === 'timeJump'
          ? { kind, durationMs: 1200 }
          : { kind, durationMs: 1200, align: 'center', fadeGameplaySound: false };
      const value = cuts(
        [
          [0, 2000],
          [5000, 9000],
        ],
        [transition],
      );
      expect(effectiveTransition(value, 'c1', AT)).toMatchObject({
        kind,
        cut: 2000,
        duration: 1200,
        requested: 1200,
        shortened: false,
      });
    }
  });

  it('shortens a window to twice the shorter clip', () => {
    const value = cuts(
      [
        [0, 800],
        [5000, 9000],
      ],
      [{ kind: 'fade', durationMs: 3000, align: 'center', fadeGameplaySound: false }],
    );
    expect(effectiveTransition(value, 'c1', AT)).toMatchObject({
      kind: 'fade',
      duration: 1600,
      requested: 3000,
      shortened: true,
    });
    const right = cuts(
      [
        [0, 9000],
        [10_000, 10_600],
      ],
      [{ kind: 'crossfade', durationMs: 3000, align: 'center', fadeGameplaySound: false }],
    );
    expect(effectiveTransition(right, 'c1', AT)).toMatchObject({ duration: 1200, shortened: true });
  });

  it('keeps a window out of the one at the clip’s other end: the earlier cut keeps its length', () => {
    const crossfade: Transition = {
      kind: 'crossfade',
      durationMs: 1600,
      align: 'center',
      fadeGameplaySound: false,
    };
    const value = cuts(
      [
        [0, 1000],
        [2000, 3000],
        [4000, 5000],
      ],
      [crossfade, crossfade],
    );
    expect(effectiveTransition(value, 'c1', AT)).toMatchObject({
      duration: 1600,
      shortened: false,
    });
    // c1 lasts 1,000 ms, 800 of which the first window takes.
    expect(effectiveTransition(value, 'c2', AT)).toMatchObject({ duration: 400, shortened: true });
  });

  it('never takes more of a shared middle clip than it has, whatever the two joins are', () => {
    const kinds: Record<string, Transition> = {
      crossfade: { kind: 'crossfade', durationMs: 3000, align: 'center', fadeGameplaySound: false },
      fade: { kind: 'fade', durationMs: 3000, align: 'center', fadeGameplaySound: false },
      fast8: { kind: 'fastForward', speed: 8 },
      fast32: { kind: 'fastForward', speed: 32 },
    };
    // The middle clip lasts 1,000 ms; the gaps (6,000 and 7,000 beatmap ms) are fast-forwardable.
    const ranges: [number, number][] = [
      [0, 4000],
      [10_000, 11_000],
      [18_000, 22_000],
    ];
    for (const [first, second] of Object.entries(kinds).flatMap((a) =>
      Object.entries(kinds).map((b) => [a, b] as const),
    )) {
      const value = cuts(ranges, [first[1], second[1]]);
      const one = effectiveTransition(value, 'c1', AT)!;
      const two = effectiveTransition(value, 'c2', AT)!;
      const label = `${first[0]} then ${second[0]}`;
      // Each window takes half of its length from the middle clip: together at most all of it.
      expect(one.duration / 2 + two.duration / 2, label).toBeLessThanOrEqual(1000 + 1e-9);
      // An earlier cut keeps what it asked for (within its own clip), the later one gives way.
      expect(one.duration, label).toBeLessThanOrEqual(2000 + 1e-9);
      expect(two.duration, label).toBeLessThanOrEqual(2 * (1000 - one.duration / 2) + 1e-9);
    }
  });

  it('plays a length set under two frames as a cut that asked for nothing', () => {
    const value = cuts(
      [
        [0, 2000],
        [5000, 9000],
      ],
      [{ kind: 'fade', durationMs: 200, align: 'center', fadeGameplaySound: false }],
    );
    // At 150 ms per frame, 200 ms is under two frames.
    expect(effectiveTransition(value, 'c1', { facts: PLAY, frameMs: 150 })).toMatchObject({
      kind: 'cut',
      duration: 0,
      requested: 0,
      shortened: false,
    });
  });

  it('plays a transition shortened below two frames as a cut', () => {
    const crossfade: Transition = {
      kind: 'crossfade',
      durationMs: 1990,
      align: 'center',
      fadeGameplaySound: false,
    };
    const value = cuts(
      [
        [0, 1000],
        [2000, 3000],
        [4000, 5000],
      ],
      [crossfade, crossfade],
    );
    expect(effectiveTransition(value, 'c2', AT)).toMatchObject({
      kind: 'cut',
      duration: 0,
      requested: 1990,
      shortened: true,
      speed: null,
    });
    // The window before it keeps its length all the same.
    expect(effectiveTransition(value, 'c1', AT)).toMatchObject({
      kind: 'crossfade',
      duration: 1990,
    });
    // Under two frames of a slower project too.
    const short = cuts(
      [
        [0, 2000],
        [5000, 9000],
      ],
      [{ kind: 'fade', durationMs: 200, align: 'center', fadeGameplaySound: false }],
    );
    expect(effectiveTransition(short, 'c1', { facts: PLAY, frameMs: 101 })).toMatchObject({
      kind: 'cut',
    });
    expect(effectiveTransition(short, 'c1', { facts: PLAY, frameMs: 100 })).toMatchObject({
      kind: 'fade',
    });
  });

  it('gives a fast-forward the length its speed needs, within 400–3,000 ms', () => {
    // 3,000 beatmap ms skipped; at 8× the window plays gap + D of the source in D: D = 3000 / 7.
    const value = cuts(
      [
        [0, 2000],
        [5000, 9000],
      ],
      [{ kind: 'fastForward', speed: 8 }],
    );
    const eight = effectiveTransition(value, 'c1', AT)!;
    expect(eight.kind).toBe('fastForward');
    expect(eight.duration).toBeCloseTo(3000 / 7, 9);
    expect(eight.requested).toBe(eight.duration);
    expect(eight.speed).toBeCloseTo(8, 9);
    // At 32× it would last 97 ms: held at 400 ms, so it plays slower than asked.
    const fast = cuts(
      [
        [0, 2000],
        [5000, 9000],
      ],
      [{ kind: 'fastForward', speed: 32 }],
    );
    expect(effectiveTransition(fast, 'c1', AT)).toMatchObject({
      duration: 400,
      requested: 400,
      shortened: false,
    });
    expect(effectiveTransition(fast, 'c1', AT)!.speed).toBeCloseTo(1 + 3000 / 400, 9);
    // A long gap at 8× would last over 3,000 ms: held at 3,000 ms, faster than asked.
    const long = cuts(
      [
        [0, 4000],
        [64_000, 70_000],
      ],
      [{ kind: 'fastForward', speed: 8 }],
    );
    expect(effectiveTransition(long, 'c1', AT)).toMatchObject({ duration: 3000 });
    expect(effectiveTransition(long, 'c1', AT)!.speed).toBeCloseTo(1 + 60_000 / 3000, 9);
  });

  it('shortens a fast-forward like any other, and plays it faster', () => {
    const value = cuts(
      [
        [0, 600],
        [60_000, 66_000],
      ],
      [{ kind: 'fastForward', speed: 8 }],
    );
    const played = effectiveTransition(value, 'c1', AT)!;
    expect(played).toMatchObject({ duration: 1200, requested: 3000, shortened: true });
    expect(played.speed).toBeCloseTo(1 + 59_400 / 1200, 9);
  });

  it('plays a fast-forward over too short a gap, or backwards, as a cut', () => {
    const fastForward: Transition = { kind: 'fastForward', speed: 16 };
    const short = cuts(
      [
        [0, 2000],
        [2999, 6000],
      ],
      [fastForward],
    );
    expect(effectiveTransition(short, 'c1', AT)).toMatchObject({
      kind: 'cut',
      requested: 0,
      shortened: false,
    });
    const enough = cuts(
      [
        [0, 2000],
        [3000, 6000],
      ],
      [fastForward],
    );
    expect(effectiveTransition(enough, 'c1', AT)!.kind).toBe('fastForward');
    const backwards = cuts(
      [
        [5000, 9000],
        [0, 2000],
      ],
      [fastForward],
    );
    expect(effectiveTransition(backwards, 'c1', AT)!.kind).toBe('cut');
    // The gap is in video time: at 1.5× it needs 1,500 beatmap ms.
    const fast = cuts(
      [
        [0, 3000],
        [4400, 9000],
      ],
      [fastForward],
      1.5,
    );
    expect(effectiveTransition(fast, 'c1', AT)!.kind).toBe('cut');
    const fastEnough = cuts(
      [
        [0, 3000],
        [4500, 9000],
      ],
      [fastForward],
      1.5,
    );
    const played = effectiveTransition(fastEnough, 'c1', AT)!;
    expect(played.kind).toBe('fastForward');
    expect(played.duration).toBe(400);
    expect(played.speed).toBeCloseTo(1 + 1500 / (400 * 1.5), 9);
  });

  it('holds the edge frame where a crossfade’s handle runs past the play', () => {
    // The left clip ends at the play's end; the right one starts at the play's start.
    const value = cuts(
      [
        [99_000, 100_000],
        [0, 3000],
      ],
      [{ kind: 'crossfade', durationMs: 1000, align: 'center', fadeGameplaySound: false }],
    );
    expect(effectiveTransition(value, 'c1', AT)!.hold).toEqual({ left: 500, right: 500 });
    const partly = cuts(
      [
        [98_800, 99_800],
        [300, 3000],
      ],
      [{ kind: 'crossfade', durationMs: 1000, align: 'center', fadeGameplaySound: false }],
    );
    const holds = effectiveTransition(partly, 'c1', AT)!.hold;
    expect(holds.left).toBeCloseTo(300, 9);
    expect(holds.right).toBeCloseTo(200, 9);
    // The fail ends the play for the handles.
    const failed = { facts: facts({ start: 0, end: 100_000, failTime: 99_500 }), frameMs: FRAME };
    const atFail = cuts(
      [
        [98_000, 99_000],
        [5000, 8000],
      ],
      [{ kind: 'crossfade', durationMs: 2000, align: 'center', fadeGameplaySound: false }],
    );
    expect(effectiveTransition(atFail, 'c1', failed)!.hold.left).toBeCloseTo(500, 9);
    // A fade uses only the clips' own pictures.
    const fade = cuts(
      [
        [99_000, 100_000],
        [0, 3000],
      ],
      [{ kind: 'fade', durationMs: 1000, align: 'center', fadeGameplaySound: false }],
    );
    expect(effectiveTransition(fade, 'c1', AT)!.hold).toEqual({ left: 0, right: 0 });
  });

  it('has no join where a clip is disabled, not gameplay, not touching, or the first', () => {
    const value = cuts(
      [
        [0, 2000],
        [5000, 9000],
      ],
      [{ kind: 'fade', durationMs: 600, align: 'center', fadeGameplaySound: false }],
    );
    expect(effectiveTransition(value, 'c0', AT)).toBe(null);
    expect(effectiveTransition(value, 'nothing', AT)).toBe(null);
    value.video[0]!.clips[0]!.disabled = true;
    expect(effectiveTransition(value, 'c1', AT)).toBe(null);
    const apart = timeline({
      video: [
        videoTrack('v', [
          element('e', 'x', 0, 2000),
          gameplay('g', 2000, 0, 1000, {
            transitionIn: {
              kind: 'fade',
              durationMs: 600,
              align: 'center',
              fadeGameplaySound: false,
            },
          }),
        ]),
      ],
    });
    expect(effectiveTransition(apart, 'g', AT)).toBe(null);
  });

  it('is the same for the same time line', () => {
    const value = cuts(
      [
        [0, 1000],
        [2000, 3000],
        [4000, 5000],
      ],
      [
        { kind: 'crossfade', durationMs: 1700, align: 'center', fadeGameplaySound: false },
        { kind: 'fastForward', speed: 16 },
      ],
    );
    expect(effectiveTransition(value, 'c2', AT)).toStrictEqual(
      effectiveTransition(structuredClone(value), 'c2', AT),
    );
  });
});
