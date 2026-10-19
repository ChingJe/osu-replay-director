import { describe, expect, it } from 'vitest';
import type { GameEvent, GameFrame, ProcessedBeatmap } from '@ord/core';
import {
  FLASHLIGHT_RADIUS,
  FLASHLIGHT_SLIDER_DIM,
  comboScale,
  flashlightAt,
  flashlightTimeline,
} from '../src/play/flashlight.ts';
import { darknessAt } from '../src/render/flashlight.ts';

/** A beatmap with nothing but a slider at 1000 and a break from 5000 to 8000. */
const BEATMAP = {
  hitObjects: [{ kind: 'slider', time: 1000 }],
  breaks: [{ startTime: 5000, endTime: 8000 }],
} as unknown as ProcessedBeatmap;

function frame(time: number, x: number, y: number): GameFrame {
  return { time, position: { x, y }, keys: [] };
}

function judgement(time: number, combo: number): GameEvent {
  return {
    type: 'judgement',
    time,
    objectIndex: 0,
    objectKind: 'circle',
    result: 300,
    position: { x: 0, y: 0 },
    scoreGained: 300,
    combo,
  };
}

describe('the Flashlight mod', () => {
  it('shrinks the light at 100 and 200 combo, as stable does', () => {
    expect(comboScale(0)).toBe(1);
    expect(comboScale(99)).toBe(1);
    expect(comboScale(100)).toBe(0.8125);
    expect(comboScale(199)).toBe(0.8125);
    expect(comboScale(200)).toBe(0.625);
  });

  it('changes size at a fixed speed, and grows 2.5 times in breaks', () => {
    const timeline = flashlightTimeline(BEATMAP, [frame(0, 100, 100)], [judgement(2000, 100)]);
    expect(flashlightAt(timeline, 1999).radius).toBe(FLASHLIGHT_RADIUS);
    // 125 to 101.5625 at 125 x 1.875 / 1000 per ms: 100 ms.
    expect(flashlightAt(timeline, 2050).radius).toBeCloseTo(125 - 23.4375 / 2, 6);
    expect(flashlightAt(timeline, 2100).radius).toBeCloseTo(101.5625, 6);
    expect(flashlightAt(timeline, 4000).radius).toBeCloseTo(101.5625, 6);
    // In the break it heads for 312.5: 100 ms in, it has grown by 23.4375.
    expect(flashlightAt(timeline, 5100).radius).toBeCloseTo(101.5625 + 23.4375, 6);
    expect(flashlightAt(timeline, 7000).radius).toBeCloseTo(312.5, 6);
    expect(flashlightAt(timeline, 9000).radius).toBeCloseTo(101.5625, 6);
  });

  it('follows the cursor with a delay', () => {
    const timeline = flashlightTimeline(BEATMAP, [frame(0, 100, 100), frame(1000, 300, 100)], []);
    expect(flashlightAt(timeline, 900)).toMatchObject({ x: 100, y: 100 });
    // Each 1/60 s it moves the eased share (2 - s) x s of the way, s = 16.7 / 120.
    const share = 1000 / 60 / 120;
    const eased = share * (2 - share);
    expect(flashlightAt(timeline, 1000).x).toBeCloseTo(100 + 200 * eased, 6);
    const later = flashlightAt(timeline, 1100).x;
    expect(later).toBeGreaterThan(100 + 200 * eased);
    expect(later).toBeLessThan(300);
    expect(flashlightAt(timeline, 2000).x).toBeCloseTo(300, 3);
  });

  it('dims the light while a slider that has started is followed', () => {
    const tracking = (time: number, value: boolean): GameEvent => ({
      type: 'sliderTracking',
      time,
      objectIndex: 0,
      tracking: value,
    });
    const timeline = flashlightTimeline(
      BEATMAP,
      [frame(0, 100, 100)],
      [tracking(950, true), tracking(1500, false)],
    );
    expect(flashlightAt(timeline, 980).dim).toBe(0);
    expect(flashlightAt(timeline, 1000).dim).toBe(FLASHLIGHT_SLIDER_DIM);
    expect(flashlightAt(timeline, 1499).dim).toBe(FLASHLIGHT_SLIDER_DIM);
    expect(flashlightAt(timeline, 1500).dim).toBe(0);
  });

  it('fades the darkness in from the radius to 1.4 times it', () => {
    expect(darknessAt(0)).toBe(0);
    expect(darknessAt(1)).toBe(0);
    expect(darknessAt(1.2)).toBeCloseTo(0.5, 6);
    expect(darknessAt(1.4)).toBe(1);
    expect(darknessAt(3)).toBe(1);
  });
});
