import { describe, expect, it } from 'vitest';
import { stableSliderRules } from '../src/rules/stable/slider.ts';
import { stableSliderTime } from '../src/rules/stable/times.ts';
import { makeGame, sliderOf } from './game-helpers.ts';

describe("stable's whole-millisecond slider times", () => {
  it('puts a time that is exactly a whole millisecond one millisecond earlier', () => {
    expect(stableSliderTime(66358)).toBe(66357);
    expect(stableSliderTime(1100)).toBe(1099);
  });

  it('truncates a time between two whole milliseconds', () => {
    expect(stableSliderTime(84202.0843373)).toBe(84202);
    expect(stableSliderTime(119896.1428571)).toBe(119896);
    expect(stableSliderTime(70366.9999927)).toBe(70366);
  });

  it('treats a time a hair above a whole millisecond as that millisecond', () => {
    // Real-shaped ends of sliders whose length or multiplier is a
    // single-precision value (a few millionths of a millisecond above).
    expect(stableSliderTime(102055.0000272)).toBe(102054);
    expect(stableSliderTime(35548.0000033)).toBe(35547);
    expect(stableSliderTime(136162.0000031)).toBe(136161);
    expect(stableSliderTime(149546.0000069)).toBe(149545);
    expect(stableSliderTime(200954.0000076)).toBe(200953);
  });

  it('keeps a time that is clearly above a whole millisecond', () => {
    // Single precision has a granularity of about 0.008 ms at these times.
    expect(stableSliderTime(203132.1428571)).toBe(203132);
    expect(stableSliderTime(1188729.1818182)).toBe(1188729);
    expect(stableSliderTime(16052.0909091)).toBe(16052);
  });

  describe('on a slider (28 px at 0.28 px/ms, starting at 1000)', () => {
    function end(length: string): { end: number; tail: number } {
      const slider = sliderOf(makeGame({ hitObjects: [`100,100,1000,2,0,L|128:100,1,${length}`] }));
      const tail = slider.events.find((event) => event.kind === 'tail')!;
      return {
        end: stableSliderRules.endTime!(slider),
        tail: stableSliderRules.pointTiming(slider, tail).time,
      };
    }

    it('ends and checks the tail as for an exact length', () => {
      expect(end('28')).toEqual({ end: 1099, tail: 1063 });
    });

    it('does so for the next single-precision length too (end 1100.0000068)', () => {
      expect(end('28.0000019073486')).toEqual({ end: 1099, tail: 1063 });
    });

    it('moves to the next millisecond once the length adds a whole one', () => {
      expect(end('28.28')).toEqual({ end: 1100, tail: 1064 });
      expect(end('28.2800007')).toEqual({ end: 1100, tail: 1064 });
    });

    it('moves on for a length clearly past the whole millisecond', () => {
      // 28.3 px takes 101.07 ms: a different millisecond from the exact 28.28.
      expect(end('28.3')).toEqual({ end: 1101, tail: 1065 });
    });
  });
});
