/**
 * Finds the objects alive at a time quickly, whatever the number of objects: a storyboard can
 * hold 24,000 sprites of which a few thousand show at once. The objects are put in time buckets
 * by the length of their life, so that a long life is not entered into thousands of buckets,
 * and the answer for a time depends on that time only.
 */

import type { StoryboardObject } from './types.ts';

/** The width of a bucket of the finest level, ms; each level is this many times wider. */
const FINEST_MS = 1024;
const FACTOR = 16;
const LEVELS = 5;

/** The widest a life may be to go in the level: the level's bucket width times the factor. */
const widthOf = (level: number): number => FINEST_MS * FACTOR ** level;

export class LivingIndex {
  private readonly levels: Map<number, number[]>[] = [];
  /** The objects that live longer than the widest level can hold, in order. */
  private readonly forever: number[] = [];
  private readonly objects: readonly StoryboardObject[];

  /** `objects` are the ones to look in, in the order they are drawn in. */
  constructor(objects: readonly StoryboardObject[]) {
    this.objects = objects;
    for (let level = 0; level < LEVELS; level++) this.levels.push(new Map());
    objects.forEach((object, index) => {
      if (!object.drawable || !(object.endTimeForDisplay > object.startTime)) return;
      const life = object.endTimeForDisplay - object.startTime;
      let level = 0;
      while (level < LEVELS && life > widthOf(level)) level++;
      if (level === LEVELS) {
        this.forever.push(index);
        return;
      }
      const width = widthOf(level);
      const first = Math.floor(object.startTime / width);
      const last = Math.floor(object.endTimeForDisplay / width);
      for (let bucket = first; bucket <= last; bucket++) {
        const list = this.levels[level]!.get(bucket);
        if (list) list.push(index);
        else this.levels[level]!.set(bucket, [index]);
      }
    });
  }

  /** The objects alive at `time` (`start <= time < end`), in the order they were given in. */
  at(time: number, into: StoryboardObject[] = []): StoryboardObject[] {
    into.length = 0;
    // An object is in one level only, and a time falls in one bucket of a level: none comes twice.
    const found: number[] = [];
    const consider = (index: number): void => {
      const object = this.objects[index]!;
      if (time >= object.startTime && time < object.endTimeForDisplay) found.push(index);
    };
    for (let level = 0; level < LEVELS; level++) {
      const list = this.levels[level]!.get(Math.floor(time / widthOf(level)));
      if (list) for (const index of list) consider(index);
    }
    for (const index of this.forever) consider(index);
    found.sort((a, b) => a - b);
    for (const index of found) into.push(this.objects[index]!);
    return into;
  }
}
