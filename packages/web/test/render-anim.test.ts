import { describe, expect, it } from 'vitest';
import type { HitObject } from '@ord/core';
import type { PointJudgement } from '../src/render/types.ts';
import { formatScore, formatSkinAccuracy, scoreDigits } from '../src/render/font-layout.ts';
import {
  VIEW_LEAD_TIME,
  aliveRange,
  followPointLifetimes,
  hasFollowPoints,
  isAlive,
  objectLifetimes,
} from '../src/render/lifetime.ts';
import {
  HIT_FADE_OUT,
  SHAKE_AMOUNT,
  SHAKE_DURATION,
  appearAlpha,
  approachCircleAlpha,
  approachCircleScale,
  circlePiece,
  createCirclePieceState,
  earlyFadeOf,
  fadesEarly,
  shakeOffset,
} from '../src/render/anim/circle.ts';
import type { EarlyFade } from '../src/render/anim/circle.ts';
import { followCircle, followCircleEvents } from '../src/render/anim/follow-circle.ts';
import {
  followPoint,
  followPointCount,
  followPointFadeOutTime,
  followPointFraction,
  followPointPreempt,
} from '../src/render/anim/follow-points.ts';
import {
  JUDGEMENT_DURATION,
  MISS_MAX_ROTATION,
  createJudgementState,
  judgement,
  seededUnit,
  shownJudgement,
} from '../src/render/anim/judgement.ts';
import {
  createSliderEndState,
  sliderBodyAlpha,
  sliderEnd,
  sliderEndAppearTime,
  sliderTick,
  sliderTickAppearTime,
  visibleSpanEnds,
} from '../src/render/anim/slider.ts';
import {
  spinnerAlpha,
  spinnerApproachScale,
  spinnerBonusLook,
  spinnerClear,
  spinnerSpinAlpha,
} from '../src/render/anim/spinner.ts';

// An object at 10 000 ms with AR 9-like timing.
const TIME = 10000;
const PREEMPT = 600;
const FADE_IN = 400;
const APPEAR = TIME - PREEMPT;

/** What happened to a piece or a slider point. */
const Pending: PointJudgement = null;
const Hit: PointJudgement = true;
const Missed: PointJudgement = false;

describe('appearing', () => {
  it('fades in from time - preempt over fadeIn and stays', () => {
    expect(appearAlpha(APPEAR - 1, APPEAR, PREEMPT, FADE_IN, false)).toBe(0);
    expect(appearAlpha(APPEAR, APPEAR, PREEMPT, FADE_IN, false)).toBe(0);
    expect(appearAlpha(APPEAR + 200, APPEAR, PREEMPT, FADE_IN, false)).toBeCloseTo(0.5);
    expect(appearAlpha(APPEAR + 400, APPEAR, PREEMPT, FADE_IN, false)).toBe(1);
    expect(appearAlpha(TIME + 5000, APPEAR, PREEMPT, FADE_IN, false)).toBe(1);
  });

  it('Hidden: in over 0.4 preempt, out over the next 0.3 preempt', () => {
    const alpha = (t: number): number => appearAlpha(t, APPEAR, PREEMPT, FADE_IN, true);
    expect(alpha(APPEAR + 120)).toBeCloseTo(0.5);
    expect(alpha(APPEAR + 240)).toBeCloseTo(1);
    expect(alpha(APPEAR + 240 + 90)).toBeCloseTo(0.5);
    expect(alpha(APPEAR + 420)).toBeCloseTo(0);
    expect(alpha(TIME)).toBe(0);
  });

  it('shrinks the approach circle from 4x to 1x at the hit time', () => {
    expect(approachCircleScale(APPEAR, TIME, PREEMPT)).toBe(4);
    expect(approachCircleScale(APPEAR - 100, TIME, PREEMPT)).toBe(4);
    expect(approachCircleScale(TIME - 300, TIME, PREEMPT)).toBeCloseTo(2.5);
    expect(approachCircleScale(TIME, TIME, PREEMPT)).toBe(1);
    expect(approachCircleScale(TIME + 50, TIME, PREEMPT)).toBe(1);
  });

  it('hides the approach circle before it appears and from the hit time on', () => {
    expect(approachCircleAlpha(APPEAR - 1, TIME, PREEMPT, FADE_IN)).toBe(0);
    expect(approachCircleAlpha(APPEAR + 300, TIME, PREEMPT, FADE_IN)).toBeCloseTo(0.5);
    // Fades in over min(2 * fadeIn, preempt).
    expect(approachCircleAlpha(TIME - 1, TIME, PREEMPT, FADE_IN)).toBeCloseTo(1, 2);
    expect(approachCircleAlpha(TIME, TIME, PREEMPT, FADE_IN)).toBe(0);
  });
});

