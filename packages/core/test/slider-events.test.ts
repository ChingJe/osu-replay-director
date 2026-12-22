import { describe, expect, it } from 'vitest';
import {
  computeSliderTiming,
  generateSliderEvents,
  tailJudgeTime,
} from '../src/objects/slider-events.ts';
import type { SliderEventDescriptor, SliderTimingInput } from '../src/objects/slider-events.ts';

const BASE: SliderTimingInput = {
  beatLength: 500,
  sliderVelocity: 1,
  sliderMultiplier: 1.4,
  sliderTickRate: 1,
  formatVersion: 14,
};

function ofKind(events: SliderEventDescriptor[], kind: string): SliderEventDescriptor[] {
  return events.filter((event) => event.kind === kind);
}

describe('computeSliderTiming', () => {
  it('moves 100 x multiplier pixels per beat at velocity 1', () => {
    const { velocity, tickDistance } = computeSliderTiming(BASE);
    // 140 px per 500 ms.
    expect(velocity).toBeCloseTo(0.28, 12);
    expect(tickDistance).toBeCloseTo(140, 9);
  });

  it('scales with the slider velocity multiplier', () => {
    expect(computeSliderTiming({ ...BASE, sliderVelocity: 2 }).velocity).toBeCloseTo(0.56, 12);
    expect(computeSliderTiming({ ...BASE, sliderVelocity: 0.5 }).velocity).toBeCloseTo(0.14, 12);
    expect(computeSliderTiming({ ...BASE, sliderVelocity: 2 }).tickDistance).toBeCloseTo(280, 9);
  });

  it('scales inversely with the beat length', () => {
    expect(computeSliderTiming({ ...BASE, beatLength: 250 }).velocity).toBeCloseTo(0.56, 12);
  });

  it('divides the tick distance by the tick rate', () => {
    expect(computeSliderTiming({ ...BASE, sliderTickRate: 2 }).tickDistance).toBeCloseTo(70, 9);
    expect(computeSliderTiming({ ...BASE, sliderTickRate: 4 }).tickDistance).toBeCloseTo(35, 9);
    expect(computeSliderTiming({ ...BASE, sliderTickRate: 0.5 }).tickDistance).toBeCloseTo(280, 9);
  });

  it('handles the velocity limits', () => {
    expect(computeSliderTiming({ ...BASE, sliderVelocity: 10 }).velocity).toBeCloseTo(2.8, 12);
    expect(computeSliderTiming({ ...BASE, sliderVelocity: 0.1 }).velocity).toBeCloseTo(0.028, 12);
  });

  it('keeps ticks at a fixed time interval before format v8', () => {
    const modern = computeSliderTiming({ ...BASE, sliderVelocity: 2, formatVersion: 8 });
    const old = computeSliderTiming({ ...BASE, sliderVelocity: 2, formatVersion: 7 });
    expect(modern.tickDistance).toBeCloseTo(280, 9);
    expect(old.tickDistance).toBeCloseTo(140, 9);
    expect(old.velocity).toBe(modern.velocity);
  });

  it('gives the single-span duration length / velocity', () => {
    // 280 px at 1.4 x 2 = 280 px per 400 ms beat: exactly one beat.
    const { velocity } = computeSliderTiming({ ...BASE, beatLength: 400, sliderVelocity: 2 });
    expect(280 / velocity).toBeCloseTo(400, 9);
  });

  it('rounds the velocity multiplier through single precision like stable', () => {
    // 210 px at 1.4 x 1.5 would be exactly one 400 ms beat, but -100 / 1.5 is
    // not representable as a float, which makes the slider a hair shorter.
    const { velocity } = computeSliderTiming({ ...BASE, beatLength: 400, sliderVelocity: 1.5 });
    const duration = 210 / velocity;
    expect(duration).toBeCloseTo(400, 3);
    expect(duration).not.toBe(400);
    expect(velocity).toBe(140 / (400 * (Math.fround(100 / 1.5) / 100)));
  });
});

describe('tailJudgeTime', () => {
  it('is 36 ms before the end of a long slider', () => {
    expect(tailJudgeTime(1000, 500, 1)).toBe(1464);
    expect(tailJudgeTime(1000, 500, 3)).toBe(2464);
  });

  it('is the midpoint of a slider shorter than 72 ms', () => {
    expect(tailJudgeTime(1000, 60, 1)).toBe(1030);
    expect(tailJudgeTime(1000, 20, 3)).toBe(1030);
  });

  it('agrees at exactly 72 ms', () => {
    expect(tailJudgeTime(1000, 72, 1)).toBe(1036);
  });

  it('is the start time of a slider without duration', () => {
    expect(tailJudgeTime(1000, 0, 1)).toBe(1000);
  });
});

