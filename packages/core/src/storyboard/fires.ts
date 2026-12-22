/**
 * When the trigger groups of a storyboard's objects fire in a play, and what their commands come
 * to. osu!lazer (MIT license; see THIRD_PARTY_NOTICES.md) starts a group, in its
 * `StoryboardTriggerController`, when the event it waits for happens while the group's window
 * `triggerStart ≤ time ≤ triggerEnd` is open, and lays its commands out from that moment: each
 * command starts its own start time after the firing, and the framework removes the commands of
 * the same property that start later than a command it adds. Here the moments are worked out
 * before anything is drawn, from the play's events, so what a frame shows depends on its time
 * alone.
 */

import { partitionPoint } from '../math.ts';
import { NEVER } from './fire-types.ts';
import type { LoopKills, ObjectFires, PropertyFires } from './fire-types.ts';
import type { FailingSpan } from './passing.ts';
import { triggerEventOf, soundMatches } from './trigger-names.ts';
import type { PlayedSample, TriggerEvent } from './trigger-names.ts';
import { COMMAND_HEADER, PROPERTIES } from './types.ts';
import type {
  CommandGroup,
  CommandList,
  LoopGroup,
  StoryboardObject,
  TriggerGroup,
} from './types.ts';

/** The most the trigger groups of one storyboard may come to in a play (see `isWithin`). */
const MAX_FIRED = 500_000;

/** The sound a hit object played at a time. */
export interface PlayedSound {
  readonly time: number;
  readonly samples: readonly PlayedSample[];
}

/** What the play did that a trigger can wait for (beatmap ms, each list in time order). */
export interface PlayTriggerEvents {
  /** The moments a hit object was hit and the hit counts for score (osu!lazer's `HitObjectHit`). */
  readonly hits: readonly number[];
  /** The sounds hit objects played. */
  readonly sounds: readonly PlayedSound[];
}

/** A group firing: when, and which of the object's trigger groups. */
interface Firing {
  readonly time: number;
  readonly group: number;
}

/**
 * Of events at one time, osu!lazer's hit object plays its sound first, then reports its result:
 * the health that changes the play's state, then the hit.
 */
const RANK: Readonly<Record<TriggerEvent['kind'], number>> = {
  sound: 0,
  passing: 1,
  failing: 1,
  hit: 2,
};

function commandCount(group: CommandGroup): number {
  return group.lists.reduce((sum, list) => sum + (list?.count ?? 0), 0);
}

/** The moments of a play the groups of a storyboard fire at, and what that does to each object. */
export class TriggerSchedule {
  private readonly events: PlayTriggerEvents;
  private readonly failing: readonly FailingSpan[];
  private readonly objects = new WeakMap<StoryboardObject, ObjectFires | null>();
  /** The moments an event happens at, by trigger name (before the group's window). */
  private readonly moments = new Map<string, readonly number[]>();

  /** `failing`: the stretches of the play below half health, as `failingSpans` makes them. */
  constructor(events: PlayTriggerEvents, failing: readonly FailingSpan[] = []) {
    this.events = events;
    this.failing = failing;
  }

  /** What the firings did to `object`; null when none of its groups fires or it has none. */
  firesOf(object: StoryboardObject): ObjectFires | null {
    if (object.triggers.length === 0) return null;
    let found = this.objects.get(object);
    if (found === undefined) {
      found = this.compile(object);
      this.objects.set(object, found);
    }
    return found;
  }

  /** Whether what the trigger groups of `objects` come to in a play is at most `limit`. */
  isWithin(objects: readonly StoryboardObject[], limit: number): boolean {
    let fired = 0;
    for (const object of objects) {
      if (object.triggers.length === 0) continue;
      const looping = object.loops.reduce((sum, loop) => sum + commandCount(loop), 0);
      for (const group of object.triggers) {
        const found = this.firingsOf(group);
        if (found !== null) fired += (found.to - found.from) * (commandCount(group) + looping);
        if (fired + this.moments.size * this.events.sounds.length > limit) return false;
      }
    }
    return true;
  }

  /** The moments `group` fires at: those of its event from `from` up to `to`; null for none ever. */
  private firingsOf(
    group: TriggerGroup,
  ): { event: TriggerEvent; moments: readonly number[]; from: number; to: number } | null {
    if (!group.hasCommands) return null;
    const event = triggerEventOf(group.triggerName);
    if (event === null) return null;
    const moments = this.momentsOf(group.triggerName, event);
    const from = partitionPoint(moments.length, (i) => moments[i]! < group.triggerStart);
    const to = partitionPoint(moments.length, (i) => moments[i]! <= group.triggerEnd);
    return { event, moments, from, to: Math.max(from, to) };
  }

  private compile(object: StoryboardObject): ObjectFires | null {
    const firings: Firing[] = [];
    const ranks: number[] = [];
    object.triggers.forEach((group, index) => {
      const found = this.firingsOf(group);
      if (found === null) return;
      for (let i = found.from; i < found.to; i++) {
        firings.push({ time: found.moments[i]!, group: index });
        ranks.push(RANK[found.event.kind]);
      }
    });
    if (firings.length === 0) return null;
    // By time, then the order osu!lazer reports events in, then the order the groups bind in.
    const order = firings.map((_, index) => index);
    order.sort(
      (a, b) =>
        firings[a]!.time - firings[b]!.time ||
        ranks[a]! - ranks[b]! ||
        firings[a]!.group - firings[b]!.group ||
        a - b,
    );
    return compileFires(
      object,
      order.map((index) => firings[index]!),
    );
  }

