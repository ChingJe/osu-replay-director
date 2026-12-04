/** The bars a collapsed group row draws for its member tracks. */
import { describe, expect, it } from 'vitest';
import { summaryBars } from '../src/studio/timeline/group-summary.ts';
import type { SummaryMember } from '../src/studio/timeline/group-summary.ts';

/** 0.1 px per ms, from a frame that starts at 100 px. */
const x = (ms: number): number => 50 + ms / 10;

function member(spans: [number, number][], kind = 'game', off = false): SummaryMember {
  return { off, clips: spans.map(([start, end]) => ({ kind, start, end, disabled: false })) };
}

describe('summaryBars', () => {
  it('gives each member a band of its own, in the tracks order', () => {
    const bars = summaryBars([member([[500, 1000]], 'bg'), member([[500, 2000]], 'scene')], x, 100);
    expect(bars).toEqual([
      { kind: 'bg', left: 0, width: 50, top: 0, height: 50, faded: false },
      { kind: 'scene', left: 0, width: 150, top: 50, height: 50, faded: false },
    ]);
  });

  it('keeps an empty member as a blank band, so the others stay in place', () => {
    const bars = summaryBars([member([]), member([[500, 600]]), member([[700, 800]])], x, 100);
    expect(bars.map((bar) => [bar.top, bar.height])).toEqual([
      [100 / 3, 100 / 3],
      [200 / 3, 100 / 3],
    ]);
  });

  it('draws every clip of a member at its own time', () => {
    const bars = summaryBars(
      [
        member([
          [500, 600],
          [1500, 1800],
        ]),
      ],
      x,
      100,
    );
    expect(bars.map((bar) => [bar.left, bar.width, bar.top, bar.height])).toEqual([
      [0, 10, 0, 100],
      [100, 30, 0, 100],
    ]);
  });

  it('fades the bars of a hidden or muted member and of a disabled clip', () => {
    const disabled: SummaryMember = {
      off: false,
      clips: [
        { kind: 'game', start: 500, end: 600, disabled: true },
        { kind: 'game', start: 700, end: 800, disabled: false },
      ],
    };
    const bars = summaryBars([member([[500, 600]], 'game', true), disabled], x, 100);
    expect(bars.map((bar) => bar.faded)).toEqual([true, true, false]);
  });

  it('keeps a very short clip one pixel wide', () => {
    expect(summaryBars([member([[500, 502]])], x, 100)[0]?.width).toBe(1);
  });

  it('draws nothing for a group without members', () => {
    expect(summaryBars([], x, 0)).toEqual([]);
  });

  it('shares the height evenly among many members (a compact row)', () => {
    const members = Array.from({ length: 7 }, () => member([[0, 100]]));
    const bars = summaryBars(members, x, 50);
    expect(bars).toHaveLength(7);
    expect(bars.at(-1)?.top).toBeCloseTo((6 / 7) * 100);
    expect(bars.every((bar) => Math.abs(bar.height - 100 / 7) < 1e-9)).toBe(true);
  });
});
