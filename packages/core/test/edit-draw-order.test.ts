import { describe, expect, it } from 'vitest';
import { drawOrder } from '../src/edit/draw-order.ts';
import { timeline, videoGroup, videoTrack } from './edit-fixtures.ts';

describe('drawOrder', () => {
  const tracks = (
    priorities: (number | null)[],
    groupOf: (i: number) => string | null = () => null,
  ) => priorities.map((priority, i) => videoTrack(`t${i}`, [], { priority, group: groupOf(i) }));

  it('is the position when no priority is set', () => {
    expect(drawOrder(timeline({ video: tracks([null, null, null, null]) }))).toEqual([0, 1, 2, 3]);
  });

  it('puts a positive priority in front of every track without one, a negative one behind', () => {
    expect(drawOrder(timeline({ video: tracks([5, null, null, null]) }))).toEqual([1, 2, 3, 0]);
    expect(drawOrder(timeline({ video: tracks([null, null, null, -5]) }))).toEqual([3, 0, 1, 2]);
    expect(drawOrder(timeline({ video: tracks([2, -1, 7, -3]) }))).toEqual([3, 1, 0, 2]);
  });

  it('orders equal priorities by position', () => {
    expect(drawOrder(timeline({ video: tracks([2, null, 2, null]) }))).toEqual([1, 3, 0, 2]);
  });

  it('does not depend on the groups: a folder draws its tracks as they are', () => {
    const value = timeline({
      video: tracks([null, 3, null, null, -2], (i) => (i < 2 ? 'g' : i < 4 ? 'h' : null)),
      groups: [videoGroup('g'), videoGroup('h')],
    });
    const once = drawOrder(value);
    expect(once).toEqual([4, 0, 2, 3, 1]);
    expect(drawOrder({ ...value, groups: [] })).toEqual(once);
  });
});
