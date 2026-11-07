import { describe, expect, it } from 'vitest';
import type { EditTimeline, Transition } from '../src/edit/edit-timeline.ts';
import { facts, gameplay, timeline, videoTrack } from './edit-fixtures.ts';
import { FRAME, input, kinds, layersAt, ofKind } from './edit-plan-fixtures.ts';

/** a: beatmap [0, 10 000] at 0; b: beatmap [20 000, 30 000] at 10 000, joined by `transition`. */
function joined(transition: Transition, extra: Partial<EditTimeline> = {}) {
  return input(
    timeline({
      video: [
        videoTrack('main', [
          gameplay('a', 0, 0, 10_000),
          gameplay('b', 10_000, 20_000, 30_000, { transitionIn: transition }),
        ]),
      ],
      ...extra,
    }),
  );
}

/** Eases like the plan (quadratic in and out), written out so that the tests do not share its code. */
const ease = (u: number) => (u < 0.5 ? 2 * u * u : 1 - (2 - 2 * u) ** 2 / 2);

describe('framePlanAt: a cut', () => {
  it('changes the clip at the cut and draws one play', () => {
    const value = joined({ kind: 'cut' });
    expect(ofKind(layersAt(value, 10_000 - FRAME), 'play')[0]).toMatchObject({ clipId: 'a' });
    expect(layersAt(value, 10_000 - FRAME)).toHaveLength(1);
    expect(ofKind(layersAt(value, 10_000), 'play')[0]).toMatchObject({ clipId: 'b', time: 20_000 });
    expect(layersAt(value, 10_000)).toHaveLength(1);
  });

  it('plays a transition shortened under two frames as a cut', () => {
    const value = joined({
      kind: 'fade',
      durationMs: 20,
      align: 'center',
      fadeGameplaySound: false,
    });
    expect(kinds(layersAt(value, 10_000 - 1))).toEqual(['play']);
    expect(kinds(layersAt(value, 10_000 + 1))).toEqual(['play']);
  });
});

describe('framePlanAt: a fade', () => {
  // The window is [9500, 10 500).
  const value = joined({
    kind: 'fade',
    durationMs: 1000,
    align: 'center',
    fadeGameplaySound: false,
  });
  const black = (t: number) => ofKind(layersAt(value, t), 'cover')[0]!;

  it('draws the play with no cover before the window', () => {
    expect(kinds(layersAt(value, 9499))).toEqual(['play']);
  });

  it('puts black over a, then over b, right after the play layer', () => {
    expect(kinds(layersAt(value, 9500))).toEqual(['play', 'cover']);
    expect(black(9500).cover).toEqual({ kind: 'black', opacity: 0 });
    expect(black(9750).cover).toEqual({ kind: 'black', opacity: ease(0.5) });
    const last = 10_000 - FRAME;
    const u = (last - 9500) / 1000;
    expect(black(last).cover).toEqual({ kind: 'black', opacity: ease(2 * u) });
    expect(ofKind(layersAt(value, last), 'play')[0]).toMatchObject({ clipId: 'a', time: last });
    expect(black(10_000).cover).toEqual({ kind: 'black', opacity: 1 });
    expect(ofKind(layersAt(value, 10_000), 'play')[0]).toMatchObject({ clipId: 'b', time: 20_000 });
    expect(black(10_250).cover).toEqual({ kind: 'black', opacity: ease(0.5) });
    expect(ofKind(layersAt(value, 10_250), 'play')[0]).toMatchObject({ clipId: 'b', time: 20_250 });
    expect(kinds(layersAt(value, 10_500))).toEqual(['play']);
    expect(ofKind(layersAt(value, 10_500), 'play')[0]).toMatchObject({ clipId: 'b', time: 20_500 });
  });

  it('covers with the placement of the clip drawn under it', () => {
    const [play, cover] = layersAt(value, 9800);
    expect(cover).toMatchObject({ kind: 'cover', track: 0 });
    expect((cover as { placement: unknown }).placement).toStrictEqual(
      (play as { placement: unknown }).placement,
    );
  });
});

