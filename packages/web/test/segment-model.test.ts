import { describe, expect, it } from 'vitest';
import { DEFAULT_TRANSITION } from '@ord/core';
import type { Segment, Transition } from '@ord/core';
import {
  addSegment,
  normalizeSegments,
  removeSegment,
  setTransition,
  snapTime,
  splitSegment,
} from '../src/play/segment-model.ts';

const PLAY = { start: -2000, end: 100_000 };

function tr(changes: Partial<Transition> = {}): Transition {
  return { ...DEFAULT_TRANSITION, ...changes };
}

function seg(start: number, end: number, changes: Partial<Transition> = {}): Segment {
  return { start, end, transition: tr(changes) };
}

/** The segments as `start-end`. */
function spans(segments: readonly Segment[]): string[] {
  return segments.map((segment) => `${segment.start}-${segment.end}`);
}

describe('normalizeSegments', () => {
  it('clamps to the play, sorts, merges overlaps and drops the too short', () => {
    const result = normalizeSegments(
      [
        seg(50_000, 60_000, { kind: 'card' }),
        seg(-9000, 5000, { kind: 'fade' }),
        seg(55_000, 70_000, { kind: 'crossfade' }),
        seg(99_800, 120_000),
        seg(20_000, 20_400),
        seg(Number.NaN, 30_000),
      ],
      PLAY.start,
      PLAY.end,
    );
    expect(spans(result)).toEqual(['-2000-5000', '50000-70000']);
    expect(result.map((segment) => segment.transition.kind)).toEqual(['fade', 'card']);
  });

  it('keeps segments that only touch, and keeps exactly the shortest length', () => {
    const result = normalizeSegments([seg(1000, 1500), seg(1500, 3000)], PLAY.start, PLAY.end);
    expect(spans(result)).toEqual(['1000-1500', '1500-3000']);
  });

  it('shares nothing with its input', () => {
    const input = [seg(0, 10_000)];
    const result = normalizeSegments(input, PLAY.start, PLAY.end);
    result[0]!.transition.kind = 'card';
    result[0]!.end = 5;
    expect(input[0]).toEqual(seg(0, 10_000));
  });
});

describe('the segment operations', () => {
  it('adds a segment either way round, with the default transition', () => {
    const result = addSegment([seg(0, 10_000, { kind: 'fade' })], 40_000, 20_000, PLAY);
    expect(spans(result)).toEqual(['0-10000', '20000-40000']);
    expect(result[1]!.transition).toEqual(DEFAULT_TRANSITION);
    expect(result[1]!.transition).not.toBe(DEFAULT_TRANSITION);
    // Over another, the two merge into the first.
    expect(spans(addSegment(result, 5000, 25_000, PLAY))).toEqual(['0-40000']);
  });

  it('splits with a cut between the halves; the second keeps the transition after', () => {
    const before = [seg(0, 10_000, { kind: 'fade' }), seg(20_000, 30_000)];
    const result = splitSegment(before, 4000);
    expect(spans(result)).toEqual(['0-4000', '4000-10000', '20000-30000']);
    expect(result.map((segment) => segment.transition.kind)).toEqual(['cut', 'fade', 'cut']);
  });

  it('does not split outside a segment or too near its ends', () => {
    const before = [seg(0, 10_000)];
    for (const time of [15_000, 0, 10_000, 499, 9600]) {
      expect(spans(splitSegment(before, time)), String(time)).toEqual(['0-10000']);
    }
    expect(spans(splitSegment(before, 500))).toEqual(['0-500', '500-10000']);
  });

  it('removes a segment', () => {
    const before = [seg(0, 10_000), seg(20_000, 30_000), seg(40_000, 50_000)];
    expect(spans(removeSegment(before, 1))).toEqual(['0-10000', '40000-50000']);
    expect(spans(removeSegment(before, 7))).toEqual(spans(before));
  });

  it('sets one transition or all of them', () => {
    const before = [seg(0, 10_000), seg(20_000, 30_000), seg(40_000, 50_000)];
    const card = tr({ kind: 'card', cardMs: 2000 });
    const one = setTransition(before, 1, card);
    expect(one.map((segment) => segment.transition.kind)).toEqual(['cut', 'card', 'cut']);
    expect(one[1]!.transition).not.toBe(card);
    const all = setTransition(before, 'all', card);
    expect(all.every((segment) => segment.transition.cardMs === 2000)).toBe(true);
    expect(before[1]!.transition.kind).toBe('cut');
  });

  it('snaps to the nearest target within the tolerance', () => {
    expect(snapTime(1000, [900, 1080, 5000], 100)).toBe(1080);
    expect(snapTime(1000, [900, 1100], 100)).toBe(900);
    expect(snapTime(1000, [800, 1200], 100)).toBe(1000);
    expect(snapTime(1000, [], 100)).toBe(1000);
  });
});