describe('generateSliderEvents', () => {
  it('produces head and tail only when the slider is shorter than the tick distance', () => {
    const events = generateSliderEvents(1000, 250, 0.28, 140, 70, 1);
    expect(events.map((event) => event.kind)).toEqual(['head', 'tail']);
    expect(events[0]).toEqual({ kind: 'head', time: 1000, spanIndex: 0, pathProgress: 0 });
    expect(events[1]).toEqual({ kind: 'tail', time: 1214, spanIndex: 0, pathProgress: 1 });
  });

  it('places ticks every tick distance', () => {
    // 350 px at 0.28 px/ms = 1250 ms; ticks at 140 and 280 px.
    const events = generateSliderEvents(1000, 1250, 0.28, 140, 350, 1);
    const ticks = ofKind(events, 'tick');
    expect(ticks).toHaveLength(2);
    expect(ticks[0]!.time).toBeCloseTo(1500, 9);
    expect(ticks[0]!.pathProgress).toBeCloseTo(0.4, 12);
    expect(ticks[1]!.time).toBeCloseTo(2000, 9);
    expect(ticks[1]!.pathProgress).toBeCloseTo(0.8, 12);
    expect(ofKind(events, 'repeat')).toHaveLength(0);
  });

  it('omits a tick that would coincide with the end', () => {
    // 280 px: the second tick would land exactly on the tail.
    const events = generateSliderEvents(0, 1000, 0.28, 140, 280, 1);
    expect(ofKind(events, 'tick').map((tick) => tick.pathProgress)).toEqual([0.5]);
  });

  it('omits a tick less than 10 ms of travel from the end', () => {
    // 10 ms of travel is 2.8 px. At 142 px the tick at 140 px is 2 px from the end.
    expect(ofKind(generateSliderEvents(0, 142 / 0.28, 0.28, 140, 142, 1), 'tick')).toHaveLength(0);
    // At 143 px it is 3 px from the end and stays.
    expect(ofKind(generateSliderEvents(0, 143 / 0.28, 0.28, 140, 143, 1), 'tick')).toHaveLength(1);
  });

  it('omits a tick exactly 10 ms from the end', () => {
    // velocity 0.25 px/ms -> 2.5 px; length 102.5 with a tick at 100 px.
    expect(ofKind(generateSliderEvents(0, 410, 0.25, 100, 102.5, 1), 'tick')).toHaveLength(0);
    expect(ofKind(generateSliderEvents(0, 411, 0.25, 100, 102.75, 1), 'tick')).toHaveLength(1);
  });

  it('mirrors tick times on reversed spans while keeping their positions', () => {
    const events = generateSliderEvents(1000, 1250, 0.28, 140, 350, 3);
    expect(events.map((event) => event.kind)).toEqual([
      'head',
      'tick',
      'tick',
      'repeat',
      'tick',
      'tick',
      'repeat',
      'tick',
      'tick',
      'tail',
    ]);

    const ticks = ofKind(events, 'tick');
    // Span 0 runs forwards: 140 px then 280 px.
    expect(ticks[0]!.pathProgress).toBeCloseTo(0.4, 12);
    expect(ticks[1]!.pathProgress).toBeCloseTo(0.8, 12);
    expect(ticks[0]!.time).toBeCloseTo(1500, 9);
    expect(ticks[1]!.time).toBeCloseTo(2000, 9);
    // Span 1 runs backwards: the 280 px tick comes first, 70 px after the turn.
    expect(ticks[2]!.pathProgress).toBeCloseTo(0.8, 12);
    expect(ticks[3]!.pathProgress).toBeCloseTo(0.4, 12);
    expect(ticks[2]!.time).toBeCloseTo(2250 + 250, 9);
    expect(ticks[3]!.time).toBeCloseTo(2250 + 750, 9);
    expect(ticks[2]!.spanIndex).toBe(1);
    // Span 2 runs forwards again.
    expect(ticks[4]!.pathProgress).toBeCloseTo(0.4, 12);
    expect(ticks[4]!.time).toBeCloseTo(3500 + 500, 9);
    expect(ticks[5]!.time).toBeCloseTo(3500 + 1000, 9);
  });

  it('places repeats at span boundaries, alternating path ends', () => {
    const events = generateSliderEvents(1000, 1250, 0.28, 140, 350, 3);
    const repeats = ofKind(events, 'repeat');
    expect(repeats).toEqual([
      { kind: 'repeat', time: 2250, spanIndex: 0, pathProgress: 1 },
      { kind: 'repeat', time: 3500, spanIndex: 1, pathProgress: 0 },
    ]);
  });

  it('ends on the far end for odd span counts and on the head for even ones', () => {
    const odd = generateSliderEvents(0, 500, 0.28, 140, 140, 3).at(-1)!;
    const even = generateSliderEvents(0, 500, 0.28, 140, 140, 2).at(-1)!;
    expect(odd).toEqual({ kind: 'tail', time: 1464, spanIndex: 2, pathProgress: 1 });
    expect(even).toEqual({ kind: 'tail', time: 964, spanIndex: 1, pathProgress: 0 });
  });

  it('judges the tail at the midpoint of a very short slider', () => {
    const events = generateSliderEvents(1000, 40, 0.28, 140, 11.2, 1);
    expect(events.at(-1)!.time).toBe(1020);
  });

  it('generates no ticks for a slider without length', () => {
    const events = generateSliderEvents(1000, 0, 0.28, 140, 0, 1);
    expect(events.map((event) => event.kind)).toEqual(['head', 'tail']);
    expect(events[1]!.time).toBe(1000);
  });

  it('stops adding ticks when a slider asks for an absurd number of them', () => {
    // 1,000 ticks a span, 200 spans.
    const events = generateSliderEvents(0, 1000, 1, 10, 10_010, 200);
    expect(ofKind(events, 'tick')).toHaveLength(100_000);
    expect(ofKind(events, 'repeat')).toHaveLength(199);
    expect(events.at(-1)!.kind).toBe('tail');
  });

  it('counts ticks for a high tick rate', () => {
    // 35 px apart on 350 px: 9 ticks (the 10th would be on the end).
    const events = generateSliderEvents(0, 1250, 0.28, 35, 350, 2);
    expect(ofKind(events, 'tick')).toHaveLength(18);
    expect(events).toHaveLength(1 + 18 + 1 + 1);
  });
});