  private momentsOf(name: string, event: TriggerEvent): readonly number[] {
    const known = this.moments.get(name);
    if (known !== undefined) return known;
    let times: number[];
    switch (event.kind) {
      case 'passing':
        // The play starts passing again when a failing stretch ends.
        times = this.failing.flatMap((span) => (span.end === null ? [] : [span.end]));
        break;
      case 'failing':
        // One that is failing from the start has no moment it began at.
        times = this.failing.flatMap((span) => (span.start === null ? [] : [span.start]));
        break;
      case 'hit':
        times = [...this.events.hits];
        break;
      case 'sound':
        times = this.events.sounds
          .filter((sound) => soundMatches(event.sound, sound.samples))
          .map((sound) => sound.time);
        break;
    }
    this.moments.set(name, times);
    return times;
  }
}

/**
 * When the trigger groups of `objects`, those of one storyboard, fire in a play; null when they
 * come to more than {@link MAX_FIRED}: none of them is applied then.
 */
export function triggerScheduleOf(
  objects: readonly StoryboardObject[],
  events: PlayTriggerEvents,
  failing: readonly FailingSpan[] = [],
): TriggerSchedule | null {
  const schedule = new TriggerSchedule(events, failing);
  return schedule.isWithin(objects, MAX_FIRED) ? schedule : null;
}

/** The commands of `group` for `property`; null for none. */
function listOf(group: TriggerGroup, property: number): CommandList | null {
  const list = group.lists[property];
  return list && list.count > 0 ? list : null;
}

/** What `firings` (in order) of the trigger groups of `object` do to each property. */
function compileFires(object: StoryboardObject, firings: readonly Firing[]): ObjectFires {
  return {
    properties: PROPERTIES.map((_, property) => compileProperty(object, firings, property)),
  };
}

function compileProperty(
  object: StoryboardObject,
  firings: readonly Firing[],
  property: number,
): PropertyFires | null {
  const times: number[] = [];
  const firstStarts: number[] = [];
  const top: number[] = [];
  const cut: number[] = [];
  const nodeStart: number[] = [];
  const nodeParent: number[] = [];
  const nodeData: Float64Array[] = [];
  const nodeAt: number[] = [];
  const nodeShift: number[] = [];

  let stack = -1;
  let lowest = Number.POSITIVE_INFINITY;
  for (const firing of firings) {
    const list = listOf(object.triggers[firing.group]!, property);
    if (list === null) continue;
    const stride = COMMAND_HEADER + 2 * list.width;
    // A command of the group is added at the firing's time plus its start, in the order of their
    // starts; each one removes the commands that stand and start later than it.
    for (let at = 0; at < list.count; at++) {
      const start = firing.time + list.data[at * stride]!;
      while (stack >= 0 && nodeStart[stack]! > start) stack = nodeParent[stack]!;
      nodeStart.push(start);
      nodeParent.push(stack);
      nodeData.push(list.data);
      nodeAt.push(at * stride);
      nodeShift.push(firing.time);
      stack = nodeStart.length - 1;
      if (start < lowest) lowest = start;
    }
    times.push(firing.time);
    firstStarts.push(firing.time + list.data[0]!);
    top.push(stack);
    cut.push(lowest);
  }
  if (times.length === 0) return null;

  const kills = object.loops.map((loop) => loopKills(loop, property, times, firstStarts));
  return {
    times: Float64Array.from(times),
    top: Int32Array.from(top),
    cut: Float64Array.from(cut),
    nodeStart: Float64Array.from(nodeStart),
    nodeParent: Int32Array.from(nodeParent),
    nodeData,
    nodeAt: Int32Array.from(nodeAt),
    nodeShift: Float64Array.from(nodeShift),
    kills,
  };
}

/**
 * The commands of `loop` for `property` whose passes a firing ended. The framework keeps
 * one pass of a looping command in its list, and adds the next when that one is done; a firing
 * removes the pass that is in the list if it starts later than the firing's first command, and
 * with it every pass to come. A pass is in the list from when the one before it ended.
 */
function loopKills(
  loop: LoopGroup,
  property: number,
  times: readonly number[],
  firstStarts: readonly number[],
): LoopKills | null {
  const list = loop.lists[property];
  if (!list || list.count === 0) return null;
  const stride = COMMAND_HEADER + 2 * list.width;
  const length = loop.duration;
  const total = length > 0 ? loop.totalIterations : 1;
  const epoch = new Int32Array(list.count).fill(NEVER);
  const pass = new Int32Array(list.count);
  let any = false;
  for (let command = 0; command < list.count; command++) {
    const start = list.data[command * stride]!;
    const end = list.data[command * stride + 1]!;
    for (let firing = 0; firing < times.length; firing++) {
      const time = times[firing]!;
      // The first pass that has not ended at `time`.
      const next = time < end ? 0 : length > 0 ? Math.floor((time - end) / length) + 1 : 1;
      if (next >= total) break;
      if (start + next * length > firstStarts[firing]!) {
        epoch[command] = firing + 1;
        pass[command] = next;
        any = true;
        break;
      }
    }
  }
  return any ? { epoch, pass } : null;
}
