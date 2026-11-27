/**
 * The places of the items of a `repeat` that moves them (`key` and `move`), worked out from how
 * the list changed over the play (`ListHistory`) rather than kept from frame to frame: a seek, the
 * preview and an export all find an item where playing up to that time would have it.
 *
 * Each state of the list is put through the repeat's `each`, which gives the items it draws and
 * their places (0, 1, 2…). An item (by its `key`) that is in two neighbouring states at
 * different places glides from the old place to the new one, starting when the list changed and
 * lasting the move's duration in real time (so that many beatmap ms with a faster clock). An
 * item that changes place again while gliding goes on from where it is; one that was not drawn
 * before stands at its place at once; a key that comes twice in a state moves only for the first.
 */

import type { Easing } from './easing.ts';
import type { FrameScope } from './frame-scope.ts';
import type { ListHistory } from './play-data.ts';
import type { Evaluator } from './scope.ts';
import type { Item, Value } from './values.ts';

/** One glide of an item from place `from` to place `to`, started at `start` (beatmap ms). */
interface Slide {
  readonly start: number;
  readonly from: number;
  readonly to: number;
}

/** What a repeat needs to find the glides: its list, the item's key and how a glide goes. */
export interface MoveSpec {
  /** The list the repeat draws (its `each`). */
  readonly each: Evaluator;
  readonly key: Evaluator;
  /** Real ms and the easing, from parameters alone. */
  readonly duration: number;
  readonly easing: Easing;
  /** The list value whose history the repeat reads. */
  readonly list: string;
}

/** A key as the table holds it: text or a number. */
type Key = string | number;

function keyOf(value: Value): Key | null {
  return typeof value === 'string' || typeof value === 'number' ? value : null;
}

export class MoveTable {
  readonly #slides = new Map<Key, Slide[]>();
  /** A glide's length in beatmap ms. */
  readonly #length: number;
  readonly #easing: Easing;

  /**
   * Works out the glides of `spec` over `history`. `scope` is one to work in (made for this): its
   * parameters are the element's, and its values and item are set as each state needs. `rate` is
   * beatmap ms per real ms.
   */
  constructor(history: ListHistory, spec: MoveSpec, scope: FrameScope, rate: number) {
    this.#length = spec.duration * rate;
    this.#easing = spec.easing;
    // Each key drawn in the last state: its latest glide, whose `to` is its place.
    let last = new Map<Key, Slide>();
    history.states.forEach((state, at) => {
      const time = history.times[at]!;
      scope.values = new Map<string, Value>([[spec.list, state as Value]]);
      scope.beginFrame();
      const drawn = spec.each(scope);
      const items: readonly Item[] = Array.isArray(drawn) ? (drawn as readonly Item[]) : [];
      const next = new Map<Key, Slide>();
      items.forEach((entry, place) => {
        scope.item = entry;
        scope.index = place;
        scope.count = items.length;
        const key = keyOf(spec.key(scope));
        if (key === null || next.has(key)) return;
        const before = last.get(key);
        // New in the list: it stands at its place (the record says so, even when an old glide
        // of the key ended there).
        const slide: Slide =
          before === undefined
            ? { start: time, from: place, to: place }
            : before.to === place
              ? before
              : { start: time, from: this.#positionAt(before, time), to: place };
        next.set(key, slide);
        if (slide !== before)
          (this.#slides.get(key) ?? this.#slides.set(key, []).get(key)!).push(slide);
      });
      last = next;
    });
    scope.item = null;
  }

  #positionAt(slide: Slide, time: number): number {
    if (!(this.#length > 0)) return slide.to;
    const t = Math.min(1, Math.max(0, (time - slide.start) / this.#length));
    return slide.from + (slide.to - slide.from) * this.#easing(t);
  }

  /**
   * Where the item with `key` is at `time` when the list has it at place `place`: its place
   * itself, or between the old place and `place` while it glides there.
   */
  slotAt(key: Key, time: number, place: number): number {
    const list = this.#slides.get(key);
    if (list === undefined || !(this.#length > 0)) return place;
    let low = 0;
    let high = list.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (list[middle]!.start <= time) low = middle + 1;
      else high = middle;
    }
    if (low === 0) return place;
    const slide = list[low - 1]!;
    // A glide to another place than the one the frame has (the record and the frame can differ
    // by a moment) says nothing of this item.
    if (slide.to !== place || time - slide.start >= this.#length) return place;
    return this.#positionAt(slide, time);
  }
}

/** The key of the item in the scope (text or a number); null for none. */
export function itemKey(key: Evaluator, scope: Parameters<Evaluator>[0]): Key | null {
  return keyOf(key(scope));
}
