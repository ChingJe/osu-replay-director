/**
 * Collects the commands of a group while a storyboard is read, keeping each property's list in the
 * order osu!lazer keeps it (osu!framework's `SortedList`: a binary search for the place, and an
 * insert before an equal element), then packs the lists for good.
 */

import { COMMAND_HEADER, PROPERTIES, PROPERTY_INDEX, PROPERTY_WIDTH } from './types.ts';
import type { CommandGroup, CommandList, LoopGroup, StoryProperty, TriggerGroup } from './types.ts';

/** What no command at all leaves as the earliest start and the latest end of a group. */
const NO_START = Number.MAX_VALUE;
const NO_END = -Number.MAX_VALUE;

class ListBuilder {
  readonly width: number;
  readonly stride: number;
  readonly data: number[] = [];

  constructor(width: number) {
    this.width = width;
    this.stride = COMMAND_HEADER + 2 * width;
  }

  get count(): number {
    return this.data.length / this.stride;
  }

  /** The framework's `CompareTo` of a command: its start time, then its end time. */
  private compare(index: number, start: number, end: number): number {
    const at = index * this.stride;
    const first = this.data[at]!;
    if (first !== start) return first < start ? -1 : 1;
    const last = this.data[at + 1]!;
    if (last !== end) return last < end ? -1 : 1;
    return 0;
  }

  /** Where `List.BinarySearch` puts a command: the index of an equal one, or where it would go. */
  private place(start: number, end: number): number {
    let low = 0;
    let high = this.count - 1;
    while (low <= high) {
      const middle = low + ((high - low) >> 1);
      const order = this.compare(middle, start, end);
      if (order === 0) return middle;
      if (order < 0) low = middle + 1;
      else high = middle - 1;
    }
    return low;
  }

  add(start: number, end: number, easing: number, from: readonly number[], to: readonly number[]) {
    const record = [start, end, easing, ...from, ...to];
    const count = this.count;
    // Commands mostly come in order: after the last one needs no search.
    if (count === 0 || this.compare(count - 1, start, end) < 0) {
      this.data.push(...record);
      return;
    }
    this.data.splice(this.place(start, end) * this.stride, 0, ...record);
  }

  pack(): CommandList {
    return { width: this.width, count: this.count, data: Float64Array.from(this.data) };
  }
}

/** The lists of one group being read. */
export class GroupBuilder {
  private readonly lists: (ListBuilder | null)[] = PROPERTIES.map(() => null);

  private readonly offset: number;

  /** `offset` is a loop's start, which moves the times of every command added (a looping command). */
  constructor(offset = 0) {
    this.offset = offset;
  }

  startTime = NO_START;
  endTime = NO_END;
  hasCommands = false;

  add(
    property: StoryProperty,
    easing: number,
    start: number,
    endAsRead: number,
    from: readonly number[],
    to: readonly number[],
  ): void {
    const offset = this.offset;
    const end = Math.max(endAsRead, start);
    const index = PROPERTY_INDEX[property];
    let list = this.lists[index];
    if (!list) {
      list = new ListBuilder(PROPERTY_WIDTH[index]!);
      this.lists[index] = list;
    }
    list.add(offset + start, offset + end, easing, from, to);
    this.hasCommands = true;
    if (offset + start < this.startTime) this.startTime = offset + start;
    if (offset + end > this.endTime) this.endTime = offset + end;
  }

  pack(): CommandGroup {
    return {
      lists: this.lists.map((list) => list?.pack() ?? null),
      startTime: this.startTime,
      endTime: this.endTime,
      hasCommands: this.hasCommands,
    };
  }

  packLoop(loopStart: number, totalIterations: number): LoopGroup {
    const group = this.pack();
    return { ...group, loopStart, totalIterations, duration: group.endTime - group.startTime };
  }

  packTrigger(
    triggerName: string,
    triggerStart: number,
    triggerEnd: number,
    groupNumber: number,
  ): TriggerGroup {
    return { ...this.pack(), triggerName, triggerStart, triggerEnd, groupNumber };
  }
}
