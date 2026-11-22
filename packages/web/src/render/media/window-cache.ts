/**
 * The decoded windows of the sound tracks of every media file of the window, within the windows'
 * share of the media memory (`mediaMemory`). Each track (an owner) has a focus, the window it was
 * asked for last, which is never let go of; when the total is over the budget, the windows go
 * from the track that was asked for least recently, the one farthest from its focus first, so what
 * is being played from is kept and what was read only to measure the whole track goes.
 *
 * The mix keeps the arrays of the windows its cues need (and their neighbours) in its own sparse
 * sound: the same arrays, counted here once. Letting such a window go frees its memory only when
 * the mix lets go of it too, so what is really held can exceed this budget by those few windows
 * per track; the mix drops the windows no cue needs as it goes.
 */

import { mediaMemory } from './media-memory.ts';

/** What owns decoded windows: a sound track's `SoundWindows`. */
export interface WindowOwner {
  /** Lets go of its decoded window `window` (the cache's choice). */
  forget(window: number): void;
}

interface OwnerState {
  /** The window asked for last; null before the first ask. */
  focus: number | null;
  /** When the owner was asked for last (the cache's own count). */
  touched: number;
  /** The bytes of each decoded window it has here. */
  windows: Map<number, number>;
}

export class WindowCache {
  private readonly owners = new Map<WindowOwner, OwnerState>();
  private used = 0;
  private clock = 0;
  /** The bytes the cache may hold; the windows' share of the media memory unless a test gives one. */
  private readonly budget: () => number;

  constructor(budget: () => number = () => mediaMemory.budget('windows')) {
    this.budget = budget;
  }

  /** The bytes of windows held. */
  get bytes(): number {
    return this.used;
  }

  /**
   * The tracks the cache knows of.
   * @internal Tests check that a closed track leaves none behind.
   */
  get tracks(): WindowOwner[] {
    return [...this.owners.keys()];
  }

  private state(owner: WindowOwner): OwnerState {
    let state = this.owners.get(owner);
    if (state === undefined) {
      state = { focus: null, touched: 0, windows: new Map() };
      this.owners.set(owner, state);
    }
    return state;
  }

  /** Notes that `owner` is read at window `window` now: it becomes the owner's focus. */
  focus(owner: WindowOwner, window: number): void {
    const state = this.state(owner);
    state.focus = window;
    state.touched = ++this.clock;
  }

  /** Counts the decoded window `window` of `owner` (`bytes`), then lets go of what is over the budget. */
  add(owner: WindowOwner, window: number, bytes: number): void {
    const state = this.state(owner);
    this.used += bytes - (state.windows.get(window) ?? 0);
    state.windows.set(window, bytes);
    this.trim();
  }

  /** Forgets every window of `owner` (it is closed). */
  drop(owner: WindowOwner): void {
    const state = this.owners.get(owner);
    if (state === undefined) return;
    for (const bytes of state.windows.values()) this.used -= bytes;
    this.owners.delete(owner);
  }

  /** Lets go of windows until the total is within the budget, or only the focus windows are left. */
  trim(): void {
    const limit = this.budget();
    while (this.used > limit) {
      const victim = this.farthest();
      if (victim === null) return;
      const { owner, state, window } = victim;
      this.used -= state.windows.get(window) ?? 0;
      state.windows.delete(window);
      owner.forget(window);
    }
  }

  /** The window to let go of next: the farthest from the focus of the owner asked for least recently. */
  private farthest(): { owner: WindowOwner; state: OwnerState; window: number } | null {
    let best: { owner: WindowOwner; state: OwnerState; window: number; distance: number } | null =
      null;
    for (const [owner, state] of this.owners) {
      for (const window of state.windows.keys()) {
        if (window === state.focus) continue;
        const distance = Math.abs(window - (state.focus ?? 0));
        const better =
          best === null ||
          state.touched < best.state.touched ||
          (state.touched === best.state.touched &&
            (distance > best.distance || (distance === best.distance && window < best.window)));
        if (better) best = { owner, state, window, distance };
      }
    }
    return best;
  }
}

/** The windows of every sound track of the window. */
export const windowCache = new WindowCache();
mediaMemory.onChange(() => windowCache.trim());
