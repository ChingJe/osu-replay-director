/** Where the lanes scroll to keep what was in view in view when the time line is laid out again. */
import { describe, expect, it } from 'vitest';
import { AXIS_PAD } from '../src/studio/timeline/axis.ts';
import { scrollToKeep } from '../src/studio/timeline/timeline-view.ts';
import { HEAD_W } from '../src/studio/timeline/view.ts';

const WIDTH = 1000;

describe('scrollToKeep', () => {
  it('leaves the scroll when the thing is in view', () => {
    // 10 s at 0.1 px/ms is 1000 px from the start of the lanes.
    const x = HEAD_W + AXIS_PAD + 1000;
    expect(scrollToKeep(10_000, 0.1, { scrollLeft: x - HEAD_W - 100, width: WIDTH })).toBeNull();
  });

  it('centres it in the lanes when it is out of view', () => {
    const left = scrollToKeep(10_000, 0.1, { scrollLeft: 0, width: WIDTH });
    const x = HEAD_W + AXIS_PAD + 1000;
    expect(left).toBe(Math.round(x - HEAD_W - (WIDTH - HEAD_W) / 2));
  });

  it('never scrolls to before the start', () => {
    expect(scrollToKeep(0, 0.1, { scrollLeft: 500, width: WIDTH })).toBe(0);
  });
});
