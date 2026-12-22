import { describe, expect, it } from 'vitest';
import { insertionOrder } from '../src/storyboard/insertion-order.ts';
import { random } from '../../../test-support/random.ts';

/** `items` added one after the other as osu!framework's `SortedList.Add` does. */
function addedOneByOne(items: readonly number[]): number[] {
  const list: number[] = [];
  items.forEach((item, index) => {
    let low = 0;
    let high = list.length - 1;
    while (low <= high) {
      const middle = low + ((high - low) >> 1);
      const other = items[list[middle]!]!;
      if (other === item) {
        low = middle;
        break;
      }
      if (other < item) low = middle + 1;
      else high = middle - 1;
    }
    list.splice(low, 0, index);
  });
  return list;
}

const orderOf = (items: readonly number[]): number[] => [
  ...insertionOrder(items.length, (a, b) => items[a]! - items[b]!),
];

describe('insertionOrder', () => {
  it('puts each item before the equal one the search meets', () => {
    // 5a; 5b before it; 5c: the search over (b, a) meets b, the first of two
    expect(orderOf([5, 5, 5])).toEqual([2, 1, 0]);
    // 5d: the search over (c, b, a) meets b, the middle one, and goes before it
    expect(orderOf([5, 5, 5, 5])).toEqual([2, 3, 1, 0]);
  });

  it('is the order of adding one by one, for any mix of equal and different items', () => {
    const next = random(7);
    for (let round = 0; round < 2000; round++) {
      const kinds = 1 + Math.floor(next() * 12);
      const items = Array.from({ length: Math.floor(next() * 60) }, () =>
        Math.floor(next() * kinds),
      );
      expect(orderOf(items)).toEqual(addedOneByOne(items));
    }
  });
});
