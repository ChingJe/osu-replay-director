import { describe, expect, it } from 'vitest';
import { TimelineDrag } from '../src/ui/timeline-drag.ts';

function setUp() {
  const calls: string[] = [];
  const drag = new TimelineDrag({
    scrubStart: () => void calls.push('start'),
    scrub: (time) => void calls.push(`scrub ${time}`),
    scrubEnd: () => void calls.push('end'),
    scrubTakeBack: () => void calls.push('take back'),
  });
  return { drag, calls };
}

describe('dragging the timeline', () => {
  it('moves the playback while the primary button is held, and ends on release', () => {
    const { drag, calls } = setUp();
    expect(drag.press(100)).toBe(true);
    drag.move(200, 1);
    drag.end();
    expect(calls).toEqual(['start', 'scrub 100', 'scrub 200', 'end']);
    expect(drag.active).toBe(false);
  });

  it('does not move without a drag', () => {
    const { drag, calls } = setUp();
    drag.move(200, 1);
    drag.end();
    expect(calls).toEqual([]);
  });

  it('ends instead of moving when the button is no longer held (a missed release)', () => {
    const { drag, calls } = setUp();
    drag.press(100);
    drag.move(200, 0);
    expect(calls).toEqual(['start', 'scrub 100', 'end']);
    expect(drag.active).toBe(false);
    // Further moves over the track do nothing.
    drag.move(300, 0);
    drag.move(400, 2);
    expect(calls).toEqual(['start', 'scrub 100', 'end']);
  });

  it('is taken back once, and moves nothing after that', () => {
    const { drag, calls } = setUp();
    drag.takeBack();
    drag.press(100);
    drag.takeBack();
    drag.move(200, 1);
    drag.end();
    drag.takeBack();
    expect(calls).toEqual(['start', 'scrub 100', 'take back']);
  });

  it('ignores a second press during a drag', () => {
    const { drag, calls } = setUp();
    drag.press(100);
    expect(drag.press(300)).toBe(false);
    expect(calls).toEqual(['start', 'scrub 100']);
  });
});
