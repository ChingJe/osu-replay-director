import { describe, expect, it } from 'vitest';
import type { EditTimeline, Transition } from '../src/edit/edit-timeline.ts';
import { hudBlendAt } from '../src/edit/frame-plan.ts';
import type { HudContinuity } from '../src/edit/play-facts.ts';
import { facts, fail, gameplay, scene, timeline, videoTrack } from './edit-fixtures.ts';

const FRAME = 1000 / 60;
const PLAY = facts({ start: 0, end: 100_000 });
const AT = { facts: PLAY, frameMs: FRAME };

/** Two 10 s clips, [0, 10 000] then [20 000, 30 000] of the beatmap, joined by `transition` at 10 000 ms. */
function joined(transition: Transition, hudContinuity: HudContinuity = 'continue'): EditTimeline {
  return timeline({
    hudContinuity,
    video: [
      videoTrack('v', [
        gameplay('a', 0, 0, 10_000),
        gameplay('b', 10_000, 20_000, 30_000, { transitionIn: transition }),
      ]),
    ],
  });
}

const blend = (value: EditTimeline, t: number) => hudBlendAt(value, 0, t, AT);

describe('hudBlendAt after a cut', () => {
  const value = joined({ kind: 'cut' });

  it('shows the HUD in full before the cut', () => {
    expect(blend(value, 5000)).toEqual({ opacity: 1, carry: null });
    expect(blend(value, 9999)).toEqual({ opacity: 1, carry: null });
  });

  it('runs the numbers from the last values of the clip before over 450 ms', () => {
    expect(blend(value, 10_000)).toEqual({ opacity: 1, carry: { from: 10_000, amount: 0 } });
    expect(blend(value, 10_225)).toEqual({ opacity: 1, carry: { from: 10_000, amount: 0.5 } });
    const early = blend(value, 10_090).carry!;
    // eased: 2u² with u = 0.2
    expect(early.amount).toBeCloseTo(2 * 0.2 ** 2, 12);
    expect(blend(value, 10_449.9).carry!.amount).toBeGreaterThan(0.999);
    expect(blend(value, 10_450)).toEqual({ opacity: 1, carry: null });
    expect(blend(value, 12_000)).toEqual({ opacity: 1, carry: null });
  });

  it('hides the HUD at the cut and fades it back in over 300 ms with `hide`', () => {
    const hidden = joined({ kind: 'cut' }, 'hide');
    expect(blend(hidden, 9999)).toEqual({ opacity: 1, carry: null });
    expect(blend(hidden, 10_000)).toEqual({ opacity: 0, carry: null });
    expect(blend(hidden, 10_150)).toEqual({ opacity: 0.5, carry: null });
    expect(blend(hidden, 10_300)).toEqual({ opacity: 1, carry: null });
    expect(blend(hidden, 11_000)).toEqual({ opacity: 1, carry: null });
  });

  it('runs the numbers from a time within the play when the clip before ends past it', () => {
    const clipped = { facts: facts({ start: 0, end: 9000 }), frameMs: FRAME };
    expect(hudBlendAt(value, 0, 10_100, clipped).carry!.from).toBe(9000);
    const failing = { facts: facts({ start: 0, end: 20_000, failTime: 8000 }), frameMs: FRAME };
    expect(hudBlendAt(value, 0, 10_100, failing).carry!.from).toBe(8000);
  });

  it('treats a transition shortened below two frames as a cut', () => {
    const short = timeline({
      video: [
        videoTrack('v', [
          gameplay('a', 0, 0, 10_000),
          gameplay('b', 10_000, 20_000, 30_000, {
            transitionIn: {
              kind: 'fade',
              durationMs: 20,
              align: 'center',
              fadeGameplaySound: false,
            },
          }),
        ]),
      ],
    });
    expect(blend(short, 10_000).carry).toEqual({ from: 10_000, amount: 0 });
  });
});

