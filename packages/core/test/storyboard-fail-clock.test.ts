// The storyboard through a failure effect: it slows to a stop with the classic effect (on the
// curve the picture of the play uses), stops in the freeze, and goes on at the play's rate after
// the effect; only effects that are drawn count, and without one nothing changes.
import { describe, expect, it } from 'vitest';
import type { EditTimeline, FailClip, StoryboardClip } from '../src/edit/edit-timeline.ts';
import { failSpans, failureProgress, slowedTime, storyboardTime } from '../src/edit/fail-clock.ts';
import { storyboardClip } from '../src/edit/media-clips.ts';
import { fail, timeline, videoTrack } from './edit-fixtures.ts';
import { input, layersAt, ofKind } from './edit-plan-fixtures.ts';
import { clipOf, ok } from './edit-ops-fixtures.ts';

/** The play fails at video 4000 (beatmap 14 000); the effect lasts 2000 ms. */
const FAIL_AT = 4000;
const EFFECT_MS = 2000;

function storyboard(start = 0, duration = 10_000, inPoint = 10_000): StoryboardClip {
  return { id: 'sb', ...storyboardClip(start, duration, inPoint, 0.5) } as StoryboardClip;
}

function withFail(
  style: FailClip['style'] | null,
  rate = 1,
  change: Partial<FailClip> = {},
  trackOff = false,
): EditTimeline {
  const video = [videoTrack('s', [storyboard()])];
  if (style !== null) {
    const track = videoTrack('f', [{ ...fail('fx', FAIL_AT, EFFECT_MS), style, ...change }]);
    video.push(trackOff ? { ...track, disabled: true } : track);
  }
  return timeline({ clockRate: rate, video });
}

/** The storyboard's beatmap time at video time `at`. */
function shown(value: EditTimeline, at: number): number {
  return ofKind(layersAt(input(value), at), 'storyboard')[0]!.time;
}

describe('the progress of a failure effect by the song’s time', () => {
  it('is the inverse of the slowed time in the classic effect', () => {
    for (const progress of [0, 0.25, 0.5, 0.9, 1]) {
      const gone = slowedTime(0, progress, EFFECT_MS, 1.5);
      expect(failureProgress('classic', gone, EFFECT_MS, 1.5)).toBeCloseTo(progress, 6);
    }
    expect(failureProgress('classic', 10 * EFFECT_MS, EFFECT_MS, 1.5)).toBe(1);
  });

  it('goes on at the play’s rate in the freeze', () => {
    expect(failureProgress('freeze', 750, EFFECT_MS, 1.5)).toBeCloseTo(0.25, 9);
    expect(failureProgress('freeze', 10 * EFFECT_MS, EFFECT_MS, 1.5)).toBe(1);
  });
});

