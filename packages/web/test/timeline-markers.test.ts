import { describe, expect, it } from 'vitest';
import { createGame, framesFromInputs, framesWithUpdates, recordPlay } from '@ord/core';
import type { GameEvent, GameInput, HitResult } from '@ord/core';
import {
  MARKER_LEAD_MS,
  adjacentMarker,
  failTime,
  markedFailTime,
  markerCounts,
  markerTarget,
  markerTip,
  markersBeforeFail,
  markersOf,
  timelineMarkers,
} from '../src/playback/timeline-markers.ts';
import type { MarkerKind, TimelineMarker } from '../src/playback/timeline-markers.ts';
import { makeMap } from './play-helpers.ts';

const AT = { x: 0, y: 0 };

function judgement(
  time: number,
  objectIndex: number,
  result: HitResult,
  extra: { hitOffset?: number; combo?: number } = {},
): GameEvent {
  return {
    type: 'judgement',
    time,
    objectIndex,
    objectKind: 'circle',
    result,
    position: AT,
    scoreGained: 0,
    combo: extra.combo ?? 0,
    ...(extra.hitOffset === undefined ? {} : { hitOffset: extra.hitOffset, hitResult: 100 }),
  };
}

function sliderPoint(
  time: number,
  objectIndex: number,
  hit: boolean,
  result: HitResult = hit ? 'largeTickHit' : 'largeTickMiss',
): GameEvent {
  return {
    type: 'sliderPoint',
    time,
    objectIndex,
    eventIndex: 1,
    kind: 'tick',
    hit,
    result,
    position: AT,
    scoreGained: 0,
    combo: 0,
  };
}

const comboBreak = (time: number, combo: number): GameEvent => ({
  type: 'comboBreak',
  time,
  combo,
});

