/**
 * The value of one property of a storyboard object at a time, found from the time alone: the
 * command that started last at or before the time decides (a later command of the same property
 * takes over from one still running), a loop counts as its passes laid one after the other, and
 * before the first command starts the property has the start value of the first command.
 *
 * This is what osu!lazer's transforms (osu!framework, MIT license; see THIRD_PARTY_NOTICES.md)
 * end up with for a storyboard played forward, without the replay of the frames before: the
 * commands are applied in the order of their start times, each one removes the commands of the
 * same property still running, and a command is a jump to its start value followed by a move to
 * its end value over its duration. The interpolation follows `Interpolation.ValueAt` of the
 * framework, with the 32-bit floats it uses.
 *
 * The commands of a trigger group (`fires.ts`) join them when the group fires: a command is
 * added at the firing's time plus its own times, and the framework removes from a property every
 * command that starts later than the one it adds (`TargetGroupingTransformTracker.AddTransform`),
 * so a firing ends the object's own commands that start after it and the passes of a loop that
 * were still to come. `propertyValueFired` reads the property with that done.
 */

import { applyEasing } from './easing.ts';
import { COMMAND_HEADER, PROPERTIES, PROPERTY_WIDTH } from './types.ts';
import type { CommandList, StoryboardObject } from './types.ts';
import type { ObjectFires, PropertyFires } from './fire-types.ts';

const f32 = Math.fround;

/** The command picked: where it is in its list's data, and how far a loop has moved it. */
interface Pick {
  data: Float64Array;
  at: number;
  width: number;
  /** The time added to the command's start and end (passes of a loop done before). */
  shift: number;
  start: number;
  /** The start of the command in the first pass of its group (before `shift`). */
  first: number;
  /**
   * The command is one a firing removed before it started: only its start value, which the object
   * was given when it was made, is left of it.
   */
  initialOnly: boolean;
}

const picked: Pick = {
  data: new Float64Array(0),
  at: 0,
  width: 1,
  shift: 0,
  start: 0,
  first: 0,
  initialOnly: false,
};

