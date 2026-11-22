/**
 * What `StillPack` keeps its pictures by, and how many it keeps. (That the same request draws
 * the same pixels twice is checked on a real renderer: `scene-packs.e2e.ts`.)
 */
import { describe, expect, it } from 'vitest';
import { StillCache, stillKey } from '../src/render/pack/still-cache.ts';

describe('StillCache', () => {
  it('keeps what it is given and lets go of the least recently used beyond its limit', () => {
    const released: string[] = [];
    const cache = new StillCache<string>(3, (value) => released.push(value));
    for (const key of ['a', 'b', 'c']) cache.set(key, key.toUpperCase());
    expect(cache.size).toBe(3);
    // Reading `a` makes `b` the oldest.
    expect(cache.get('a')).toBe('A');
    cache.set('d', 'D');
    expect(released).toEqual(['B']);
    expect(cache.get('b')).toBeUndefined();
    expect([cache.get('a'), cache.get('c'), cache.get('d')]).toEqual(['A', 'C', 'D']);
    expect(cache.size).toBe(3);
  });

  it('lets go of a value that another takes the place of, and of everything when cleared', () => {
    const released: string[] = [];
    const cache = new StillCache<string>(5, (value) => released.push(value));
    cache.set('a', '1');
    cache.set('a', '1');
    expect(released).toEqual([]);
    cache.set('a', '2');
    expect(released).toEqual(['1']);
    cache.set('b', '3');
    cache.clear();
    expect(released).toEqual(['1', '2', '3']);
    expect(cache.size).toBe(0);
  });

  it('lets go of the least recently used beyond its bytes, but keeps the newest whatever its size', () => {
    const released: string[] = [];
    const cache = new StillCache<number>(10, (_value) => released.push(String(_value)), {
      bytes: () => 100,
      weigh: (value) => value,
    });
    cache.set('a', 40);
    cache.set('b', 40);
    expect(released).toEqual([]);
    cache.set('c', 40);
    expect(released).toEqual(['40']);
    expect(cache.size).toBe(2);
    // A value over the budget alone stays (it is what was just asked for); the rest goes.
    cache.set('d', 500);
    expect(cache.size).toBe(1);
    expect(cache.get('d')).toBe(500);
    // Replacing a value takes its old bytes off.
    cache.set('d', 30);
    cache.set('e', 60);
    expect(cache.size).toBe(2);
    cache.clear();
    cache.set('f', 100);
    cache.set('g', 100);
    expect(cache.size).toBe(1);
  });

  it('lets go at once when the byte budget is lowered, and follows it live', () => {
    const released: number[] = [];
    let budget = 100;
    const cache = new StillCache<number>(10, (value) => released.push(value), {
      bytes: () => budget,
      weigh: (value) => value,
    });
    cache.set('a', 40);
    cache.set('b', 40);
    expect(released).toEqual([]);
    budget = 50;
    cache.trim();
    expect(released).toEqual([40]);
    expect(cache.get('b')).toBe(40);
    budget = 200;
    cache.set('c', 100);
    expect(released).toEqual([40]);
  });

  it('never keeps more than 64 pictures of a long run of requests', () => {
    const cache = new StillCache<number>(64, () => {});
    for (let i = 0; i < 1000; i++) {
      cache.set(`k${i}`, i);
      expect(cache.size).toBeLessThanOrEqual(64);
    }
    expect(cache.get('k999')).toBe(999);
    expect(cache.get('k935')).toBeUndefined();
    expect(cache.get('k936')).toBe(936);
  });
});

describe('stillKey', () => {
  it('is the same for the same values built in another order, and differs when anything differs', () => {
    const base = { pack: 'p', options: { a: 1, b: 'x' }, size: { width: 320, height: 180 } };
    const same = { size: { height: 180, width: 320 }, options: { b: 'x', a: 1 }, pack: 'p' };
    expect(stillKey(same)).toBe(stillKey(base));
    for (const changed of [
      { ...base, pack: 'q' },
      { ...base, options: { a: 2, b: 'x' } },
      { ...base, size: { width: 321, height: 180 } },
      { ...base, options: { a: 1, b: 'x', c: true } },
    ]) {
      expect(stillKey(changed)).not.toBe(stillKey(base));
    }
  });

  it('keeps the order of a list: it is another picture', () => {
    expect(stillKey({ modes: ['a', 'b'] })).not.toBe(stillKey({ modes: ['b', 'a'] }));
  });
});
