/** When each hit object was last told to shake, as the renderer's frames report it. */

import type { RenderNotification } from './types.ts';

export class ShakeTimes {
  private readonly times: Float64Array;
  /** Time of the previous frame, to notice the clock moving backwards. */
  private lastTime = Number.NEGATIVE_INFINITY;

  constructor(objectCount: number) {
    this.times = new Float64Array(objectCount).fill(Number.NEGATIVE_INFINITY);
  }

  /**
   * Takes in one frame at `time` with its notifications. Going back in time
   * forgets the shakes after it: they have not happened yet, and must not
   * replay when the clock reaches them again without a new notification.
   */
  update(time: number, notifications: readonly RenderNotification[] | undefined): void {
    if (time < this.lastTime) {
      const times = this.times;
      for (let i = 0; i < times.length; i++) {
        if (times[i]! > time) times[i] = Number.NEGATIVE_INFINITY;
      }
    }
    this.lastTime = time;
    for (const notification of notifications ?? []) {
      if (notification.objectIndex >= 0 && notification.objectIndex < this.times.length) {
        this.times[notification.objectIndex] = notification.time;
      }
    }
  }

  /** When object `index` last shook; `-Infinity` when it has not. */
  at(index: number): number {
    return this.times[index] ?? Number.NEGATIVE_INFINITY;
  }

  /** Forgets every shake, for a play that starts over. */
  reset(): void {
    this.times.fill(Number.NEGATIVE_INFINITY);
    this.lastTime = Number.NEGATIVE_INFINITY;
  }
}