describe('framePlanAt: a crossfade', () => {
  const value = joined({
    kind: 'crossfade',
    durationMs: 1000,
    align: 'center',
    fadeGameplaySound: false,
  });

  it('draws a and b with b above, b mixed in by the eased progress', () => {
    expect(kinds(layersAt(value, 9499))).toEqual(['play']);
    const start = ofKind(layersAt(value, 9500), 'play');
    expect(start.map((layer) => layer.clipId)).toEqual(['a', 'b']);
    // b plays its handle: 500 ms before its in point.
    expect(start.map((layer) => layer.time)).toEqual([9500, 19_500]);
    expect(start.map((layer) => layer.mix)).toEqual([1, 0]);
    const last = 10_000 - FRAME;
    const u = (last - 9500) / 1000;
    const before = ofKind(layersAt(value, last), 'play');
    expect(before.map((layer) => layer.mix)).toEqual([1, ease(u)]);
    const at = ofKind(layersAt(value, 10_000), 'play');
    expect(at.map((layer) => layer.time)).toEqual([10_000, 20_000]);
    expect(at.map((layer) => layer.mix)).toEqual([1, 0.5]);
    const after = ofKind(layersAt(value, 10_250), 'play');
    // a plays on past its out point; its handle is the 500 ms after it.
    expect(after.map((layer) => layer.time)).toEqual([10_250, 20_250]);
    expect(after[1]!.mix).toBe(ease(0.75));
    expect(kinds(layersAt(value, 10_500))).toEqual(['play']);
    expect(ofKind(layersAt(value, 10_500), 'play')[0]!.clipId).toBe('b');
  });

  it('gives a and b a session each', () => {
    const [below, above] = ofKind(layersAt(value, 10_000), 'play');
    expect([below!.session, above!.session]).toEqual(['a', 'b']);
  });

  it('holds the frame where a handle runs out of the play', () => {
    const edges = input(
      joined({ kind: 'crossfade', durationMs: 1000, align: 'center', fadeGameplaySound: false })
        .timeline,
      // The play ends 300 ms after a's out point and starts 100 ms before b's in point... on the
      // other side: b's in point is 20 000, so its handle reaches 19 500; the play starts at 19 800.
      { facts: facts({ start: 19_800, end: 10_300 + 20_000 }) },
    );
    const start = ofKind(layersAt(edges, 9500), 'play');
    expect(start[1]!.time).toBe(19_800);
    const late = ofKind(layersAt(edges, 10_450), 'play');
    // a would be at 10 450 beatmap ms, inside the play... which starts at 19 800, so it is held.
    expect(late[0]!.time).toBe(19_800);
    const ending = input(
      joined({ kind: 'crossfade', durationMs: 1000, align: 'center', fadeGameplaySound: false })
        .timeline,
      {
        facts: facts({ start: 0, end: 10_300 }),
      },
    );
    expect(ofKind(layersAt(ending, 10_450), 'play')[0]!.time).toBe(10_300);
    expect(ofKind(layersAt(ending, 10_200), 'play')[0]!.time).toBe(10_200);
  });
});