describe('the storyboard through a failure effect', () => {
  for (const rate of [1, 1.5]) {
    it(`slows to a stop with the classic effect, on the play's curve (rate ${rate})`, () => {
      const value = withFail('classic', rate);
      const atFail = 10_000 + FAIL_AT * rate;
      expect(shown(value, FAIL_AT - 1000)).toBe(10_000 + (FAIL_AT - 1000) * rate);
      expect(shown(value, FAIL_AT)).toBeCloseTo(atFail, 9);
      for (const progress of [0.25, 0.5, 0.9, 1]) {
        expect(shown(value, FAIL_AT + progress * EFFECT_MS)).toBeCloseTo(
          slowedTime(atFail, progress, EFFECT_MS, rate),
          9,
        );
      }
      // After the effect it goes on from where it stopped, at the play's rate.
      const stopped = slowedTime(atFail, 1, EFFECT_MS, rate);
      expect(shown(value, FAIL_AT + EFFECT_MS + 1000)).toBeCloseTo(stopped + 1000 * rate, 9);
    });
  }

  it('stops for the freeze and goes on after it', () => {
    const value = withFail('freeze');
    expect(shown(value, FAIL_AT + 500)).toBe(14_000);
    expect(shown(value, FAIL_AT + EFFECT_MS)).toBe(14_000);
    expect(shown(value, FAIL_AT + EFFECT_MS + 1000)).toBe(15_000);
  });

  it('ignores an effect on a disabled track or a disabled clip', () => {
    const plain = withFail(null);
    for (const value of [
      withFail('classic', 1, {}, true),
      withFail('classic', 1, { disabled: true }),
    ]) {
      for (const at of [FAIL_AT + 500, FAIL_AT + EFFECT_MS + 1000]) {
        expect(shown(value, at)).toBe(shown(plain, at));
      }
    }
  });

  it('runs an earlier effect to its end before a later one that overlaps it', () => {
    // Two freezes, 4000–6000 and 5000–8000: the later one's clock runs only from 6000.
    const value = timeline({
      video: [
        videoTrack('s', [storyboard()]),
        videoTrack('f', [{ ...fail('a', 4000, 2000), style: 'freeze' }]),
        videoTrack('g', [{ ...fail('b', 5000, 3000), style: 'classic' }]),
      ],
    });
    const spans = failSpans(value);
    expect(spans.map((s) => [s.from, s.to, s.style])).toEqual([
      [4000, 6000, 'freeze'],
      [6000, 8000, 'classic'],
    ]);
    // Stopped through the freeze, then the classic effect from a third of the way into it.
    expect(shown(value, 5500)).toBe(14_000);
    expect(shown(value, 6000)).toBe(14_000);
    expect(shown(value, 8000)).toBeCloseTo(
      14_000 + slowedTime(0, 1, 3000, 1) - slowedTime(0, 1 / 3, 3000, 1),
      9,
    );
    expect(shown(value, 9000)).toBeCloseTo(shown(value, 8000) + 1000, 9);
  });

  it('runs back through an effect before the clip starts', () => {
    const spans = failSpans(withFail('freeze'));
    // A clip starting after the freeze, read before it: the freeze takes no time there either.
    const clip = { start: 7000, inPoint: 20_000 };
    expect(storyboardTime(clip, 6500, 1, spans)).toBe(19_500);
    expect(storyboardTime(clip, 3000, 1, spans)).toBe(20_000 - 1000 - 1000);
  });

  it('is bit for bit as before without a failure effect', () => {
    const value = withFail(null, 1.5);
    for (const at of [0, 1234.5, FAIL_AT + 777.25, 9999]) {
      expect(shown(value, at)).toBe(10_000 + (at - 0) * 1.5);
    }
  });

  it('is split inside the effect into two parts that show the same times', () => {
    for (const style of ['classic', 'freeze'] as const) {
      const value = withFail(style, 1.5);
      const split = ok(value, { op: 'split', clips: ['sb'], at: FAIL_AT + 600, alone: false });
      for (const at of [FAIL_AT + 300, FAIL_AT + 600, FAIL_AT + 1500, FAIL_AT + EFFECT_MS + 500]) {
        expect(shown(split.timeline, at)).toBeCloseTo(shown(value, at), 9);
      }
    }
  });

  it('keeps its times when its start is trimmed across the effect', () => {
    const value = withFail('classic');
    const later = ok(value, {
      op: 'trim',
      clips: ['sb'],
      edge: 'start',
      to: FAIL_AT + 1000,
      alone: false,
    });
    expect(shown(later.timeline, FAIL_AT + 1500)).toBeCloseTo(shown(value, FAIL_AT + 1500), 9);
    expect(shown(later.timeline, FAIL_AT + EFFECT_MS + 500)).toBeCloseTo(
      shown(value, FAIL_AT + EFFECT_MS + 500),
      9,
    );
    const back = ok(later.timeline, {
      op: 'trim',
      clips: ['sb'],
      edge: 'start',
      to: 0,
      alone: false,
    });
    expect((clipOf(back.timeline, 'sb') as StoryboardClip).inPoint).toBeCloseTo(10_000, 9);
  });
});
