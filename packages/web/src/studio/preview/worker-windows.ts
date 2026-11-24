/**
 * What the page counts the mix worker holds of the sounds of media files read a window at a time:
 * which windows, how many bytes each, and in which order they were last needed. The worker keeps
 * a copy of every window it is sent (the page keeps its own), and holds exactly what it is told
 * to, so the page decides what goes: the least recently needed windows go first when a sound has
 * more than `perSound` of them, or when all of them together are over the budget (the mix
 * windows' share of the media memory, which a lower limit shrinks). The windows the latest round
 * of needs asked for (what the sound plays from now) never go for the budget, whatever it is.
 */

interface Held {
  readonly bytes: number;
  /** When the window was needed last (a count of this book's own). */
  stamp: number;
}

/** The windows to let go of, by sound. */
export type Letting = Map<string, number[]>;

export class WorkerWindows {
  private readonly sounds = new Map<string, Map<number, Held>>();
  private clock = 0;
  /** The windows needed from this stamp on belong to the latest round. */
  private roundFrom = 0;
  private total = 0;
  private readonly perSound: number;
  private readonly budget: () => number;

  constructor(perSound: number, budget: () => number) {
    this.perSound = perSound;
    this.budget = budget;
  }

  /** The bytes of windows the worker is counted to hold. */
  get bytes(): number {
    return this.total;
  }

  /** Whether the worker has been told of the sound `key`. */
  knows(key: string): boolean {
    return this.sounds.has(key);
  }

  /** Whether the worker holds window `window` of the sound `key`. */
  holds(key: string, window: number): boolean {
    return this.sounds.get(key)?.has(window) === true;
  }

  /** The windows the worker holds of the sound `key`, least recently needed first. */
  windowsOf(key: string): number[] {
    return [...(this.sounds.get(key) ?? [])]
      .sort(([, a], [, b]) => a.stamp - b.stamp)
      .map(([window]) => window);
  }

  /** The worker is told of the sound `key` (it holds no window of it yet). */
  announce(key: string): void {
    if (!this.sounds.has(key)) this.sounds.set(key, new Map());
  }

  /** Starts a round of needs: the windows needed from now on are the ones the sound plays from. */
  beginRound(): void {
    this.roundFrom = this.clock + 1;
  }

  /**
   * Window `window` of the sound `key` (`bytes` long) is needed now. Returns whether the worker
   * lacks it, so that it is sent a copy; otherwise it is only counted as needed again.
   */
  need(key: string, window: number, bytes: number): boolean {
    this.announce(key);
    const windows = this.sounds.get(key)!;
    const held = windows.get(window);
    this.clock++;
    if (held !== undefined) {
      held.stamp = this.clock;
      return false;
    }
    windows.set(window, { bytes, stamp: this.clock });
    this.total += bytes;
    return true;
  }

  /** The window was let go of (the worker is told so, or never had it). */
  lost(key: string, window: number): void {
    const held = this.sounds.get(key)?.get(window);
    if (held === undefined) return;
    this.total -= held.bytes;
    this.sounds.get(key)!.delete(window);
  }

  /** The sound leaves the project: the worker forgets it, with its windows. */
  forget(key: string): void {
    for (const window of [...(this.sounds.get(key)?.keys() ?? [])]) this.lost(key, window);
    this.sounds.delete(key);
  }

  /**
   * Lets go of what is over the limits and returns it, by sound: first the windows beyond
   * `perSound` of each sound, then the least recently needed of all while the total is over the
   * budget (never those of the latest round).
   */
  trim(): Letting {
    const letting: Letting = new Map();
    const give = (key: string, window: number): void => {
      this.lost(key, window);
      letting.set(key, [...(letting.get(key) ?? []), window]);
    };
    for (const key of this.sounds.keys()) {
      for (const window of this.windowsOf(key).slice(
        0,
        Math.max(0, this.windowsOf(key).length - this.perSound),
      )) {
        give(key, window);
      }
    }
    const limit = this.budget();
    while (this.total > limit) {
      let oldest: { key: string; window: number; stamp: number } | null = null;
      for (const [key, windows] of this.sounds) {
        for (const [window, held] of windows) {
          if (held.stamp >= this.roundFrom) continue;
          if (oldest === null || held.stamp < oldest.stamp) {
            oldest = { key, window, stamp: held.stamp };
          }
        }
      }
      if (oldest === null) break;
      give(oldest.key, oldest.window);
    }
    return letting;
  }
}
