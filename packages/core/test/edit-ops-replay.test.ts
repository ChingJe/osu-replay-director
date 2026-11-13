// The edits of an element clip that reads the replay (`replay.inPoint`): trimming, splitting,
// slipping and moving it keep the range it reads as a media clip keeps its source in-point.
import { describe, expect, it } from 'vitest';
import type { EditTimeline, ElementClip } from '../src/edit/edit-timeline.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { clipOf, ok, refused, scenario } from './edit-ops-fixtures.ts';

/** The scenario with the text clip `e1` (video 5000–8000) reading the replay from beatmap 6000. */
function reading(): EditTimeline {
  const base = scenario();
  const e1 = base.video[1]!.clips[0] as ElementClip;
  e1.replay = { inPoint: 6000 };
  return base;
}

const replayOf = (timeline: EditTimeline, id: string) =>
  (clipOf(timeline, id) as ElementClip).replay;

const trim = (edge: 'start' | 'end', to: number): TimelineEdit => ({
  op: 'trim',
  clips: ['e1'],
  edge,
  to,
  push: true,
  alone: false,
});

describe('a clip that reads the replay', () => {
  it('moves its range with a start trim and keeps it with an end trim', () => {
    const start = ok(reading(), trim('start', 5500));
    expect(replayOf(start.timeline, 'e1')).toEqual({ inPoint: 6500 });
    const earlier = ok(reading(), trim('start', 4000));
    expect(replayOf(earlier.timeline, 'e1')).toEqual({ inPoint: 5000 });
    const end = ok(reading(), trim('end', 7000));
    expect(replayOf(end.timeline, 'e1')).toEqual({ inPoint: 6000 });
    // The range is in beatmap time: at twice the speed a trim of 500 ms moves it 1000 ms.
    const fast = reading();
    fast.clockRate = 2;
    expect(replayOf(ok(fast, trim('start', 5500)).timeline, 'e1')).toEqual({ inPoint: 7000 });
  });

  it('stops at the ends of the replay', () => {
    const early = reading();
    early.playExtent = { start: 5800, end: 61_000 };
    expect(refused(early, trim('start', 4000))).toContain(
      'cannot start earlier: the replay begins there',
    );
    const late = reading();
    late.playExtent = { start: 1000, end: 8500 };
    expect(refused(late, trim('end', 9500))).toContain('cannot run longer: the replay ends there');
  });

  it('splits into two halves that go on from each other', () => {
    const result = ok(reading(), {
      op: 'split',
      clips: ['e1'],
      at: 6000,
      alone: false,
    });
    const right = result.select![0]!;
    expect(replayOf(result.timeline, 'e1')).toEqual({ inPoint: 6000 });
    expect(replayOf(result.timeline, right)).toEqual({ inPoint: 7000 });
    const clip = clipOf(result.timeline, right) as ElementClip;
    expect(clip.start).toBe(6000);
  });

  it('slips under the clip, which stays where it is', () => {
    const result = ok(reading(), {
      op: 'setClip',
      clip: 'e1',
      patch: { inPoint: 7000 },
      alone: false,
    });
    const clip = clipOf(result.timeline, 'e1') as ElementClip;
    expect(clip.replay).toEqual({ inPoint: 7000 });
    expect([clip.start, clip.duration]).toEqual([5000, 3000]);
    expect(result.label).toBe('Slip ‘text’');
    const past = refused(reading(), {
      op: 'setClip',
      clip: 'e1',
      patch: { inPoint: 70_000 },
      alone: false,
    });
    expect(past).toContain('cannot slip later: the replay ends there');
    const before = refused(reading(), {
      op: 'setClip',
      clip: 'e1',
      patch: { inPoint: 100 },
      alone: false,
    });
    expect(before).toContain('cannot slip earlier: the replay begins there');
  });

  it('keeps its range when it moves', () => {
    const result = ok(reading(), { op: 'move', clips: ['e1'], delta: 1000, alone: false });
    expect((clipOf(result.timeline, 'e1') as ElementClip).start).toBe(6000);
    expect(replayOf(result.timeline, 'e1')).toEqual({ inPoint: 6000 });
  });

  it('cannot slip a clip that reads the result', () => {
    expect(
      refused(scenario(), { op: 'setClip', clip: 'e1', patch: { inPoint: 7000 }, alone: false }),
    ).toContain('has no content to slip');
  });
});