describe('timelineMarkers', () => {
  it('marks misses, 100s and 50s of objects, with the offset of a click', () => {
    const markers = timelineMarkers([
      judgement(1000, 0, 300, { combo: 1 }),
      judgement(1500, 1, 100, { hitOffset: 52.4, combo: 2 }),
      judgement(2000, 2, 50, { combo: 3 }),
      judgement(2500, 3, 0),
      comboBreak(2500, 3),
      judgement(3000, 4, 0),
    ]);
    expect(markers).toEqual([
      { time: 1500, kind: 'hit100', objectIndex: 1, hitOffset: 52.4 },
      { time: 2000, kind: 'hit50', objectIndex: 2 },
      { time: 2500, kind: 'miss', objectIndex: 3, comboBefore: 3 },
      // No combo to lose.
      { time: 3000, kind: 'miss', objectIndex: 4, comboBefore: 0 },
    ]);
  });

  it('marks a combo break without a miss as a slider break of the slider that broke it', () => {
    const markers = timelineMarkers([
      judgement(1000, 0, 300, { combo: 1 }),
      sliderPoint(1800, 1, true),
      sliderPoint(2100, 1, false),
      comboBreak(2100, 25),
      // The slider's own result comes later, a 100 without an offset.
      judgement(2400, 1, 100),
    ]);
    expect(markers).toEqual([
      { time: 2100, kind: 'sliderBreak', objectIndex: 1, comboBefore: 25 },
      { time: 2400, kind: 'hit100', objectIndex: 1 },
    ]);
  });

  it("marks a slider's part judged like an object (lazer's head) as a miss, 100 or 50", () => {
    const markers = timelineMarkers([
      sliderPoint(1000, 0, true, 100),
      sliderPoint(2000, 1, false, 0),
      comboBreak(2000, 12),
      sliderPoint(2300, 1, true),
      judgement(2600, 1, 'ignoreHit'),
    ]);
    expect(markers).toEqual([
      { time: 1000, kind: 'hit100', objectIndex: 0 },
      // The combo break is the miss's, not a slider break.
      { time: 2000, kind: 'miss', objectIndex: 1, comboBefore: 12 },
    ]);
  });

  it('gives a combo break at the time of a miss to the miss, not to a slider', () => {
    // A slider's point and a circle missed at the same time: one marker, the miss.
    const markers = timelineMarkers([
      sliderPoint(3000, 5, false),
      comboBreak(3000, 40),
      judgement(3000, 6, 0),
    ]);
    expect(markers).toEqual([{ time: 3000, kind: 'miss', objectIndex: 6, comboBefore: 40 }]);
  });

  it('has nothing for a perfect play, and keeps events of the same time in order', () => {
    expect(timelineMarkers([judgement(1000, 0, 300), judgement(1200, 1, 300)])).toEqual([]);
    const markers = timelineMarkers([judgement(1000, 0, 50), judgement(1000, 1, 100)]);
    expect(markers.map((marker) => marker.objectIndex)).toEqual([0, 1]);
  });

  it('agrees with the engine on a play with a miss, a 100 and a slider break', () => {
    // Three circles and a slider with a tick: the first circle is hit on time, the
    // second is never clicked, the third is clicked 50 ms late (a 100 at OD 8), and
    // the slider's head is hit but the cursor stays on it, so the tick is missed.
    const beatmap = makeMap([
      '100,100,1000,1,0',
      '200,100,1500,1,0',
      '300,100,2000,1,0',
      '100,200,3000,2,0,L|380:200,1,280',
    ]);
    const inputs: GameInput[] = [
      { type: 'move', time: 0, x: 100, y: 100 },
      { type: 'press', time: 1000, source: 'auto1' },
      { type: 'release', time: 1050, source: 'auto1' },
      { type: 'move', time: 1990, x: 300, y: 100 },
      { type: 'press', time: 2050, source: 'auto2' },
      { type: 'release', time: 2100, source: 'auto2' },
      { type: 'move', time: 2900, x: 100, y: 200 },
      { type: 'press', time: 3000, source: 'auto1' },
      { type: 'release', time: 4200, source: 'auto1' },
    ];
    const game = createGame(beatmap);
    const { events } = recordPlay(
      game,
      framesWithUpdates(framesFromInputs(inputs), game.rules.updates),
    );
    const markers = timelineMarkers(events);
    const counts = markerCounts(markers);
    expect(counts.miss).toBe(game.counts.countMiss);
    expect(counts.hit100).toBe(game.counts.count100);
    expect(counts.hit50).toBe(game.counts.count50);
    expect(markers.find((marker) => marker.kind === 'miss')).toMatchObject({
      objectIndex: 1,
      comboBefore: 1,
    });
    expect(markers.find((marker) => marker.objectIndex === 2)).toMatchObject({
      kind: 'hit100',
      hitOffset: 50,
    });
    expect(markers.find((marker) => marker.kind === 'sliderBreak')).toMatchObject({
      objectIndex: 3,
    });
    expect(failTime(events)).toBeNull();
  });
});

