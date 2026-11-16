/** The studio's marker lane: the kinds kept in video time, the filter, the jumps. */
import { describe, expect, it } from 'vitest';
import type { EditTimeline } from '@ord/core/edit';
import type { TimelineMarker } from '../src/playback/timeline-markers.ts';
import {
  adjacentLaneMarker,
  laneCounts,
  laneMarkers,
  readShownKinds,
  shownMarkers,
  writeShownKinds,
} from '../src/studio/timeline/marker-lane.ts';

/** A play clip showing beatmap time 1000..9000 from video time 5000, at rate 1 (or 2). */
const timeline = (rate = 1, clips = 1): EditTimeline =>
  ({
    clockRate: rate,
    video: [
      {
        disabled: false,
        clips: Array.from({ length: clips }, (_, index) => ({
          kind: 'playfield',
          disabled: false,
          start: 5000 + index * 20_000,
          inPoint: 1000,
          outPoint: 9000,
        })),
      },
    ],
  }) as unknown as EditTimeline;

const marker = (
  time: number,
  kind: TimelineMarker['kind'],
  extra: Partial<TimelineMarker> = {},
): TimelineMarker => ({ time, kind, objectIndex: 0, ...extra });

describe('the markers of the studio lane', () => {
  const markers = [
    marker(2000, 'hit100'),
    marker(3000, 'miss', { comboBefore: 120 }),
    marker(4000, 'sliderBreak', { comboBefore: 5 }),
    marker(500, 'hit50'),
  ];

  it('keep their kind and say it with the time in the tip, and a miss adds the combo lost', () => {
    const lane = laneMarkers(markers, timeline());
    expect(lane.map((entry) => [entry.at, entry.kind])).toEqual([
      [6000, 'hit100'],
      [7000, 'miss'],
      [8000, 'sliderBreak'],
    ]);
    expect(lane[0]!.tip).toBe('100 · 0:06.00');
    expect(lane[1]!.tip).toBe('Miss · 0:07.00 · combo 120 → 0');
  });

  it('are drawn once for each play clip that shows them, at the clip’s rate', () => {
    expect(laneMarkers(markers, timeline(1, 2)).map((entry) => entry.at)).toEqual([
      6000, 7000, 8000, 26_000, 27_000, 28_000,
    ]);
    expect(laneMarkers(markers, timeline(2)).map((entry) => entry.at)).toEqual([5500, 6000, 6500]);
  });

  it('are counted by kind, and filtered by the kinds shown', () => {
    const lane = laneMarkers(markers, timeline());
    expect(laneCounts(lane)).toEqual({ miss: 1, sliderBreak: 1, hit100: 1, hit50: 0 });
    expect(shownMarkers(lane, new Set(['miss', 'hit100'])).map((entry) => entry.kind)).toEqual([
      'hit100',
      'miss',
    ]);
  });
});

describe('the jump to the next and previous marker', () => {
  const lane = laneMarkers(
    [marker(2000, 'hit100'), marker(3000, 'miss'), marker(4000, 'hit50'), marker(5000, 'miss')],
    timeline(),
  );
  const all = new Set(['miss', 'sliderBreak', 'hit100', 'hit50'] as const);

  it('goes to the neighbour in the direction, past the one the playhead is on', () => {
    expect(adjacentLaneMarker(lane, all, 7000, 1)?.at).toBe(8000);
    expect(adjacentLaneMarker(lane, all, 7000, -1)?.at).toBe(6000);
    expect(adjacentLaneMarker(lane, all, 8000, 1)?.at).toBe(9000);
    expect(adjacentLaneMarker(lane, all, 6000, -1)).toBeNull();
    expect(adjacentLaneMarker(lane, all, 9000, 1)).toBeNull();
  });

  it('skips the kinds the filter hides', () => {
    const misses = new Set(['miss'] as const);
    expect(adjacentLaneMarker(lane, misses, 6000, 1)?.at).toBe(7000);
    expect(adjacentLaneMarker(lane, misses, 7000, 1)?.at).toBe(9000);
    expect(adjacentLaneMarker(lane, misses, 10_000, -1)?.at).toBe(9000);
    expect(adjacentLaneMarker(lane, new Set(), 0, 1)).toBeNull();
  });
});

describe('the kinds kept on this computer', () => {
  const memory = (): Pick<Storage, 'getItem' | 'setItem'> & { value: string | null } => ({
    value: null,
    getItem() {
      return this.value;
    },
    setItem(_key: string, value: string) {
      this.value = value;
    },
  });

  it('are all of them until something is kept, and come back as kept', () => {
    const storage = memory();
    expect([...readShownKinds(storage)]).toEqual(['miss', 'sliderBreak', 'hit100', 'hit50']);
    writeShownKinds(storage, new Set(['hit100', 'miss']));
    expect([...readShownKinds(storage)]).toEqual(['miss', 'hit100']);
  });

  it('are all of them when the storage cannot be read or holds nonsense', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readShownKinds(broken).size).toBe(4);
    expect(() => writeShownKinds(broken, new Set(['miss']))).not.toThrow();
    expect(readShownKinds({ getItem: () => '{"a":1}', setItem() {} }).size).toBe(4);
    expect(readShownKinds(null).size).toBe(4);
  });
});
