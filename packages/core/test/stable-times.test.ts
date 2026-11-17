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

  describe('at large times, where single precision is coarser', () => {
    // Spacing of single-precision numbers: 0.03125 ms from 262 144, 0.0625
    // from 524 288, 0.125 from 1 048 576 and 0.25 from 2 097 152, so the
    // time that counts as a whole millisecond reaches further the later it is.
    it('keeps exact whole milliseconds one millisecond earlier', () => {
      expect(stableSliderTime(500000)).toBe(499999);
      expect(stableSliderTime(2100000)).toBe(2099999);
      expect(stableSliderTime(3600000)).toBe(3599999);
    });

    it('counts a time within rounding above a whole millisecond as that millisecond', () => {
      expect(stableSliderTime(500000.01)).toBe(499999);
      expect(stableSliderTime(2100000.1)).toBe(2099999);
      expect(stableSliderTime(3600000.1)).toBe(3599999);
    });

    it('moves on once a time is past the rounding', () => {
      expect(stableSliderTime(500000.02)).toBe(500000);
      expect(stableSliderTime(2100000.15)).toBe(2100000);
      expect(stableSliderTime(3600000.2)).toBe(3600000);
    });

    it('keeps a time clearly above a whole millisecond', () => {
      expect(stableSliderTime(500000.5)).toBe(500000);
      expect(stableSliderTime(2100000.5)).toBe(2100000);
      expect(stableSliderTime(3600000.5)).toBe(3600000);
    });

    it('puts a time just below a whole millisecond in the millisecond before it', () => {
      expect(stableSliderTime(499999.9)).toBe(499999);
      expect(stableSliderTime(2099999.9)).toBe(2099999);
      expect(stableSliderTime(3599999.9)).toBe(3599999);
    });
  });

  it('handles zero and negative times', () => {
    expect(stableSliderTime(0)).toBe(-1);
    expect(stableSliderTime(-0.5)).toBe(-1);
    expect(stableSliderTime(-5)).toBe(-6);
    expect(stableSliderTime(-1000.0000068)).toBe(-1001);
    expect(stableSliderTime(-1000.4)).toBe(-1001);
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

    it('does the same far into a long map (starting at 3 600 000)', () => {
      const slider = sliderOf(
        makeGame({ hitObjects: ['100,100,3600000,2,0,L|128:100,1,28.0000019073486'] }),
      );
      expect(stableSliderRules.endTime!(slider)).toBe(3600099);
    });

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

    it('times the repeat of a slider with two spans like its end', () => {
      const slider = sliderOf(
        makeGame({ hitObjects: ['100,100,1000,2,0,L|128:100,2,28.0000019073486'] }),
      );
      const timing = (kind: string) =>
        stableSliderRules.pointTiming(
          slider,
          slider.events.find((e) => e.kind === kind)!,
        ).time;
      // The repeat is due at 1100.0000068 and the end at 1200.0000136.
      expect(timing('repeat')).toBe(1099);
      expect(stableSliderRules.endTime!(slider)).toBe(1199);
      expect(timing('tail')).toBe(1163);
    });

    it('times the ticks of a long slider on the whole milliseconds before them', () => {
      // 280 px, two spans of 1000 ms, a tick every 500 ms: ticks at 1500
      // and 2500, the repeat at 2000, all whole milliseconds.
      const slider = sliderOf(makeGame({ hitObjects: ['100,100,1000,2,0,L|380:100,2,280'] }));
      const at = stableSliderRules.pointTiming;
      const times = slider.events.map((event) => [event.kind, at(slider, event).time]);
      expect(times).toEqual([
        ['head', 999],
        ['tick', 1499],
        ['repeat', 1999],
        ['tick', 2499],
        ['tail', 2963],
      ]);
    });

    it('times a tick that is not on a whole millisecond at its truncated time', () => {
      // 330 px in one span: ticks at 1500 and 2000, the end at 2178.57.
      const slider = sliderOf(makeGame({ hitObjects: ['100,100,1000,2,0,L|380:100,1,330'] }));
      const ticks = slider.events.filter((event) => event.kind === 'tick');
      expect(ticks.map((tick) => stableSliderRules.pointTiming(slider, tick).time)).toEqual([
        1499, 1999,
      ]);
      expect(stableSliderRules.endTime!(slider)).toBe(2178);
    });

    it('moves on for a length clearly past the whole millisecond', () => {
      // 28.3 px takes 101.07 ms: a different millisecond from the exact 28.28.
      expect(end('28.3')).toEqual({ end: 1101, tail: 1065 });
    });
  });
});