describe('hudBlendAt across a fade', () => {
  const value = joined({
    kind: 'fade',
    durationMs: 1000,
    align: 'center',
    fadeGameplaySound: false,
  });

  it('multiplies the HUD by one minus the black, and runs the numbers over the second half', () => {
    expect(blend(value, 9499)).toEqual({ opacity: 1, carry: null });
    expect(blend(value, 9500)).toEqual({ opacity: 1, carry: null });
    expect(blend(value, 9750)).toEqual({ opacity: 0.5, carry: null });
    expect(blend(value, 10_000)).toEqual({ opacity: 0, carry: { from: 10_000, amount: 0 } });
    expect(blend(value, 10_250)).toEqual({ opacity: 0.5, carry: { from: 10_000, amount: 0.5 } });
    expect(blend(value, 10_500)).toEqual({ opacity: 1, carry: null });
  });

  it('fades the HUD out over 300 ms of the window and back in over 300 ms after it with `hide`', () => {
    const hidden = joined(
      { kind: 'fade', durationMs: 1000, align: 'center', fadeGameplaySound: false },
      'hide',
    );
    expect(blend(hidden, 9400)).toEqual({ opacity: 1, carry: null });
    expect(blend(hidden, 9500)).toEqual({ opacity: 1, carry: null });
    // 150 ms into the window: out ramp 0.5, black ease(0.3) = 2 · 0.09 = 0.18.
    expect(blend(hidden, 9650).opacity).toBeCloseTo(0.5 * (1 - 0.18), 12);
    expect(blend(hidden, 9800)).toEqual({ opacity: 0, carry: null });
    expect(blend(hidden, 10_000)).toEqual({ opacity: 0, carry: null });
    expect(blend(hidden, 10_499)).toEqual({ opacity: 0, carry: null });
    expect(blend(hidden, 10_500)).toEqual({ opacity: 0, carry: null });
    expect(blend(hidden, 10_650)).toEqual({ opacity: 0.5, carry: null });
    expect(blend(hidden, 10_800)).toEqual({ opacity: 1, carry: null });
  });

  it('shortens the out ramp to half of a short window', () => {
    const hidden = joined(
      { kind: 'fade', durationMs: 400, align: 'center', fadeGameplaySound: false },
      'hide',
    );
    // Window [9800, 10 200): the ramp is 200 ms long, so it is gone at the centre.
    expect(blend(hidden, 10_000).opacity).toBe(0);
    expect(blend(hidden, 9900).opacity).toBeCloseTo(0.5 * (1 - 0.5), 12);
  });
});

describe('hudBlendAt across a crossfade', () => {
  const value = joined({
    kind: 'crossfade',
    durationMs: 1000,
    align: 'center',
    fadeGameplaySound: false,
  });

  it('keeps the HUD and runs the numbers from the left clip to the right over the second half', () => {
    expect(blend(value, 9500)).toEqual({ opacity: 1, carry: null });
    expect(blend(value, 9999)).toEqual({ opacity: 1, carry: null });
    expect(blend(value, 10_000)).toEqual({ opacity: 1, carry: { from: 10_000, amount: 0 } });
    expect(blend(value, 10_250)).toEqual({ opacity: 1, carry: { from: 10_000, amount: 0.5 } });
    expect(blend(value, 10_500)).toEqual({ opacity: 1, carry: null });
  });

  it('hides the HUD for the window with `hide`, then fades it back in', () => {
    const hidden = joined(
      { kind: 'crossfade', durationMs: 1000, align: 'center', fadeGameplaySound: false },
      'hide',
    );
    expect(blend(hidden, 9500)).toEqual({ opacity: 1, carry: null });
    expect(blend(hidden, 9650)).toEqual({ opacity: 0.5, carry: null });
    expect(blend(hidden, 9800)).toEqual({ opacity: 0, carry: null });
    expect(blend(hidden, 10_400)).toEqual({ opacity: 0, carry: null });
    expect(blend(hidden, 10_650)).toEqual({ opacity: 0.5, carry: null });
  });
});

