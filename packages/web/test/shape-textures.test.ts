/**
 * The cache of the pictures of smooth shapes: a picture is made once for a key, kept while a view
 * shows it, and of the others the ones idle for a while go a few at a time, and the least recently
 * used go first when they are over the budget.
 */
import type { Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { planShape } from '../src/render/pack/shape-plan.ts';
import type { BoxShape, TexturePlan } from '../src/render/pack/shape-plan.ts';
import { IDLE_MS, MOST_PER_SWEEP, ShapeTextures } from '../src/render/pack/shape-textures.ts';

const RED = { kind: 'colour', r: 255, g: 0, b: 0, a: 1 } as const;

/** A plan of a box `width` wide and 10 high at density 1: `(width + 2) * 12 * 8` bytes. */
function plan(width: number): TexturePlan {
  const shape: BoxShape = {
    kind: 'box',
    width,
    height: 10,
    radius: [2, 2, 2, 2],
    fill: RED,
    stroke: null,
    shadow: null,
  };
  return planShape(shape, 1);
}

function cache(budget: number) {
  const made: string[] = [];
  const destroyed: string[] = [];
  const clock = { now: 0 };
  const textures = new ShapeTextures(
    () => budget,
    (wanted) => {
      made.push(wanted.key);
      return {
        label: wanted.key,
        destroy: () => destroyed.push(wanted.key),
      } as unknown as Texture;
    },
    () => clock.now,
  );
  return { textures, made, destroyed, clock };
}

const BYTES = (width: number): number => (width + 2) * 12 * 8;

describe('the pictures of smooth shapes', () => {
  it('makes one picture for a key, however many views show it', () => {
    const { textures, made } = cache(1e9);
    const first = textures.acquire(plan(20));
    expect(textures.acquire(plan(20))).toBe(first);
    expect(made).toHaveLength(1);
    expect(textures.count).toBe(1);
    expect(textures.bytes).toBe(BYTES(20));
  });

  it('counts the pictures it drew: one that went and is needed again is drawn again', () => {
    const { textures } = cache(1);
    textures.acquire(plan(20));
    textures.acquire(plan(20));
    expect(textures.made).toBe(1);
    textures.release(plan(20).key);
    textures.release(plan(20).key);
    // Over the budget with nobody showing it: gone, and drawn anew when asked for.
    textures.acquire(plan(20));
    expect(textures.made).toBe(2);
  });

  it('keeps a picture that nobody shows while it is within the budget, to be taken again', () => {
    const { textures, made, destroyed } = cache(1e9);
    const first = textures.acquire(plan(20));
    textures.release(plan(20).key);
    expect(destroyed).toEqual([]);
    expect(textures.acquire(plan(20))).toBe(first);
    expect(made).toHaveLength(1);
  });

  it('lets go of the least recently used pictures nobody shows when over the budget', () => {
    const { textures, destroyed } = cache(BYTES(21) + BYTES(22) + 10);
    const keys = [20, 21, 22].map((width) => plan(width).key);
    for (const width of [20, 21, 22]) {
      textures.acquire(plan(width));
      textures.release(plan(width).key);
    }
    // The first of the three is the oldest, and goes when the third is added.
    expect(destroyed).toEqual([keys[0]]);
    expect(textures.count).toBe(2);
    // Taking the second again makes it the most recent: of the two, the third goes first (and
    // the second too, for the room the fourth needs).
    textures.acquire(plan(21));
    textures.release(plan(21).key);
    textures.acquire(plan(23));
    textures.release(plan(23).key);
    expect(destroyed).toEqual([keys[0], keys[2], keys[1]]);
  });

  it('never lets go of a picture a view shows, whatever the budget', () => {
    const { textures, destroyed } = cache(1);
    textures.acquire(plan(20));
    textures.acquire(plan(30));
    expect(destroyed).toEqual([]);
    expect(textures.count).toBe(2);
    // When a view lets go of it, it goes at once: nothing is left to be kept.
    textures.release(plan(20).key);
    expect(destroyed).toEqual([plan(20).key]);
    textures.release(plan(30).key);
    expect(textures.bytes).toBe(0);
  });

  it('holds a picture for as many views as asked for it', () => {
    const { textures, destroyed } = cache(1);
    textures.acquire(plan(20));
    textures.acquire(plan(20));
    textures.release(plan(20).key);
    expect(destroyed).toEqual([]);
    textures.release(plan(20).key);
    expect(destroyed).toEqual([plan(20).key]);
    // A picture released twice, or one that was never made, changes nothing.
    textures.release(plan(20).key);
    textures.release('nothing');
    expect(textures.count).toBe(0);
  });

  it('goes down to a lower budget at the next trim', () => {
    let budget = 1e9;
    const destroyed: string[] = [];
    const textures = new ShapeTextures(
      () => budget,
      (wanted) => ({ destroy: () => destroyed.push(wanted.key) }) as unknown as Texture,
    );
    for (const width of [20, 21, 22]) {
      textures.acquire(plan(width));
      textures.release(plan(width).key);
    }
    expect(destroyed).toEqual([]);
    budget = BYTES(22);
    textures.trim();
    expect(textures.count).toBe(1);
    expect(textures.bytes).toBeLessThanOrEqual(budget);
  });

  it('lets go of every picture nobody shows when cleared', () => {
    const { textures, destroyed } = cache(1e9);
    textures.acquire(plan(20));
    textures.acquire(plan(21));
    textures.release(plan(21).key);
    textures.clear();
    expect(destroyed).toEqual([plan(21).key]);
    expect(textures.count).toBe(1);
  });

  describe('letting go of what nobody shows for a while', () => {
    const FRAME = 20;

    it('keeps an idle picture until it was not shown for the idle time, then lets it go', () => {
      const { textures, destroyed, clock } = cache(1e9);
      textures.acquire(plan(20));
      textures.release(plan(20).key);
      clock.now = IDLE_MS - 1;
      textures.acquire(plan(30));
      expect(destroyed).toEqual([]);
      clock.now = IDLE_MS + FRAME;
      textures.acquire(plan(30));
      expect(destroyed).toEqual([plan(20).key]);
      expect(textures.count).toBe(1);
      expect(textures.bytes).toBe(BYTES(30));
    });

    it('never lets go of a picture a view shows, however long it has been shown', () => {
      const { textures, destroyed, clock } = cache(1e9);
      textures.acquire(plan(20));
      textures.acquire(plan(30));
      clock.now = IDLE_MS * 10;
      textures.acquire(plan(30));
      textures.release(plan(30).key);
      expect(destroyed).toEqual([]);
      expect(textures.count).toBe(2);
    });

    it('counts the time from when the last view let go, and a picture used again is not drawn again', () => {
      const { textures, made, destroyed, clock } = cache(1e9);
      const first = textures.acquire(plan(20));
      textures.release(plan(20).key);
      clock.now = IDLE_MS - FRAME;
      expect(textures.acquire(plan(20))).toBe(first);
      textures.release(plan(20).key);
      // The first release is older than the idle time by now, the second is not.
      clock.now = IDLE_MS + FRAME;
      textures.acquire(plan(30));
      expect(destroyed).toEqual([]);
      expect(made).toEqual([plan(20).key, plan(30).key]);
      clock.now = 2 * IDLE_MS - FRAME;
      textures.acquire(plan(30));
      expect(destroyed).toEqual([plan(20).key]);
    });

    it('lets go of at most a few pictures in a call, and of one call in a frame', () => {
      const { textures, destroyed, clock } = cache(1e9);
      const count = MOST_PER_SWEEP * 3;
      for (let width = 10; width < 10 + count; width++) {
        textures.acquire(plan(width));
        textures.release(plan(width).key);
      }
      clock.now = IDLE_MS + 1000;
      textures.acquire(plan(500));
      expect(destroyed).toHaveLength(MOST_PER_SWEEP);
      // The next call in the same frame does nothing; the one a frame later lets go of more.
      textures.acquire(plan(500));
      expect(destroyed).toHaveLength(MOST_PER_SWEEP);
      clock.now += FRAME;
      textures.acquire(plan(500));
      expect(destroyed).toHaveLength(MOST_PER_SWEEP * 2);
      // The oldest go first.
      expect(destroyed.slice(0, 3)).toEqual([10, 11, 12].map((width) => plan(width).key));
    });

    it('spreads a thousand idle pictures over many frames', () => {
      const { textures, destroyed, clock } = cache(1e9);
      for (let width = 10; width < 1010; width++) {
        textures.acquire(plan(width));
        textures.release(plan(width).key);
      }
      const alone = cache(1e9).textures;
      alone.acquire(plan(1500));
      textures.acquire(plan(1500));
      clock.now = IDLE_MS + 1000;
      let worst = 0;
      let frames = 0;
      while (textures.count > 1) {
        const before = destroyed.length;
        textures.acquire(plan(1500));
        worst = Math.max(worst, destroyed.length - before);
        clock.now += FRAME;
        frames++;
        expect(frames).toBeLessThan(1000);
      }
      expect(worst).toBe(MOST_PER_SWEEP);
      expect(frames).toBeGreaterThanOrEqual(1000 / MOST_PER_SWEEP);
      expect(destroyed).toHaveLength(1000);
      expect(textures.bytes).toBe(alone.bytes);
    });

    it('does not look for idle pictures when there are none', () => {
      const { textures, destroyed, clock } = cache(1e9);
      textures.acquire(plan(20));
      clock.now = IDLE_MS * 5;
      textures.acquire(plan(20));
      expect(destroyed).toEqual([]);
    });
  });
});
