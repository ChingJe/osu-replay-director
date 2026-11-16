/** The marker lane's control: the kinds come from the host, and the lane follows its markers. */
import { describe, expect, it } from 'vitest';
import type { EditTimeline } from '@ord/core/edit';
import type { MarkerKind, TimelineMarker } from '../src/playback/timeline-markers.ts';
import { MarkerLaneControl } from '../src/studio/timeline/marker-lane-control.ts';
import type { MarkerLaneHost } from '../src/studio/timeline/marker-lane-control.ts';

const timeline = {
  clockRate: 1,
  video: [
    {
      disabled: false,
      clips: [
        { kind: 'playfield', disabled: false, start: 0, inPoint: 0, outPoint: 10_000 },
      ],
    },
  ],
} as unknown as EditTimeline;

const marker = (time: number, kind: MarkerKind): TimelineMarker =>
  ({ time, kind, combo: 1, comboAfter: 0 }) as unknown as TimelineMarker;

function control(
  markers: { current: readonly TimelineMarker[] },
  kinds: readonly MarkerKind[] = ['miss', 'sliderBreak', 'hit100', 'hit50'],
): { lane: MarkerLaneControl; seeks: number[] } {
  const seeks: number[] = [];
  const host: MarkerLaneHost = {
    kinds: () => kinds,
    keepKinds: () => {},
    markers: () => markers.current,
    timeline: () => timeline,
    seek: (ms) => seeks.push(ms),
    changed: () => {},
    say: () => {},
  };
  return { lane: new MarkerLaneControl(host), seeks };
}

describe('the marker lane control', () => {
  it('starts with the kinds the host keeps', () => {
    const { lane } = control({ current: [marker(1000, 'miss'), marker(2000, 'hit50')] }, ['hit50']);
    expect(lane.marks().markers.map((entry) => entry.kind)).toEqual(['hit50']);
    expect(lane.marks().counts.miss).toBe(1);
  });

  it('draws again when the markers are replaced, with the same timeline', () => {
    const source = { current: [] as readonly TimelineMarker[] };
    const { lane, seeks } = control(source);
    expect(lane.marks().markers).toEqual([]);
    expect(lane.jump(0, 1)).toBe(false);
    // The markers arrive late: counts, lane and jumps follow.
    source.current = [marker(3000, 'miss')];
    expect(lane.marks().markers).toHaveLength(1);
    expect(lane.marks().counts.miss).toBe(1);
    expect(lane.jump(0, 1)).toBe(true);
    expect(seeks).toEqual([3000]);
    source.current = [marker(4000, 'hit100')];
    expect(lane.marks().markers.map((entry) => entry.at)).toEqual([4000]);
  });
});