describe('framePlanAt: a fast-forward', () => {
  // 10 000 beatmap ms skipped at 8×: 10 000 / 7 ms, a window of ± 714.29 ms about 10 000.
  const length = 10_000 / 7;
  const value = joined({ kind: 'fastForward', speed: 8 });
  const from = 10_000 - length / 2;
  const source = (t: number) => ofKind(layersAt(value, t), 'play')[0]!;

  it('runs the source time from a to b over the window, one play with ghosts', () => {
    expect(kinds(layersAt(value, from - 1))).toEqual(['play']);
    expect(source(from - 1).ghost).toBeNull();
    const a = 10_000 - (length / 2) * 1;
    const b = 20_000 + (length / 2) * 1;
    expect(kinds(layersAt(value, from))).toEqual(['play']);
    expect(source(from).time).toBeCloseTo(a, 9);
    expect(source(10_000).time).toBeCloseTo((a + b) / 2, 9);
    expect(source(from).ghost!.step).toBeCloseTo(72, 9);
    expect(source(from).ghost!.speed).toBeCloseTo(8, 9);
    const near = source(10_000 + length / 2 - 1);
    expect(near.time).toBeCloseTo(b - 8, 6);
    expect(kinds(layersAt(value, 10_000 + length / 2 + 0.5))).toEqual(['play']);
    expect(source(10_000 + length / 2 + 0.5).ghost).toBeNull();
    expect(source(10_000 + length / 2 + 0.5).time).toBeCloseTo(20_000 + length / 2 + 0.5, 6);
  });

  it('caps the ghost step', () => {
    // Skipping 60 000 beatmap ms at 32×: the beatmap runs 32 ms per video ms, 288 ms of ghost step.
    const far = input(
      timeline({
        video: [
          videoTrack('main', [
            gameplay('a', 0, 0, 10_000),
            gameplay('b', 10_000, 70_000, 80_000, {
              transitionIn: { kind: 'fastForward', speed: 32 },
            }),
          ]),
        ],
      }),
    );
    const layer = ofKind(layersAt(far, 10_000), 'play')[0]!;
    expect(layer.ghost).toMatchObject({ step: 180 });
    expect(layer.ghost!.speed).toBeCloseTo(32, 9);
  });

  it('plays a fast-forward over a short gap as a cut', () => {
    const short = input(
      timeline({
        video: [
          videoTrack('main', [
            gameplay('a', 0, 0, 10_000),
            gameplay('b', 10_000, 10_500, 20_000, {
              transitionIn: { kind: 'fastForward', speed: 8 },
            }),
          ]),
        ],
      }),
    );
    expect(kinds(layersAt(short, 9_990))).toEqual(['play']);
    expect(ofKind(layersAt(short, 10_000), 'play')[0]).toMatchObject({ clipId: 'b', ghost: null });
  });
});

describe('framePlanAt: a time skip', () => {
  // The window is [9500, 10 500); the dimming is in over the first 200 ms and out over the last.
  const value = joined({ kind: 'timeJump', durationMs: 1000 });
  const parts = (t: number) => {
    const layers = layersAt(value, t);
    return { play: ofKind(layers, 'play')[0]!, cover: ofKind(layers, 'cover')[0] };
  };

  it('freezes a at the start of the window, then b at its end, under a dimmed card', () => {
    expect(parts(9499).cover).toBeUndefined();
    const start = parts(9500);
    expect(start.play).toMatchObject({ clipId: 'a', time: 9500 });
    expect(start.cover).toMatchObject({
      kind: 'cover',
      cover: { kind: 'timeJump', dim: 0, skippedFrom: 10_000, skippedTo: 20_000, progress: 0 },
    });
    expect(parts(9600).cover!.cover).toMatchObject({ dim: 0.5, progress: 0.1 });
    expect(parts(9800)).toMatchObject({ play: { clipId: 'a', time: 9500 } });
    expect(parts(9800).cover!.cover).toMatchObject({ dim: 1, progress: 0.3 });
    expect(parts(10_000 - FRAME).play).toMatchObject({ clipId: 'a', time: 9500 });
    expect(parts(10_000).play).toMatchObject({ clipId: 'b', time: 20_500 });
    expect(parts(10_300).play).toMatchObject({ clipId: 'b', time: 20_500 });
    expect(parts(10_400).cover!.cover).toMatchObject({ progress: 0.9 });
    expect((parts(10_400).cover!.cover as { dim: number }).dim).toBeCloseTo(0.5, 12);
    expect(parts(10_500).cover).toBeUndefined();
    expect(parts(10_500).play).toMatchObject({ clipId: 'b', time: 20_500 });
    expect(parts(10_516 + 2 / 3).play.time).toBeCloseTo(20_516 + 2 / 3, 9);
  });
});

