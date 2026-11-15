import { describe, expect, it } from 'vitest';
import { chooseHit, grabbedHit } from '../src/studio/monitor/monitor-pick.ts';
import type { LastPick, PickTarget } from '../src/studio/monitor/monitor-pick.ts';

/** Three clips under the pointer, front to back: only their ids matter to the choice. */
const HITS = ['front', 'middle', 'back'].map((clipId) => ({ clipId }) as PickTarget);
const PLAIN = { x: 100, y: 100, alt: false, ctrl: false };

describe('the layer a press grabs', () => {
  it('is the front-most one, whatever is selected', () => {
    expect(grabbedHit(HITS, PLAIN, [], null)).toBe(0);
    // A clip behind the others, selected: it does not take the presses meant for those above it.
    expect(grabbedHit(HITS, PLAIN, ['back'], null)).toBe(0);
    expect(grabbedHit(HITS, PLAIN, ['middle'], null)).toBe(0);
    expect(grabbedHit([], PLAIN, ['back'], null)).toBe(-1);
  });

  it('is the one beneath the selected clip with Alt held', () => {
    expect(grabbedHit(HITS, { ...PLAIN, alt: true }, ['front'], null)).toBe(1);
    expect(grabbedHit(HITS, { ...PLAIN, alt: true }, ['back'], null)).toBe(0);
  });

  it('is the clip the last click picked on the same spot, so that it can be dragged', () => {
    const last: LastPick = { x: 100, y: 100, ids: ['front', 'middle', 'back'], index: 1 };
    // A second click there would go a layer deeper, but a press grabs the clip already picked.
    expect(chooseHit(HITS, PLAIN, ['middle'], last)).toBe(2);
    expect(grabbedHit(HITS, PLAIN, ['middle'], last)).toBe(1);
    // Anywhere else it is the front-most again.
    expect(grabbedHit(HITS, { ...PLAIN, x: 150 }, ['middle'], last)).toBe(0);
  });

  it('is the front-most where the cycle of clicks wraps, and so is the click', () => {
    const last: LastPick = { x: 100, y: 100, ids: ['front', 'middle', 'back'], index: 2 };
    expect(chooseHit(HITS, PLAIN, ['back'], last)).toBe(0);
    expect(grabbedHit(HITS, PLAIN, ['back'], last)).toBe(0);
  });
});
