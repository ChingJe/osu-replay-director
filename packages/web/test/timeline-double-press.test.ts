/** What a double press on the timeline is: two quick presses in one place; on a gap, both on it. */
import { describe, expect, it, vi } from 'vitest';
import { PointerRouter } from '../src/studio/timeline/routing.ts';
import type { RouterHost } from '../src/studio/timeline/routing.ts';

/** A press at (`x`, 10) at `time`, on a gap or on something else. */
function press(time: number, onGap: boolean, x = 100) {
  const gap = { dataset: { gap: 'main', gapStart: '0', gapEnd: '500' } };
  return {
    timeStamp: time,
    clientX: x,
    clientY: 10,
    target: { closest: (selector: string) => (onGap && selector === '[data-gap]' ? gap : null) },
  } as unknown as PointerEvent;
}

function router() {
  const select = vi.fn();
  const host = { state: { select }, focus: () => {} } as unknown as RouterHost;
  return { router: new PointerRouter(host), select };
}

describe('a double press on a gap', () => {
  it('selects the gap when both presses are on it', () => {
    const { router: r, select } = router();
    expect(r.doublePress(press(1000, true))).toBe(false);
    const second = press(1200, true);
    expect(r.doublePress(second)).toBe(true);
    expect(r.doublePressOnGap(second)).toBe(true);
    expect(select).toHaveBeenCalledWith({ gap: { track: 'main', start: 0, end: 500 } });
  });

  it('is not made by a press on a clip and a quick press on the gap it left', () => {
    const { router: r, select } = router();
    expect(r.doublePress(press(1000, false))).toBe(false);
    const second = press(1200, true);
    // Two quick presses in one place, but the first was not on the gap.
    expect(r.doublePress(second)).toBe(true);
    expect(r.doublePressOnGap(second)).toBe(false);
    expect(select).not.toHaveBeenCalled();
  });

  it('is not made by two presses too far apart in time or place, or by a third', () => {
    const { router: r } = router();
    r.doublePress(press(1000, true));
    expect(r.doublePress(press(1600, true))).toBe(false);
    expect(r.doublePress(press(1700, true, 140))).toBe(false);
    expect(r.doublePress(press(1800, true, 141))).toBe(true);
    // The third press starts a new pair.
    expect(r.doublePress(press(1900, true, 141))).toBe(false);
  });

  it('is not made by a quick press after the window was ended', () => {
    const { router: r } = router();
    r.doublePress(press(1000, true));
    r.endDoublePress();
    expect(r.doublePress(press(1100, true))).toBe(false);
    expect(r.doublePress(press(1200, true))).toBe(true);
  });
});