describe('framePlanAt: windows shortened by their clips', () => {
  it('shortens a window to twice the shorter clip', () => {
    // a lasts 800 ms; the 3 s fade is 1600 ms, [0, 1600) about the cut at 800.
    const value = input(
      timeline({
        video: [
          videoTrack('main', [
            gameplay('a', 0, 0, 800),
            gameplay('b', 800, 5000, 9000, {
              transitionIn: {
                kind: 'fade',
                durationMs: 3000,
                align: 'center',
                fadeGameplaySound: false,
              },
            }),
          ]),
        ],
      }),
    );
    expect(ofKind(layersAt(value, 0), 'cover')[0]!.cover).toEqual({ kind: 'black', opacity: 0 });
    expect(ofKind(layersAt(value, 800), 'cover')[0]!.cover).toEqual({ kind: 'black', opacity: 1 });
    expect(ofKind(layersAt(value, 1599), 'cover')).toHaveLength(1);
    expect(ofKind(layersAt(value, 1600), 'cover')).toHaveLength(0);
  });

  it('gives way to the window before: the earlier cut keeps its length', () => {
    // a, b, c each 1000 ms; fades of 1000 at both cuts: [500, 1500) and then c's must start at 1500.
    const value = input(
      timeline({
        video: [
          videoTrack('main', [
            gameplay('a', 0, 0, 1000),
            gameplay('b', 1000, 5000, 6000, {
              transitionIn: {
                kind: 'fade',
                durationMs: 1000,
                align: 'center',
                fadeGameplaySound: false,
              },
            }),
            gameplay('c', 2000, 9000, 10_000, {
              transitionIn: {
                kind: 'fade',
                durationMs: 1000,
                align: 'center',
                fadeGameplaySound: false,
              },
            }),
          ]),
        ],
      }),
    );
    // The second window is [1500, 2500) → b has 1000 − 500 = 500 left, so it is 1000 long: it fits.
    // 1499 is still the first window, a thousandth from its end.
    expect(ofKind(layersAt(value, 1499), 'cover')[0]!.cover).toEqual({
      kind: 'black',
      opacity: ease(1 - Math.abs(2 * 0.999 - 1)),
    });
    expect(ofKind(layersAt(value, 1500), 'cover')[0]!.cover).toEqual({ kind: 'black', opacity: 0 });
    expect(ofKind(layersAt(value, 2000), 'cover')[0]!.cover).toEqual({ kind: 'black', opacity: 1 });
  });

  it('draws no window next to a disabled clip', () => {
    const value = input(
      timeline({
        video: [
          videoTrack('main', [
            gameplay('a', 0, 0, 10_000),
            gameplay('b', 10_000, 20_000, 30_000, {
              disabled: true,
              transitionIn: {
                kind: 'crossfade',
                durationMs: 1000,
                align: 'center',
                fadeGameplaySound: false,
              },
            }),
          ]),
        ],
      }),
    );
    expect(kinds(layersAt(value, 9800))).toEqual(['play']);
    expect(layersAt(value, 10_200)).toEqual([]);
  });

  it('draws a window on a track that is not the first', () => {
    const value = input(
      timeline({
        video: [
          videoTrack('under', [gameplay('u', 0, 0, 20_000)]),
          joined({ kind: 'crossfade', durationMs: 1000, align: 'center', fadeGameplaySound: false })
            .timeline.video[0]!,
        ],
      }),
    );
    const plays = ofKind(layersAt(value, 10_000), 'play');
    expect(plays.map((layer) => [layer.clipId, layer.track])).toEqual([
      ['u', 0],
      ['a', 1],
      ['b', 1],
    ]);
  });
});
