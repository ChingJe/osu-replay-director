import { describe, expect, it } from 'vitest';
import { DrawerSet } from '../src/render/drawer-set.ts';
import type { Drawer } from '../src/render/drawer-set.ts';

/** A renderer that throws when it is reset after it was destroyed, as one with its objects gone does. */
class FakeRenderer implements Drawer {
  isDestroyed = false;
  resets = 0;
  reset(): void {
    if (this.isDestroyed) throw new Error('reset after destroy');
    this.resets++;
  }
}

describe('the renderers of other skins a renderer draws through', () => {
  it('resets each of them once', () => {
    const set = new DrawerSet<FakeRenderer>();
    const [a, b] = [new FakeRenderer(), new FakeRenderer()];
    set.add(a);
    set.add(b);
    set.add(a);
    set.resetAll();
    expect([a.resets, b.resets, set.size]).toEqual([1, 1, 2]);
  });

  it('lets go of the ones their owner destroyed, past the limit of skins, and resets the rest', () => {
    const set = new DrawerSet<FakeRenderer>();
    // Skins come and go: each is drawn through, then replaced by another (the limit is four).
    const drawn: FakeRenderer[] = [];
    for (let skin = 0; skin < 6; skin++) {
      if (drawn.length === 3) drawn.shift()!.isDestroyed = true;
      const renderer = new FakeRenderer();
      drawn.push(renderer);
      set.add(renderer);
    }
    expect(() => set.resetAll()).not.toThrow();
    expect(set.size).toBe(3);
    for (const renderer of drawn) expect(renderer.resets).toBe(1);
    // A renderer destroyed after the reset is gone from the next one.
    drawn[0]!.isDestroyed = true;
    expect(() => set.resetAll()).not.toThrow();
    expect(set.size).toBe(2);
  });
});