/** The index of the last command of `list` that starts at or before `limit`, or -1. */
function lastStartedBy(list: CommandList, limit: number): number {
  const stride = COMMAND_HEADER + 2 * list.width;
  let low = 0;
  let high = list.count;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (list.data[middle * stride]! <= limit) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/** What firings of trigger groups took from the commands the object has itself. */
interface Limits {
  /** The commands of the object itself that start after this are gone. */
  readonly cut: number;
  /** How many firings of the property are done. */
  readonly epoch: number;
  /** The loops' kills of the property, one per loop of the object. */
  readonly kills: PropertyFires['kills'];
}

/**
 * Finds the command that decides property `index` of `object` at `time` into `picked`: false when
 * it has no command at all. When none has started yet, `picked` is the one that starts first (the
 * caller sees its start is after `time`). `limits` are what firings of trigger groups removed.
 */
function pick(object: StoryboardObject, index: number, time: number, limits?: Limits): boolean {
  const width = PROPERTY_WIDTH[index]!;
  const stride = COMMAND_HEADER + 2 * width;
  picked.width = width;
  picked.initialOnly = false;
  let found = false;

  // The groups are taken in the order osu!lazer applies their commands in, and a command that
  // starts together with the best so far replaces it: the later one wins.
  const take = (list: CommandList, at: number, shift: number): void => {
    const first = list.data[at * stride]!;
    const start = first + shift;
    if (found && start < picked.start) return;
    // Starting together, the command osu!lazer loads later wins: the one whose first pass starts
    // later, then a loop over a plain command, then a later loop over an earlier one (the groups
    // come in that order, so an equal first pass goes to the later group).
    if (found && start === picked.start && first < picked.first) return;
    picked.first = first;
    picked.data = list.data;
    picked.at = at * stride;
    picked.shift = shift;
    picked.start = start;
    found = true;
  };

  const own = object.main.lists[index];
  if (own) {
    const at = lastStartedBy(own, limits === undefined ? time : Math.min(time, limits.cut));
    if (at >= 0) take(own, at, 0);
  }
  // Loops: the command that started last wins, and every pass of a loop plays as it is written.
  // osu!lazer keeps what an earlier command of the same property left running in a way that
  // depends on the frame rate the storyboard is played at, and freezes loops their authors clearly
  // meant to repeat (a switch as long as its loop is lost after the first pass). A picture that
  // depends on the frame rate cannot be the same in a preview and an export, so it is not copied.
  for (let loopIndex = 0; loopIndex < object.loops.length; loopIndex++) {
    const loop = object.loops[loopIndex]!;
    const list = loop.lists[index];
    if (!list) continue;
    const kills = limits?.kills[loopIndex] ?? null;
    if (kills !== null && limits !== undefined) {
      // Some command's passes were ended by a firing: each command's last pass that was not
      // ended is its own, and the latest of those that started decides. Starting together, a
      // later pass was added later, then a later command.
      const total = loop.duration > 0 ? loop.totalIterations : 1;
      let best = -1;
      let bestStart = 0;
      let bestPass = 0;
      for (let i = 0; i < list.count; i++) {
        const first = list.data[i * stride]!;
        let pass = 0;
        if (loop.duration > 0) pass = Math.floor((time - first) / loop.duration);
        pass = Math.min(Math.max(pass, 0), total - 1);
        if (kills.epoch[i]! <= limits.epoch) pass = Math.min(pass, kills.pass[i]! - 1);
        if (pass < 0) continue;
        const start = first + pass * loop.duration;
        if (start > time) continue;
        if (best < 0 || start > bestStart || (start === bestStart && pass >= bestPass)) {
          best = i;
          bestStart = start;
          bestPass = pass;
        }
      }
      if (best >= 0) take(list, best, bestPass * loop.duration);
      continue;
    }
    let pass = 0;
    if (loop.duration > 0) {
      pass = Math.floor((time - loop.startTime) / loop.duration);
      pass = Math.min(Math.max(pass, 0), loop.totalIterations - 1);
    }
    let at = lastStartedBy(list, time - pass * loop.duration);
    if (at < 0 && pass > 0) {
      // Nothing of this property has started in this pass yet: the last one of the pass before.
      pass -= 1;
      at = list.count - 1;
    }
    if (at >= 0) take(list, at, pass * loop.duration);
  }
  if (found) return true;

  // None has started: the one that starts first decides the value there is before it.
  const takeFirst = (list: CommandList | null | undefined): void => {
    if (!list || list.count === 0) return;
    const start = list.data[0]!;
    if (found && start >= picked.start) return;
    picked.data = list.data;
    picked.at = 0;
    picked.shift = 0;
    picked.start = start;
    picked.first = start;
    picked.initialOnly = false;
    found = true;
  };
  takeFirst(own);
  // A firing removed the command if it starts after the earliest command the firings added.
  if (found && limits !== undefined && picked.start > limits.cut) picked.initialOnly = true;
  for (const loop of object.loops) takeFirst(loop.lists[index]);
  return found;
}

const sRgbToLinear = (value: number): number =>
  value === 1
    ? 1
    : value <= f32(0.04045)
      ? f32(value / f32(12.92))
      : f32(Math.pow(f32((value + f32(0.055)) / f32(1.055)), f32(2.4)));

const linearToSRgb = (value: number): number =>
  value === 1
    ? 1
    : value < f32(0.0031308)
      ? f32(f32(12.92) * value)
      : f32(f32(f32(1.055) * f32(Math.pow(value, f32(1 / f32(2.4))))) - f32(0.055));

/** The value of the command at `data[at]` (shifted by `shift`) at `time`, into `out`. */
function commandValue(
  index: number,
  data: Float64Array,
  at: number,
  shift: number,
  width: number,
  time: number,
  out: Float64Array,
): void {
  const start = data[at]! + shift;
  const end = data[at + 1]! + shift;
  const easing = data[at + 2]!;
  const from = at + COMMAND_HEADER;
  const to = from + width;
  const property = PROPERTIES[index]!;

  if (property === 'blend' || property === 'flipH' || property === 'flipV') {
    // A switch: the start value from the start, the end value once the command has ended.
    out[0] = time < end ? data[from]! : data[to]!;
    return;
  }
  if (time >= end) {
    for (let i = 0; i < width; i++) out[i] = data[to + i]!;
    return;
  }
  const current = time - start;
  const duration = end - start;
  if (property === 'colour') {
    const same =
      data[from]! === data[to]! &&
      data[from + 1]! === data[to + 1]! &&
      data[from + 2]! === data[to + 2]!;
    if (same || duration === 0 || current === 0) {
      for (let i = 0; i < 3; i++) out[i] = data[from + i]!;
      return;
    }
    const share = Math.max(0, Math.min(1, f32(applyEasing(easing, current / duration))));
    for (let i = 0; i < 3; i++) {
      const a = sRgbToLinear(data[from + i]!);
      const b = sRgbToLinear(data[to + i]!);
      out[i] = linearToSRgb(f32(a + f32(share * f32(b - a))));
    }
    return;
  }
  if (property === 'vectorScale' || property === 'scale') {
    // Vectors are interpolated in 32-bit arithmetic.
    const current32 = f32(current);
    const duration32 = f32(duration);
    if (duration32 === 0 || current32 === 0) {
      for (let i = 0; i < width; i++) out[i] = data[from + i]!;
      return;
    }
    const share = f32(applyEasing(easing, f32(current32 / duration32)));
    for (let i = 0; i < width; i++) {
      const a = data[from + i]!;
      const b = data[to + i]!;
      out[i] = f32(a + f32(share * f32(b - a)));
    }
    return;
  }
  // A number: the start value is returned at the start, the end value for a command with no length.
  const a = data[from]!;
  const b = data[to]!;
  if (a === b || current === 0) {
    out[0] = a;
    return;
  }
  if (duration === 0) {
    out[0] = b;
    return;
  }
  out[0] = f32(a + applyEasing(easing, current / duration) * (b - a));
}

/** The value of the command `pick` found, which `picked` holds, at `time`. */
function pickedValue(index: number, time: number, out: Float64Array): void {
  const width = picked.width;
  const start = picked.data[picked.at]! + picked.shift;
  if (start > time || picked.initialOnly) {
    // Before the first command: its start value (a switch only when the command is instant).
    const from = picked.at + COMMAND_HEADER;
    const end = picked.data[picked.at + 1]! + picked.shift;
    const property = PROPERTIES[index]!;
    if ((property === 'blend' || property === 'flipH' || property === 'flipV') && end !== start) {
      out[0] = 0;
      return;
    }
    for (let i = 0; i < width; i++) out[i] = picked.data[from + i]!;
    return;
  }
  commandValue(index, picked.data, picked.at, picked.shift, width, time, out);
}

/**
 * Writes the value of property `index` (see `PROPERTY_INDEX`) of `object` at `time` into `out`
 * (as many numbers as `PROPERTY_WIDTH` says); false when the object has no command for it.
 */
export function propertyValue(
  object: StoryboardObject,
  index: number,
  time: number,
  out: Float64Array,
): boolean {
  if (!pick(object, index, time)) return false;
  pickedValue(index, time, out);
  return true;
}

/**
 * Like `propertyValue`, for an object whose trigger groups have fired (`fires`): from the first
 * firing of the property on, the command that started last of those that stand decides, and what
 * a firing removed does not stand (see the head of this file). Before the first firing it is
 * `propertyValue`.
 */
export function propertyValueFired(
  object: StoryboardObject,
  fires: ObjectFires,
  index: number,
  time: number,
  out: Float64Array,
): boolean {
  const property = fires.properties[index];
  if (property === null || property === undefined) return propertyValue(object, index, time, out);
  // The firings at or before `time`.
  const times = property.times;
  let low = 0;
  let high = times.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (times[middle]! <= time) low = middle + 1;
    else high = middle;
  }
  const epoch = low;
  if (epoch === 0) return propertyValue(object, index, time, out);

  const own = pick(object, index, time, {
    cut: property.cut[epoch - 1]!,
    epoch,
    kills: property.kills,
  });
  // The command a firing added that started last: the stack's nodes above it start later still.
  let node = property.top[epoch - 1]!;
  while (node >= 0 && property.nodeStart[node]! > time) node = property.nodeParent[node]!;
  const ownStart = own && !picked.initialOnly ? picked.data[picked.at]! + picked.shift : Number.NaN;
  // A command that starts together with one of the object's own was added later: it wins.
  if (node >= 0 && !(ownStart <= time && ownStart > property.nodeStart[node]!)) {
    commandValue(
      index,
      property.nodeData[node]!,
      property.nodeAt[node]!,
      property.nodeShift[node]!,
      PROPERTY_WIDTH[index]!,
      time,
      out,
    );
    return true;
  }
  if (!own) return false;
  pickedValue(index, time, out);
  return true;
}
