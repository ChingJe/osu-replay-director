/** Counts by place, in sums over ranges of a power of two (a Fenwick tree). */
class Counts {
  private readonly sums: Int32Array;
  private readonly top: number;

  constructor(length: number) {
    this.sums = new Int32Array(length + 1);
    this.top = 1 << (31 - Math.clz32(length));
  }

  add(place: number, by: number): void {
    for (let i = place + 1; i < this.sums.length; i += i & -i) this.sums[i]! += by;
  }

  /** The counts of the places before `place` together. */
  before(place: number): number {
    let sum = 0;
    for (let i = place; i > 0; i -= i & -i) sum += this.sums[i]!;
    return sum;
  }

  /** The place of the one that `count` others are before. */
  placeOf(count: number): number {
    let at = 0;
    let left = count;
    for (let step = this.top; step > 0; step >>= 1) {
      const next = at + step;
      if (next < this.sums.length && this.sums[next]! <= left) {
        at = next;
        left -= this.sums[next]!;
      }
    }
    return at;
  }
}

/**
 * The order `count` items end up in when they are added to a list one after the other as
 * osu!framework's `SortedList` adds them (MIT license; see THIRD_PARTY_NOTICES.md): at the place
 * .NET's `List.BinarySearch` gives, which among equal items is the first one it meets.
 */
export function insertionOrder(
  count: number,
  compare: (a: number, b: number) => number,
): Int32Array {
  const sorted = Int32Array.from({ length: count }, (_, i) => i).sort(compare);
  const rank = new Int32Array(count);
  let ranks = 0;
  for (let i = 1; i < count; i++) {
    if (compare(sorted[i - 1]!, sorted[i]!) !== 0) ranks++;
    rank[sorted[i]!] = ranks;
  }

  // The search looks at places only: which are of smaller items and which of equal ones is known
  // from their counts.
  const places = new Int32Array(count);
  const added = new Counts(ranks + 1);
  const equal = new Int32Array(ranks + 1);
  for (let item = 0; item < count; item++) {
    const own = rank[item]!;
    const from = added.before(own);
    const to = from + equal[own]!;
    let low = 0;
    let high = item - 1;
    while (low <= high) {
      const middle = low + ((high - low) >> 1);
      if (middle < from) low = middle + 1;
      else if (middle >= to) high = middle - 1;
      else {
        low = middle;
        break;
      }
    }
    places[item] = low;
    added.add(own, 1);
    equal[own]!++;
  }

  // Backwards, each item has the place it was given among those the later ones left free.
  const order = new Int32Array(count);
  const free = new Counts(count);
  for (let place = 0; place < count; place++) free.add(place, 1);
  for (let item = count - 1; item >= 0; item--) {
    const place = free.placeOf(places[item]!);
    order[place] = item;
    free.add(place, -1);
  }
  return order;
}
