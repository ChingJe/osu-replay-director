/**
 * Collects the commands of a group while a storyboard is read, keeping each property's list in the
 * order osu!lazer keeps it (see `insertion-order.ts`), then packs the lists for good.
 */

import { insertionOrder } from './insertion-order.ts';
import { COMMAND_HEADER, PROPERTIES, PROPERTY_INDEX, PROPERTY_WIDTH } from './types.ts';
import type { CommandGroup, CommandList, LoopGroup, StoryProperty, TriggerGroup } from './types.ts';

/** What no command at all leaves as the earliest start and the latest end of a group. */
const NO_START = Number.MAX_VALUE;
const NO_END = -Number.MAX_VALUE;

const BYTES = Float64Array.BYTES_PER_ELEMENT;

/**
 * Where the packed lists of one storyboard keep their numbers: views into one array, as tens of
 * thousands of small typed arrays with a buffer each cost more to make and to collect than the
 * numbers in them. The lists are packed once every one of them is complete, so the array is made
 * exactly as long as all of them together.
 */
export class ListStore {
  private readonly numbers: Float64Array;
  private used = 0;

  /** `total` is how many numbers all the lists to be packed hold together. */
  constructor(total: number) {
    this.numbers = new Float64Array(total);
  }

  /** A packed copy of `values`. */
  copy(values: readonly number[]): Float64Array {
    const start = this.used;
    const length = values.length;
    if (start + length > this.numbers.length) {
      throw new RangeError('more numbers than the store holds');
    }
    const view = new Float64Array(this.numbers.buffer, start * BYTES, length);
    this.used = start + length;
    view.set(values);
    return view;
  }
}

/**
 * How many numbers the lists of the groups that share it hold together, counted as commands are
 * added, so that a {@link ListStore} can be made exactly as long when they are packed.
 */
export class NumberTally {
  total = 0;
}

class ListBuilder {
  readonly width: number;
  readonly stride: number;
  /** The commands packed as in {@link CommandList}, in the order they were added in. */
  private readonly data: number[] = [];
  /** Whether each command goes after the one added before it. */
  private inOrder = true;
  count = 0;

  constructor(width: number) {
    this.width = width;
    this.stride = COMMAND_HEADER + 2 * width;
  }

  /** The framework's `CompareTo` of two commands: by their start times, then their end times. */
  private readonly compare = (a: number, b: number): number => {
    const { data, stride } = this;
    return data[a * stride]! - data[b * stride]! || data[a * stride + 1]! - data[b * stride + 1]!;
  };

  /** Adds a command whose start values and then end values are the first numbers of `values`. */
  add(start: number, end: number, easing: number, values: ArrayLike<number>): void {
    const { data, count } = this;
    data.push(start, end, easing);
    for (let i = 0; i < this.stride - COMMAND_HEADER; i++) data.push(values[i]!);
    this.count = count + 1;
    if (count > 0 && this.compare(count - 1, count) >= 0) this.inOrder = false;
  }

  pack(store: ListStore): CommandList {
    const { width, count, data } = this;
    return { width, count, data: store.copy(this.inOrder ? data : this.ordered()) };
  }

  private ordered(): number[] {
    const { data, stride } = this;
    const ordered: number[] = [];
    for (const command of insertionOrder(this.count, this.compare)) {
      for (let i = command * stride; i < (command + 1) * stride; i++) ordered.push(data[i]!);
    }
    return ordered;
  }
}

/** The lists of one group being read. */
export class GroupBuilder {
  private readonly lists: (ListBuilder | null)[] = PROPERTIES.map(() => null);

  private readonly tally: NumberTally;
  private readonly offset: number;

  /**
   * `tally` counts the numbers of every command added; `offset` is a loop's start, which moves the
   * times of every command added (a looping command).
   */
  constructor(tally: NumberTally, offset = 0) {
    this.tally = tally;
    this.offset = offset;
  }

  startTime = NO_START;
  endTime = NO_END;
  hasCommands = false;

  /**
   * Adds a command of `property`; `values` holds its start value and then its end value (one, two
   * or three numbers each, as wide as the property).
   */
  add(
    property: StoryProperty,
    easing: number,
    start: number,
    endAsRead: number,
    values: ArrayLike<number>,
  ): void {
    const offset = this.offset;
    const end = Math.max(endAsRead, start);
    const index = PROPERTY_INDEX[property];
    let list = this.lists[index];
    if (!list) {
      list = new ListBuilder(PROPERTY_WIDTH[index]!);
      this.lists[index] = list;
    }
    list.add(offset + start, offset + end, easing, values);
    this.tally.total += list.stride;
    this.hasCommands = true;
    if (offset + start < this.startTime) this.startTime = offset + start;
    if (offset + end > this.endTime) this.endTime = offset + end;
  }

  pack(store: ListStore): CommandGroup {
    return {
      lists: this.packLists(store),
      startTime: this.startTime,
      endTime: this.endTime,
      hasCommands: this.hasCommands,
    };
  }

  packLoop(store: ListStore, loopStart: number, totalIterations: number): LoopGroup {
    return {
      lists: this.packLists(store),
      startTime: this.startTime,
      endTime: this.endTime,
      hasCommands: this.hasCommands,
      loopStart,
      totalIterations,
      duration: this.endTime - this.startTime,
    };
  }

  packTrigger(
    store: ListStore,
    triggerName: string,
    triggerStart: number,
    triggerEnd: number,
    groupNumber: number,
  ): TriggerGroup {
    return {
      lists: this.packLists(store),
      startTime: this.startTime,
      endTime: this.endTime,
      hasCommands: this.hasCommands,
      triggerName,
      triggerStart,
      triggerEnd,
      groupNumber,
    };
  }

  private packLists(store: ListStore): (CommandList | null)[] {
    const lists: (CommandList | null)[] = [];
    for (const list of this.lists) lists.push(list === null ? null : list.pack(store));
    return lists;
  }
}