describe('the fail', () => {
  it('is at the time of the failed event', () => {
    expect(failTime([judgement(1000, 0, 0), { type: 'failed', time: 1200 }])).toBe(1200);
    expect(failTime([{ type: 'completed', time: 900 }])).toBeNull();
  });

  it('is only a stop: a play marked failed that goes on has none', () => {
    const events: GameEvent[] = [
      judgement(1000, 0, 100),
      { type: 'markedFailed', time: 1200 },
      judgement(1500, 1, 0),
    ];
    expect(failTime(events)).toBeNull();
    // Nothing ends the markers: every judgement of the play is there.
    expect(markersOf(events).failTime).toBeNull();
    expect(markersOf(events).markers.map((marker) => marker.time)).toEqual([1000, 1500]);
  });

  it('is marked where the play stops, or where a play that goes on ran out of health', () => {
    expect(markedFailTime([judgement(1000, 0, 0), { type: 'failed', time: 1200 }])).toBe(1200);
    expect(markedFailTime([judgement(1000, 0, 0), { type: 'markedFailed', time: 1100 }])).toBe(
      1100,
    );
    expect(markedFailTime([{ type: 'completed', time: 900 }])).toBeNull();
  });

  it('ends the markers: the misses of the fail animation are left out', () => {
    const events: GameEvent[] = [
      judgement(1000, 0, 100),
      judgement(1500, 1, 0),
      { type: 'failed', time: 1500 },
      judgement(1700, 2, 0),
    ];
    const markers = timelineMarkers(events);
    expect(markers.map((marker) => marker.time)).toEqual([1000, 1500, 1700]);
    expect(markersBeforeFail(markers, failTime(events)).map((marker) => marker.time)).toEqual([
      1000, 1500,
    ]);
    expect(markersBeforeFail(markers, null)).toEqual(markers);
  });

  it('comes where the engine fails a play that misses everything', () => {
    // Sixty circles and no clicks: the health runs out long before the end.
    const beatmap = makeMap(
      Array.from({ length: 60 }, (_, k) => `${100 + (k % 5) * 70},200,${1000 + k * 200},1,0`),
    );
    const game = createGame(beatmap);
    const frames = Array.from({ length: 281 }, (_, k) => ({
      time: k * 50,
      position: { x: 256, y: 192 },
      keys: [],
    }));
    const { events } = recordPlay(game, framesWithUpdates(frames, game.rules.updates));
    const fail = failTime(events);
    expect(fail).not.toBeNull();
    const markers = markersBeforeFail(timelineMarkers(events), fail);
    expect(markers.length).toBeGreaterThan(0);
    expect(markers.length).toBeLessThan(60);
    expect(markers.every((marker) => marker.kind === 'miss' && marker.time <= fail!)).toBe(true);
  });
});

describe('marker jumps', () => {
  const range = { start: -1500, end: 20000 };
  const marker = (time: number, kind: MarkerKind): TimelineMarker => ({
    time,
    kind,
    objectIndex: 0,
  });
  const markers = [
    marker(2000, 'miss'),
    marker(4000, 'hit100'),
    marker(6000, 'sliderBreak'),
    marker(9000, 'miss'),
  ];
  const all = new Set<MarkerKind>(['miss', 'sliderBreak', 'hit100', 'hit50']);

  it('land a second before the marker, within the timeline', () => {
    expect(MARKER_LEAD_MS).toBe(1000);
    expect(markerTarget(4000, range)).toBe(3000);
    expect(markerTarget(-1000, range)).toBe(-1500);
  });

  it('go to the next and previous marker, from a marker on to the one after it', () => {
    let time = 0;
    const visited: number[] = [];
    for (;;) {
      const next = adjacentMarker(markers, all, time, 1, range);
      if (next === null) break;
      visited.push(next.time);
      time = markerTarget(next.time, range);
    }
    expect(visited).toEqual([2000, 4000, 6000, 9000]);
    expect(adjacentMarker(markers, all, time, -1, range)?.time).toBe(6000);
    // Past a marker, the previous jump goes back to it.
    expect(adjacentMarker(markers, all, 6500, -1, range)?.time).toBe(6000);
    expect(adjacentMarker(markers, all, 500, -1, range)).toBeNull();
  });

  it('only go to the kinds shown', () => {
    const misses = new Set<MarkerKind>(['miss']);
    expect(adjacentMarker(markers, misses, 1000, 1, range)?.time).toBe(9000);
    expect(adjacentMarker(markers, new Set(), 0, 1, range)).toBeNull();
  });
});

describe('markerTip', () => {
  it('says what happened, when, and the combo lost or the offset', () => {
    expect(markerTip({ time: 0, kind: 'miss', objectIndex: 0, comboBefore: 120 }, '1:02.34')).toBe(
      'Miss · 1:02.34 · combo 120 → 0',
    );
    expect(
      markerTip({ time: 0, kind: 'sliderBreak', objectIndex: 0, comboBefore: 7 }, '0:05.00'),
    ).toBe('Slider break · 0:05.00 · combo 7 → 0');
    expect(markerTip({ time: 0, kind: 'hit100', objectIndex: 0, hitOffset: -8.4 }, '0:01.00')).toBe(
      '100 · 0:01.00 · −8 ms',
    );
    expect(markerTip({ time: 0, kind: 'hit50', objectIndex: 0 }, '0:01.00')).toBe('50 · 0:01.00');
  });
});