describe('hit circle', () => {
  const state = createCirclePieceState();
  const piece = (
    t: number,
    judged: PointJudgement,
    judgedTime: number,
    hidden = false,
    modern = true,
    fade: EarlyFade | null = null,
  ) => ({
    ...circlePiece(state, t, APPEAR, PREEMPT, FADE_IN, hidden, judged, judgedTime, modern, fade),
  });

  it('is fully shown while pending, even after its time', () => {
    expect(piece(TIME + 100, Pending, 0)).toEqual({
      alpha: 1,
      scale: 1,
      numberAlpha: 1,
      numberScale: 1,
    });
  });

  it('grows to 1.4x and fades over 240 ms when hit', () => {
    const half = piece(TIME + 120, Hit, TIME);
    expect(half.alpha).toBeCloseTo(0.5);
    expect(half.scale).toBeGreaterThan(1.2);
    expect(half.scale).toBeLessThan(1.4);
    const done = piece(TIME + HIT_FADE_OUT, Hit, TIME);
    expect(done.alpha).toBe(0);
    expect(done.scale).toBeCloseTo(1.4);
  });

  it('fades the number quickly without scaling on skins >= 2.0, with the circle on older ones', () => {
    const modern = piece(TIME + 30, Hit, TIME);
    expect(modern.numberAlpha).toBeCloseTo(0.5);
    expect(modern.numberScale).toBe(1);
    expect(piece(TIME + 60, Hit, TIME).numberAlpha).toBe(0);
    const old = piece(TIME + 30, Hit, TIME, false, false);
    expect(old.numberAlpha).toBeCloseTo(old.alpha);
    expect(old.numberScale).toBeCloseTo(old.scale);
  });

  it('fades over 100 ms without growing when missed', () => {
    const half = piece(TIME + 150, Missed, TIME + 100);
    expect(half.alpha).toBeCloseTo(0.5);
    expect(half.scale).toBe(1);
    expect(piece(TIME + 200, Missed, TIME + 100).alpha).toBe(0);
  });

  describe("under lazer's Classic mod", () => {
    // Ok window 70, Meh window 110: the circle fades out from 70 to 110 ms after its time.
    const fade: EarlyFade = { start: TIME + 70, duration: 40 };

    it('fades a circle that is not hit between its Ok and Meh windows', () => {
      expect(piece(TIME + 70, Pending, 0, false, true, fade).alpha).toBe(1);
      expect(piece(TIME + 90, Pending, 0, false, true, fade).alpha).toBeCloseTo(0.5);
      expect(piece(TIME + 110, Pending, 0, false, true, fade).alpha).toBe(0);
    });

    it('has nothing left to fade when the miss comes, so the miss adds no fade of its own', () => {
      expect(piece(TIME + 110, Missed, TIME + 110, false, true, fade).alpha).toBe(0);
      // A miss judged early goes on along the fade, not along a fade of its own from there.
      expect(piece(TIME + 105, Missed, TIME + 90, false, true, fade).alpha).toBeCloseTo(0.125);
      // Without the mod the same miss fades over 100 ms after it.
      expect(piece(TIME + 160, Missed, TIME + 110).alpha).toBeCloseTo(0.5);
    });

    it('leaves a circle hit before the Ok window alone', () => {
      expect(piece(TIME + 120, Hit, TIME, false, true, fade).alpha).toBeCloseTo(0.5);
    });
  });

  it('has the early fade for lazer with Classic and not under Hidden or for stable', () => {
    const lazer = (...acronyms: string[]) => ({
      client: 'lazer' as const,
      mods: acronyms.map((acronym) => ({ acronym })),
    });
    expect(fadesEarly(lazer('CL'))).toBe(true);
    expect(fadesEarly(lazer())).toBe(false);
    expect(fadesEarly(lazer('CL', 'HD'))).toBe(false);
    expect(fadesEarly({ client: 'stable', mods: [{ acronym: 'CL' }] })).toBe(false);
    const window = { ok: 70, meh: 110 };
    const out: EarlyFade = { start: 0, duration: 0 };
    expect(earlyFadeOf(out, window, 1000)).toEqual({ start: 1070, duration: 40 });
    expect(earlyFadeOf(out, null, 1000)).toBeNull();
  });

  it('ignores a judgement that lies in the future (after seeking back)', () => {
    expect(piece(TIME - 100, Hit, TIME).alpha).toBe(1);
    expect(piece(TIME - 100, Hit, TIME).scale).toBe(1);
  });

  it('starts the hit animation from the alpha at the judgement (early hit while fading in)', () => {
    const early = piece(APPEAR + 200, Hit, APPEAR + 200);
    expect(early.alpha).toBeCloseTo(0.5);
  });

  it('shows nothing of a hit under Hidden: the circle is already gone', () => {
    expect(piece(TIME + 10, Hit, TIME, true).alpha).toBe(0);
  });
});