describe('hudBlendAt across a fast-forward', () => {
  // The skipped 10 000 beatmap ms at 8×: 10 000 / 7 ≈ 1428.6 ms.
  const length = 10_000 / 7;

  it('keeps the HUD without a carry: its numbers read the running source time', () => {
    const value = joined({ kind: 'fastForward', speed: 8 });
    expect(blend(value, 10_000 - length / 2 + 1)).toEqual({ opacity: 1, carry: null });
    expect(blend(value, 10_000)).toEqual({ opacity: 1, carry: null });
    expect(blend(value, 10_000 + length / 2 + 1)).toEqual({ opacity: 1, carry: null });
  });

  it('hides the HUD for the window with `hide`', () => {
    const hidden = joined({ kind: 'fastForward', speed: 8 }, 'hide');
    expect(blend(hidden, 10_000 - length / 2 + 400).opacity).toBe(0);
    expect(blend(hidden, 10_000).opacity).toBe(0);
    expect(blend(hidden, 10_000 + length / 2 + 150).opacity).toBe(0.5);
  });
});

describe('hudBlendAt across a time skip', () => {
  it('follows the dimming whatever the continuity: 1 − dim', () => {
    for (const continuity of ['continue', 'hide'] as const) {
      const value = joined({ kind: 'timeJump', durationMs: 1000 }, continuity);
      // Window [9500, 10 500): the dimming rises over its first fifth (200 ms) and falls over its last.
      expect(blend(value, 9499)).toEqual({ opacity: 1, carry: null });
      expect(blend(value, 9500)).toEqual({ opacity: 1, carry: null });
      expect(blend(value, 9600).opacity).toBeCloseTo(0.5, 12);
      expect(blend(value, 9700).opacity).toBeCloseTo(0, 12);
      expect(blend(value, 10_000)).toEqual({ opacity: 0, carry: null });
      expect(blend(value, 10_400).opacity).toBeCloseTo(0.5, 12);
      expect(blend(value, 10_500)).toEqual({ opacity: 1, carry: null });
      expect(blend(value, 10_700)).toEqual({ opacity: 1, carry: null });
    }
  });
});

describe('hudBlendAt without a play', () => {
  it('shows no HUD on a card, a failure effect or empty time', () => {
    const value = timeline({
      video: [
        videoTrack('v', [scene('card', 0, 2000), fail('fx', 2000), gameplay('p', 5000, 0, 5000)]),
      ],
    });
    expect(blend(value, 1000)).toEqual({ opacity: 0, carry: null });
    expect(blend(value, 2500)).toEqual({ opacity: 0, carry: null });
    expect(blend(value, 4000)).toEqual({ opacity: 0, carry: null });
    expect(blend(value, 6000)).toEqual({ opacity: 1, carry: null });
    expect(blend(value, 99_000)).toEqual({ opacity: 0, carry: null });
  });

  it('starts a play after a gap again without rolling numbers', () => {
    const value = timeline({
      video: [videoTrack('v', [gameplay('a', 0, 0, 5000), gameplay('b', 6000, 9000, 14_000)])],
    });
    expect(blend(value, 6000)).toEqual({ opacity: 1, carry: null });
  });

  it('has no join next to a disabled clip', () => {
    const value = joined({ kind: 'cut' });
    value.video[0]!.clips[0]!.disabled = true;
    expect(blend(value, 10_000)).toEqual({ opacity: 1, carry: null });
    expect(blend(value, 5000)).toEqual({ opacity: 0, carry: null });
  });

  it('refuses a track that does not exist', () => {
    expect(() => hudBlendAt(joined({ kind: 'cut' }), 3, 0, AT)).toThrow(RangeError);
  });
});

describe('hudBlendAt on a clip still settling when the next window starts', () => {
  it('multiplies the fade-in of the earlier join into the window', () => {
    // a → b (cut) at 1000, b → c (fade 400) at 1400: the cut's 300 ms HUD fade-in is still running
    // when the fade's window starts at 1200.
    const value = timeline({
      hudContinuity: 'hide',
      video: [
        videoTrack('v', [
          gameplay('a', 0, 0, 1000),
          gameplay('b', 1000, 5000, 5400, { transitionIn: { kind: 'cut' } }),
          gameplay('c', 1400, 9000, 12_000, {
            transitionIn: {
              kind: 'crossfade',
              durationMs: 400,
              align: 'center',
              fadeGameplaySound: false,
            },
          }),
        ]),
      ],
    });
    // At 1200 (the window's start): out ramp 1, the cut's fade-in is 200/300.
    expect(blend(value, 1200).opacity).toBeCloseTo(200 / 300, 12);
  });
});
