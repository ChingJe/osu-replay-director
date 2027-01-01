import { sameData } from '@ord/core';
import type { OwnValues } from '@ord/core/edit';

const same = (a: OwnValues, b: OwnValues, equal: (a: unknown, b: unknown) => boolean): boolean =>
  equal(a.player, b.player) &&
  equal(a.secondPlayer, b.secondPlayer) &&
  equal(a.rows, b.rows) &&
  equal(a.topPlays, b.topPlays);

/**
 * The own values of the clip a part draws now. Clips of one look share a part, and their values
 * differ in the framing of their pictures (`lookKey` leaves it out): each draw gives its clip's.
 */
export class ShownValues {
  values: OwnValues;
  private taken: OwnValues;

  constructor(values: OwnValues) {
    this.values = values;
    this.taken = values;
  }

  /** Takes the values of the clip drawn next; whether they say something else than the last. */
  take(next: OwnValues | undefined): boolean {
    if (next === undefined || same(next, this.taken, Object.is)) return false;
    this.taken = next;
    if (same(next, this.values, sameData)) return false;
    this.values = next;
    return true;
  }
}