describe('shake', () => {
  it('swings both ways and ends at rest', () => {
    expect(shakeOffset(-10)).toBe(0);
    expect(shakeOffset(0)).toBe(0);
    expect(shakeOffset(SHAKE_DURATION / 8)).toBeCloseTo(SHAKE_AMOUNT);
    expect(shakeOffset((SHAKE_DURATION * 3) / 8)).toBeCloseTo(-SHAKE_AMOUNT);
    expect(shakeOffset(SHAKE_DURATION)).toBe(0);
    expect(shakeOffset(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('slider', () => {
  const END = TIME + 800;

  it('body: fades in with the head, stays, fades out after the end', () => {
    const alpha = (t: number): number => sliderBodyAlpha(t, TIME, END, PREEMPT, FADE_IN, false);
    expect(alpha(APPEAR - 1)).toBe(0);
    expect(alpha(APPEAR + 200)).toBeCloseTo(0.5);
    expect(alpha(TIME + 400)).toBe(1);
    expect(alpha(END)).toBe(1);
    expect(alpha(END + HIT_FADE_OUT / 2)).toBeCloseTo(0.5);
    expect(alpha(END + HIT_FADE_OUT)).toBe(0);
  });

  it('body under Hidden: fades from the end of the fade-in until the slider ends', () => {
    const alpha = (t: number): number => sliderBodyAlpha(t, TIME, END, PREEMPT, FADE_IN, true);
    const fadeInEnd = APPEAR + 0.4 * PREEMPT;
    expect(alpha(APPEAR + 0.2 * PREEMPT)).toBeCloseTo(0.5);
    expect(alpha(fadeInEnd)).toBeCloseTo(1);
    const middle = alpha((fadeInEnd + END) / 2);
    // Ease-out: more than half gone at the half-way point.
    expect(middle).toBeGreaterThan(0);
    expect(middle).toBeLessThan(0.5);
    expect(alpha(END)).toBe(0);
    for (let t = fadeInEnd; t < END; t += 50) expect(alpha(t + 50)).toBeLessThanOrEqual(alpha(t));
  });

  it('span ends appear: the first shortly after the slider, later ones two spans before due', () => {
    expect(sliderEndAppearTime(0, TIME, 200, PREEMPT)).toBe(TIME - 400);
    expect(sliderEndAppearTime(1, TIME, 200, PREEMPT)).toBe(TIME);
    expect(sliderEndAppearTime(2, TIME, 200, PREEMPT)).toBe(TIME + 200);
    // Span end i is due at TIME + (i + 1) * span.
    expect(TIME + 3 * 200 - sliderEndAppearTime(2, TIME, 200, PREEMPT)).toBe(400);
  });

  it('span end: circle fades in, arrow pulses, both animate out when collected', () => {
    const state = createSliderEndState();
    const appear = TIME - 400;
    const due = TIME + 200;
    expect(sliderEnd(state, appear - 1, appear, due, FADE_IN, 200, null, Pending).circleAlpha).toBe(
      0,
    );

    sliderEnd(state, appear, appear, due, FADE_IN, 200, null, Pending);
    expect(state.arrowScale).toBeCloseTo(1.3);
    sliderEnd(state, appear + 299, appear, due, FADE_IN, 200, null, Pending);
    expect(state.arrowScale).toBeCloseTo(1, 2);
    sliderEnd(state, due - 1, appear, due, FADE_IN, 200, null, Hit);
    expect(state.circleAlpha).toBe(1);
    expect(state.circleScale).toBe(1);

    sliderEnd(state, due + 120, appear, due, FADE_IN, 200, null, Hit);
    expect(state.circleAlpha).toBeCloseTo(0.5);
    expect(state.circleScale).toBeGreaterThan(1.2);
    expect(state.arrowAlpha).toBeLessThan(0.5);
    expect(state.arrowScale).toBeGreaterThan(1.2);

    sliderEnd(state, due + 50, appear, due, FADE_IN, 200, null, Missed);
    expect(state.circleAlpha).toBeCloseTo(0.5);
    expect(state.circleScale).toBe(1);
    sliderEnd(state, due + 500, appear, due, FADE_IN, 200, null, Pending);
    expect(state.circleAlpha).toBe(1);
  });

  it('ticks: pop in, vanish when collected, fade when missed, fade early under Hidden', () => {
    const state = { alpha: 0, scale: 1 };
    const tickTime = TIME + 300;
    const appear = sliderTickAppearTime(tickTime, TIME, 0, PREEMPT);
    expect(appear).toBeCloseTo(tickTime - (150 + PREEMPT * 0.66));
    expect(sliderTickAppearTime(tickTime + 400, TIME + 400, 1, PREEMPT)).toBe(tickTime + 400 - 350);

    expect(sliderTick(state, appear - 1, tickTime, appear, false, Pending, true).alpha).toBe(0);
    sliderTick(state, appear, tickTime, appear, false, Pending, true);
    expect(state.scale).toBeCloseTo(0.5);
    sliderTick(state, appear + 75, tickTime, appear, false, Pending, true);
    expect(state.alpha).toBeCloseTo(0.5);
    sliderTick(state, tickTime - 1, tickTime, appear, false, Hit, true);
    expect(state.alpha).toBe(1);
    expect(state.scale).toBeCloseTo(1, 1);
    expect(sliderTick(state, tickTime, tickTime, appear, false, Hit, true).alpha).toBe(0);
    // A missed tick fades over 150 ms, quickly at first: (1 - 50/150)^5 left after 50 ms.
    expect(
      sliderTick(state, tickTime + 50, tickTime, appear, false, Missed, true).alpha,
    ).toBeCloseTo((2 / 3) ** 5);
    expect(sliderTick(state, tickTime + 150, tickTime, appear, false, Missed, true).alpha).toBe(0);
    expect(sliderTick(state, tickTime + 50, tickTime, appear, false, Pending, true).alpha).toBe(1);
    // Stable shows nothing of a missed tick after its time, like a hit one.
    expect(sliderTick(state, tickTime - 1, tickTime, appear, false, Missed, false).alpha).toBe(1);
    expect(sliderTick(state, tickTime, tickTime, appear, false, Missed, false).alpha).toBe(0);
    expect(sliderTick(state, tickTime + 50, tickTime, appear, false, Missed, false).alpha).toBe(0);

    expect(
      sliderTick(state, tickTime - 1, tickTime, appear, true, Pending, true).alpha,
    ).toBeLessThan(0.01);
    expect(
      sliderTick(state, appear + 200, tickTime, appear, true, Pending, true).alpha,
    ).toBeGreaterThan(0.5);
  });

  it('span end under Hidden: the circle follows the head fade, the arrow is not hidden', () => {
    const state = createSliderEndState();
    const head = { appearTime: APPEAR, preempt: PREEMPT };
    const span = 200;
    // First span end: appears while the head is still fading in and out.
    const appear = sliderEndAppearTime(0, TIME, span, PREEMPT);
    const due = TIME + span;
    const at = (t: number, judgement: PointJudgement = Pending) =>
      sliderEnd(state, t, appear, due, FADE_IN, span, head, judgement);

    // The circle has exactly the head's Hidden alpha, not a schedule of its own.
    for (const t of [appear, appear + 30, APPEAR + 0.4 * PREEMPT, APPEAR + 0.55 * PREEMPT]) {
      expect(at(t).circleAlpha).toBeCloseTo(appearAlpha(t, APPEAR, PREEMPT, FADE_IN, true));
    }
    expect(at(APPEAR + 0.55 * PREEMPT).circleAlpha).toBeGreaterThan(0);
    expect(at(APPEAR + 0.7 * PREEMPT).circleAlpha).toBe(0);
    expect(at(due - 1).circleAlpha).toBe(0);

    // The arrow does what it does without Hidden, all the way.
    const plain = createSliderEndState();
    for (const t of [appear + 50, TIME - 100, TIME, due - 1, due + 60]) {
      for (const judgement of [Pending, Hit, Missed]) {
        sliderEnd(plain, t, appear, due, FADE_IN, span, null, judgement);
        at(t, judgement);
        expect(state.arrowAlpha).toBe(plain.arrowAlpha);
        expect(state.arrowScale).toBe(plain.arrowScale);
      }
    }
    expect(at(TIME).arrowAlpha).toBe(1);

    // A later repeat appears after the head has faded: arrow only.
    const lateAppear = sliderEndAppearTime(3, TIME, span, PREEMPT);
    const lateDue = TIME + 4 * span;
    sliderEnd(state, lateDue - 50, lateAppear, lateDue, 0, span, head, Pending);
    expect(state.circleAlpha).toBe(0);
    expect(state.arrowAlpha).toBe(1);
    sliderEnd(state, lateDue + 20, lateAppear, lateDue, 0, span, head, Hit);
    expect(state.circleAlpha).toBe(0);
    expect(state.arrowAlpha).toBeGreaterThan(0);
  });

  it('visible span ends: from the ones still fading to the next one, bounded', () => {
    const range = { first: 0, last: -1 };
    const ends = (sinceStart: number, span: number, slides: number, max = 16): number[] => {
      visibleSpanEnds(range, sinceStart, span, slides, 300, max);
      const list: number[] = [];
      for (let i = range.first; i <= range.last; i++) list.push(i);
      return list;
    };
    // Before the slider starts only the first end can show.
    expect(ends(-400, 200, 3)).toEqual([0]);
    // Ordinary repeats: the ends within the linger time plus the next one.
    expect(ends(250, 200, 5)).toEqual([0, 1, 2]);
    expect(ends(650, 200, 5)).toEqual([1, 2, 3, 4]);
    expect(ends(1000 + 299, 200, 5)).toEqual([4]);
    expect(ends(5000, 200, 5)).toEqual([]);
    // Every end that is still fading has a place of its own (four shared slots did not).
    const fast = ends(600, 30, 60);
    expect(fast).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21]);
    // Shorter spans still: bounded, keeping the newest.
    const veryFast = ends(600, 10, 200);
    expect(veryFast).toHaveLength(16);
    expect(veryFast.at(-1)).toBe(61);
    expect(ends(600, 10, 200, 4)).toEqual([58, 59, 60, 61]);
    // Degenerate sliders.
    expect(ends(100, 0, 3)).toEqual([]);
    expect(ends(100, 200, 1)).toEqual([0]);
  });

  describe('follow circle', () => {
    const state = { alpha: 0, scale: 1 };
    const none = Number.NEGATIVE_INFINITY;
    const at = (
      time: number,
      tracking: boolean,
      changedAt: number | null,
      lastTick = none,
      lastBreak = none,
    ) => followCircle(state, time, TIME, END, tracking, changedAt, lastTick, lastBreak);

    it('grows in when tracking starts and pulses on collected ticks', () => {
      expect(at(TIME + 100, false, null).alpha).toBe(0);
      at(TIME, true, TIME);
      expect(state.alpha).toBe(0);
      expect(state.scale).toBeCloseTo(0.5);
      expect(at(TIME + 30, true, TIME).alpha).toBeCloseTo(0.5);
      at(TIME + 180, true, TIME);
      expect(state.alpha).toBe(1);
      expect(state.scale).toBeCloseTo(1);

      // Tracking began with an early head hit: the circle still starts with the slider.
      expect(at(TIME - 10, true, TIME - 40).alpha).toBe(0);
      expect(at(TIME + 60, true, TIME - 40).alpha).toBe(1);

      expect(at(TIME + 400, true, TIME, TIME + 400).scale).toBeCloseTo(1.1);
      expect(at(TIME + 600, true, TIME, TIME + 400).scale).toBeCloseTo(1);
      // State from the future is ignored.
      expect(at(TIME + 100, true, TIME + 300).alpha).toBe(0);
    });

    it('ends normally when the engine reports tracking lost at the slider end', () => {
      // A slider tracked to its end: `sliderTracking false` at `endTime`.
      at(END, false, END);
      expect(state).toEqual({ alpha: 1, scale: 1 });
      at(END + 100, false, END);
      expect(state.alpha).toBeCloseTo(0.75);
      expect(state.scale).toBeLessThan(1);
      expect(state.scale).toBeGreaterThan(0.8);
      at(END + 200, false, END);
      expect(state.alpha).toBe(0);
      expect(state.scale).toBeCloseTo(0.8);
      // Never the burst, also with collected ticks on the way.
      for (let t = END; t <= END + 250; t += 10) {
        expect(at(t, false, END, TIME + 400).scale).toBeLessThanOrEqual(1);
      }
      // Same picture as a driver that keeps `tracking` true past the end.
      expect(at(END + 100, true, TIME).alpha).toBeCloseTo(0.75);
    });

    it('does nothing when tracking is lost mid-slider', () => {
      for (const t of [TIME + 400, TIME + 450, TIME + 700, END]) {
        at(t, false, TIME + 400);
        expect(state).toEqual({ alpha: 1, scale: 1 });
      }
      // With nothing missed it still leaves with the normal end animation.
      expect(at(END + 100, false, TIME + 400).alpha).toBeCloseTo(0.75);
      // Released before the slider began: there was never a circle.
      expect(at(TIME + 100, false, TIME - 20).alpha).toBe(0);
    });

    it('bursts when a tick or repeat is missed after tracking was lost', () => {
      const lost = TIME + 300;
      const missed = TIME + 400;
      expect(at(missed - 1, false, lost).scale).toBe(1);
      at(missed + 50, false, lost, none, missed);
      expect(state.alpha).toBeCloseTo(0.5);
      expect(state.scale).toBeCloseTo(1.5);
      expect(at(missed + 100, false, lost, none, missed).alpha).toBe(0);
      // Gone for good: no end animation afterwards.
      expect(at(END + 50, false, lost, none, missed).alpha).toBe(0);
      // A break from before the circle was last shown does not count.
      expect(at(TIME + 700, false, TIME + 650, none, missed)).toEqual({ alpha: 1, scale: 1 });
      // Tracked again after the break: grows in anew.
      expect(at(TIME + 500 + 180, true, TIME + 500, none, missed)).toEqual({ alpha: 1, scale: 1 });
    });

    describe('with the slider points it reacts to', () => {
      // Head, a tick, a repeat, a tick and the tail (judged 36 ms before the end).
      const TAIL = END - 36;
      const events = [
        { kind: 'head', time: TIME },
        { kind: 'tick', time: TIME + 200 },
        { kind: 'repeat', time: TIME + 400 },
        { kind: 'tick', time: TIME + 600 },
        { kind: 'tail', time: TAIL },
      ];
      const picked = { lastTick: 0, lastBreak: 0 };
      const pick = (time: number, states: PointJudgement[] | null) =>
        followCircleEvents(picked, events, states, time);
      const circleAt = (
        time: number,
        states: PointJudgement[],
        tracking: boolean,
        changedAt: number,
      ): { alpha: number; scale: number } => {
        const { lastTick, lastBreak } = pick(time, states);
        return {
          ...followCircle(state, time, TIME, END, tracking, changedAt, lastTick, lastBreak),
        };
      };

      it('takes collected ticks and repeats as pulses, missed points as breaks', () => {
        expect(pick(END, null)).toEqual({ lastTick: none, lastBreak: none });
        expect(pick(END, [Hit, Pending, Pending, Pending, Pending])).toEqual({
          lastTick: none,
          lastBreak: none,
        });
        // The head never counts, hit or missed; neither does a hit tail.
        expect(pick(END, [Missed, Hit, Hit, Hit, Hit])).toEqual({
          lastTick: TIME + 600,
          lastBreak: none,
        });
        expect(pick(END, [Hit, Hit, Missed, Missed, Missed])).toEqual({
          lastTick: TIME + 200,
          lastBreak: TAIL,
        });
        // Points after the frame time have not happened yet.
        expect(pick(TIME + 599, [Hit, Hit, Missed, Missed, Missed])).toEqual({
          lastTick: TIME + 200,
          lastBreak: TIME + 400,
        });
        expect(pick(TAIL - 1, [Hit, Hit, Hit, Hit, Missed]).lastBreak).toBe(none);
        expect(pick(TAIL, [Hit, Hit, Hit, Hit, Missed]).lastBreak).toBe(TAIL);
      });

      it('bursts at the tail judgement when released with only the tail left', () => {
        const states = [Hit, Hit, Hit, Hit, Missed];
        const released = TIME + 650;
        // Nothing happens on the release itself.
        expect(circleAt(released + 50, states, false, released)).toEqual({ alpha: 1, scale: 1 });
        expect(circleAt(TAIL - 1, states, false, released)).toEqual({ alpha: 1, scale: 1 });
        // The break animation, from the tail's judgement time and not from the end.
        const half = circleAt(TAIL + 50, states, false, released);
        expect(half.alpha).toBeCloseTo(0.5);
        expect(half.scale).toBeCloseTo(1.5);
        expect(circleAt(TAIL + 100, states, false, released).alpha).toBe(0);
        // It runs on across the slider's end; no end shrink afterwards.
        expect(circleAt(END, states, false, released).alpha).toBeCloseTo(0.64);
        expect(circleAt(END, states, false, released).scale).toBeCloseTo(1.36);
        for (let t = TAIL + 100; t <= END + 250; t += 10) {
          expect(circleAt(t, states, false, released).alpha).toBe(0);
        }
      });

      it('ends normally when the tail was hit, also when released just after it', () => {
        const states = [Hit, Hit, Hit, Hit, Hit];
        for (const changedAt of [END, TAIL + 10]) {
          expect(circleAt(END, states, false, changedAt)).toEqual({ alpha: 1, scale: 1 });
          const leaving = circleAt(END + 100, states, false, changedAt);
          expect(leaving.alpha).toBeCloseTo(0.75);
          expect(leaving.scale).toBeLessThan(1);
        }
      });

      it('bursts at a missed tick or repeat and stays gone through a missed tail', () => {
        const states = [Hit, Hit, Missed, Missed, Missed];
        const released = TIME + 300;
        expect(circleAt(TIME + 399, states, false, released)).toEqual({ alpha: 1, scale: 1 });
        expect(circleAt(TIME + 450, states, false, released).scale).toBeCloseTo(1.5);
        expect(circleAt(TIME + 550, states, false, released).alpha).toBe(0);
        expect(circleAt(TAIL + 150, states, false, released).alpha).toBe(0);
      });
    });
  });
});

describe('which judgement shows', () => {
  it('leaves out 300s only when they are hidden', () => {
    expect([300, 100, 50, 0, null].map((result) => shownJudgement(result as never, true))).toEqual([
      null,
      100,
      50,
      0,
      null,
    ]);
    expect([300, 100, 50, 0, null].map((result) => shownJudgement(result as never, false))).toEqual(
      [300, 100, 50, 0, null],
    );
  });
});

describe('judgement sprite', () => {
  const state = createJudgementState();

  it('fades in 120 ms, holds, fades out from 500 ms to 1100 ms', () => {
    expect(judgement(state, -1, false, false, true, 1).alpha).toBe(0);
    expect(judgement(state, 60, false, false, true, 1).alpha).toBeCloseTo(0.5);
    expect(judgement(state, 300, false, false, true, 1).alpha).toBe(1);
    expect(judgement(state, 800, false, false, true, 1).alpha).toBeCloseTo(0.5);
    expect(judgement(state, JUDGEMENT_DURATION, false, false, true, 1).alpha).toBe(0);
  });

  it('bounces a single-frame hit sprite and leaves animated ones alone', () => {
    expect(judgement(state, 0, false, false, true, 1).scale).toBeCloseTo(0.6);
    expect(judgement(state, 96, false, false, true, 1).scale).toBeCloseTo(1.1);
    expect(judgement(state, 144, false, false, true, 1).scale).toBeCloseTo(0.95);
    expect(judgement(state, 400, false, false, true, 1).scale).toBe(1);
    expect(judgement(state, 0, false, true, true, 1).scale).toBe(1);
  });

  it('miss: shrinks from 1.6, tilts by a seeded angle and drops on modern skins', () => {
    expect(judgement(state, 0, true, false, true, 7).scale).toBeCloseTo(1.6);
    expect(judgement(state, 100, true, false, true, 7).scale).toBeCloseTo(1);

    const tilt = MISS_MAX_ROTATION * seededUnit(7);
    expect(judgement(state, 120, true, false, true, 7).rotation).toBeCloseTo(tilt);
    expect(judgement(state, JUDGEMENT_DURATION - 0.001, true, false, true, 7).rotation).toBeCloseTo(
      tilt * 2,
      3,
    );
    expect(judgement(state, 0, true, false, true, 7).offsetY).toBe(-5);
    expect(judgement(state, 1099, true, false, true, 7).offsetY).toBeGreaterThan(70);
    expect(judgement(state, 600, true, false, false, 7).offsetY).toBe(0);
  });

  it('derives the tilt deterministically and within range', () => {
    const values = Array.from({ length: 200 }, (_, seed) => seededUnit(seed));
    expect(seededUnit(42)).toBe(seededUnit(42));
    expect(Math.min(...values)).toBeGreaterThanOrEqual(-1);
    expect(Math.max(...values)).toBeLessThan(1);
    expect(new Set(values).size).toBeGreaterThan(190);
    expect(values.some((v) => v < -0.5) && values.some((v) => v > 0.5)).toBe(true);
  });
});

describe('follow points', () => {
  it('places a point every 32 px from 48 px, stopping 32 px short of the next object', () => {
    expect(followPointCount(0)).toBe(0);
    expect(followPointCount(80)).toBe(0);
    expect(followPointCount(81)).toBe(1);
    expect(followPointCount(112)).toBe(1);
    expect(followPointCount(113)).toBe(2);
    expect(followPointCount(200)).toBe(4);
    expect(followPointFraction(0, 200)).toBeCloseTo(0.24);
    expect(followPointFraction(3, 200)).toBeCloseTo(0.72);
  });

  it('times each point along the gap, with an 800 ms preempt shortened on very high AR', () => {
    expect(followPointFadeOutTime(0.25, 1000, 1400)).toBe(1100);
    expect(followPointPreempt(600)).toBe(800);
    expect(followPointPreempt(225)).toBe(400);
  });

  it('fades in and out, sliding and shrinking into place when not animated', () => {
    const state = { alpha: 0, scale: 1, lag: 0 };
    expect(followPoint(state, 99, 100, 900, 400, true).alpha).toBe(0);
    followPoint(state, 100, 100, 900, 400, true);
    expect(state.scale).toBeCloseTo(1.5);
    expect(state.lag).toBeCloseTo(0.1);
    followPoint(state, 300, 100, 900, 400, true);
    expect(state.alpha).toBeCloseTo(0.5);
    followPoint(state, 600, 100, 900, 400, true);
    expect(state).toEqual({ alpha: 1, scale: 1, lag: 0 });
    expect(followPoint(state, 1100, 100, 900, 400, true).alpha).toBeCloseTo(0.5);
    expect(followPoint(state, 1300, 100, 900, 400, true).alpha).toBe(0);
    followPoint(state, 100, 100, 900, 400, false);
    expect(state.scale).toBe(1);
    expect(state.lag).toBe(0);
  });
});

describe('spinner', () => {
  it('fades in just before it starts and out after it ends', () => {
    expect(spinnerAlpha(TIME - 201, TIME, TIME + 1000)).toBe(0);
    expect(spinnerAlpha(TIME - 100, TIME, TIME + 1000)).toBeCloseTo(0.5);
    expect(spinnerAlpha(TIME + 500, TIME, TIME + 1000)).toBe(1);
    expect(spinnerAlpha(TIME + 1120, TIME, TIME + 1000)).toBeCloseTo(0.5);
    expect(spinnerAlpha(TIME + 1240, TIME, TIME + 1000)).toBe(0);
  });

  it('shrinks the approach circle over the spinner and fades the prompt at its end', () => {
    expect(spinnerApproachScale(TIME, TIME, TIME + 1000)).toBeCloseTo(1.86);
    expect(spinnerApproachScale(TIME + 1000, TIME, TIME + 1000)).toBeCloseTo(0.1);
    expect(spinnerSpinAlpha(TIME + 500, TIME, TIME + 1000)).toBe(1);
    expect(spinnerSpinAlpha(TIME + 800, TIME, TIME + 1000)).toBeCloseTo(0.5);
    expect(spinnerSpinAlpha(TIME + 1000, TIME, TIME + 1000)).toBe(0);
  });

  it('pops the clear text in when cleared', () => {
    const state = { alpha: 0, scale: 1 };
    expect(spinnerClear(state, TIME, null).alpha).toBe(0);
    expect(spinnerClear(state, TIME - 1, TIME).alpha).toBe(0);
    spinnerClear(state, TIME, TIME);
    expect(state.scale).toBe(2);
    spinnerClear(state, TIME + 1000, TIME);
    expect(state).toEqual({ alpha: 1, scale: 1 });
  });
});

describe('spinner bonus counter', () => {
  const look = { alpha: 0, scale: 1, absolute: false };

  it('shows nothing before the first bonus', () => {
    expect(spinnerBonusLook(look, TIME, null, false).alpha).toBe(0);
    expect(spinnerBonusLook(look, TIME - 1, TIME, false).alpha).toBe(0);
  });

  it('pops in at twice the sprite scale and fades out over 800 ms', () => {
    spinnerBonusLook(look, TIME, TIME, false);
    expect(look).toEqual({ alpha: 1, scale: 2, absolute: false });
    spinnerBonusLook(look, TIME + 400, TIME, false);
    // OutQuad at one half is 0.75.
    expect(look.alpha).toBeCloseTo(0.25);
    expect(look.scale).toBeCloseTo(2 - 0.72 * 0.75);
    spinnerBonusLook(look, TIME + 800, TIME, false);
    expect(look.alpha).toBe(0);
    expect(look.scale).toBeCloseTo(1.28);
  });

  it("grows and fades faster for the last possible bonus, at lazer's absolute scale", () => {
    spinnerBonusLook(look, TIME, TIME, true);
    expect(look).toEqual({ alpha: 1, scale: 1.4, absolute: true });
    spinnerBonusLook(look, TIME + 500, TIME, true);
    expect(look.alpha).toBe(0);
    expect(look.scale).toBeCloseTo(1.4 + 0.4 * 0.75);
    spinnerBonusLook(look, TIME + 1000, TIME, true);
    expect(look.scale).toBeCloseTo(1.8);
  });
});

describe('beatmap lifetimes', () => {
  function object(
    index: number,
    kind: HitObject['kind'],
    time: number,
    endTime: number,
    newCombo = false,
  ): HitObject {
    return { index, kind, time, endTime, newCombo } as unknown as HitObject;
  }
  const objects = [
    object(0, 'circle', 1000, 1000, true),
    object(1, 'slider', 1400, 4000),
    object(2, 'circle', 1800, 1800),
    object(3, 'spinner', 5000, 6000),
    object(4, 'circle', 7000, 7000, true),
    object(5, 'circle', 7300, 7300, true),
  ];

  it('opens an object window before it appears and keeps it past its judgement sprite', () => {
    const windows = objectLifetimes(objects, PREEMPT, 100);
    expect(windows.starts[0]).toBe(1000 - PREEMPT - VIEW_LEAD_TIME);
    expect(windows.ends[0]).toBeGreaterThanOrEqual(1000 + 100 + JUDGEMENT_DURATION);
    expect(windows.ends[1]).toBeGreaterThanOrEqual(4000 + 100 + JUDGEMENT_DURATION);
    // While the long slider runs, the circle after it is long gone.
    const range = aliveRange(windows, 3500, { lo: 0, hi: 0 });
    const alive: number[] = [];
    for (let i = range.lo; i < range.hi; i++) if (isAlive(windows, i, 3500)) alive.push(i);
    expect(alive).toEqual([1]);
  });

  it('draws follow points only inside a combo and never to or from a spinner', () => {
    expect(hasFollowPoints(objects[0]!, objects[1]!)).toBe(true);
    expect(hasFollowPoints(objects[2]!, objects[3]!)).toBe(false);
    expect(hasFollowPoints(objects[3]!, objects[4]!)).toBe(false);
    expect(hasFollowPoints(objects[4]!, objects[5]!)).toBe(false);

    const windows = followPointLifetimes(objects, PREEMPT, FADE_IN);
    expect(windows.starts.length).toBe(5);
    expect(isAlive(windows, 0, 1000)).toBe(true);
    expect(isAlive(windows, 0, 1000 - 801)).toBe(false);
    expect(isAlive(windows, 0, 1400 + FADE_IN + 1)).toBe(false);
    for (const time of [0, 3000, 5500, 7100]) {
      expect(isAlive(windows, 2, time)).toBe(false);
      expect(isAlive(windows, 3, time)).toBe(false);
      expect(isAlive(windows, 4, time)).toBe(false);
    }
    // Pair 1 -> 2 starts in the past of the slider's end: its points are due before they could appear.
    expect(windows.starts[1]).toBeLessThanOrEqual(windows.starts[2]!);
  });
});

describe('HUD text', () => {
  it('formats the score with eight digits and the accuracy with two decimals', () => {
    expect(formatScore(0, 8)).toBe('00000000');
    expect(formatScore(1234.6, 8)).toBe('00001235');
    expect(formatScore(123456789, 8)).toBe('123456789');
    expect(formatScore(-5, 8)).toBe('00000000');
    // Stable pads to eight digits, lazer's standardised score to six.
    expect(scoreDigits('stable')).toBe(8);
    expect(scoreDigits('lazer')).toBe(6);
    expect(formatScore(239298, scoreDigits('lazer'))).toBe('239298');
    expect(formatScore(42, scoreDigits('lazer'))).toBe('000042');
    expect(formatSkinAccuracy(1, 'stable')).toBe('100.00%');
    expect(formatSkinAccuracy(0.98765, 'stable')).toBe('98.77%');
    expect(formatSkinAccuracy(0.98765, 'lazer')).toBe('98.76%');
    expect(formatSkinAccuracy(0, 'stable')).toBe('0.00%');
    expect(formatSkinAccuracy(2, 'lazer')).toBe('100.00%');
  });
});
