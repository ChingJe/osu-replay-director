import { describe, expect, it } from 'vitest';
import type { GameEvent, GameFrame, ProcessedBeatmap } from '@ord/core';
import {
  FLASHLIGHT_RADIUS,
  comboScale,
  flashlightAt,
  flashlightTimeline,
} from '../src/playback/flashlight.ts';
import { darknessAt } from '../src/render/flashlight.ts';

/**
 * A beatmap with nothing but a slider at 1000 (preempt 600: the gameplay
 * starts at -1000), a break from 5000 to 8000 and one too short to count
 * from 9000 to 9600.
 */
const BEATMAP = {
  difficulty: { preempt: 600 },
  hitObjects: [{ kind: 'slider', time: 1000 }],
  breaks: [
    { startTime: 5000, endTime: 8000 },
    { startTime: 9000, endTime: 9600 },
  ],
} as unknown as ProcessedBeatmap;

/** 125 x 1.875 / 1000 per ms: how much the radius changes in 100 ms. */
const RESIZE_PER_100_MS = 23.4375;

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
    // The break from 9000 to 9600 is shorter than 650 ms: no change.
    expect(flashlightAt(timeline, 9300).radius).toBeCloseTo(101.5625, 6);
  });

  it('is at its break size until the gameplay starts and once every object is judged', () => {
    const completed: GameEvent = { type: 'completed', time: 10_000 };
    const timeline = flashlightTimeline(BEATMAP, [frame(0, 100, 100)], [completed]);
    // The gameplay starts max(2000, preempt) before the first object.
    expect(flashlightAt(timeline, -5000).radius).toBe(312.5);
    expect(flashlightAt(timeline, -1000).radius).toBe(312.5);
    expect(flashlightAt(timeline, -900).radius).toBeCloseTo(312.5 - RESIZE_PER_100_MS, 6);
    expect(flashlightAt(timeline, 0).radius).toBe(FLASHLIGHT_RADIUS);
    expect(flashlightAt(timeline, 10_000).radius).toBe(FLASHLIGHT_RADIUS);
    expect(flashlightAt(timeline, 10_100).radius).toBeCloseTo(125 + RESIZE_PER_100_MS, 6);
    expect(flashlightAt(timeline, 12_000).radius).toBe(312.5);

    const longPreempt = { ...BEATMAP, difficulty: { preempt: 2400 } } as ProcessedBeatmap;
    const early = flashlightTimeline(longPreempt, [frame(0, 100, 100)], []);
    expect(flashlightAt(early, -1400).radius).toBe(312.5);
    expect(flashlightAt(early, -1300).radius).toBeCloseTo(312.5 - RESIZE_PER_100_MS, 6);
  });

  it('grows back when the combo breaks', () => {
    const comboBreak: GameEvent = { type: 'comboBreak', time: 3000, combo: 100 };
    const timeline = flashlightTimeline(
      BEATMAP,
      [frame(0, 100, 100)],
      [judgement(2000, 100), comboBreak],
    );
    expect(flashlightAt(timeline, 3000).radius).toBeCloseTo(101.5625, 6);
    expect(flashlightAt(timeline, 3100).radius).toBeCloseTo(FLASHLIGHT_RADIUS, 6);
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

  it('follows a cursor that moves between its frames when the game updates between them', () => {
    const frames = [frame(0, 100, 100), frame(1000, 300, 100), frame(2000, 300, 100)];
    const stepped = flashlightTimeline(BEATMAP, frames, []);
    const moving = flashlightTimeline(BEATMAP, frames, [], { interpolated: true });
    expect(flashlightAt(stepped, 900).x).toBe(100);
    // The cursor moves from x 100 at 0 to 300 at 1000; the light follows it
    // from 600 ms back, every 1/60 s the eased share of the way.
    const cursorX = (time: number) => 100 + (300 - 100) * (time / 1000);
    const share = 1000 / 60 / 120;
    const eased = share * (2 - share);
    let x = cursorX(300);
    for (let step = 300 + 1000 / 60; step < 900; step += 1000 / 60)
      x += (cursorX(step) - x) * eased;
    x += (cursorX(900) - x) * eased;
    expect(flashlightAt(moving, 900)).toMatchObject({ x: x, y: 100 });
    expect(flashlightAt(moving, 3000).x).toBeCloseTo(300, 3);
  });

  it('keeps an interpolated cursor still until a frame without one, as the engine does', () => {
    const frames: GameFrame[] = [
      frame(0, 100, 100),
      { time: 1000, position: null, keys: [] },
      frame(2000, 300, 100),
      frame(4000, 300, 100),
    ];
    const moving = flashlightTimeline(BEATMAP, frames, [], { interpolated: true });
    expect(moving.cursorTimes).toEqual([0, 1000, 2000, 4000]);
    // Still at x 100 until 1000, then on the way to 300 by 2000.
    expect(flashlightAt(moving, 1000).x).toBeCloseTo(100, 9);
    expect(flashlightAt(moving, 1500).x).toBeGreaterThan(100);
    expect(flashlightAt(moving, 1500).x).toBeLessThan(200);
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
    // Darkened by 80 %.
    expect(flashlightAt(timeline, 1000).dim).toBe(0.8);
    expect(flashlightAt(timeline, 1499).dim).toBe(0.8);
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
