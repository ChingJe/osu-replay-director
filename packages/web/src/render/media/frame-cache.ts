/**
 * The decoded frames of a window's animations and videos, the least recently used first, within
 * a budget of bytes. A frame is never forgotten while it is the one its owner shows or one of the
 * frames an export is drawing (`pin`): those may go past the budget.
 */

/** What owns decoded frames: a picture's animation or a video. */
export interface FrameOwner {
  /** Whether it showed frame `index` last, in some place: never forgotten (it may be on screen). */
  shows(index: number): boolean;
  /** Whether it is about to show frame `index`: forgotten only when no other frame is left to go. */
  awaits?(index: number): boolean;
  /** Forgets its decoded frame `index` (the cache's choice). */
  forget(index: number): void;
}

const ownerIds = new WeakMap<FrameOwner, number>();
let nextOwnerId = 0;

function frameKey(owner: FrameOwner, index: number): string {
  let id = ownerIds.get(owner);
  if (id === undefined) {
    id = nextOwnerId++;
    ownerIds.set(owner, id);
  }
  return `${id}:${index}`;
}

export class FrameCache {
  private readonly entries = new Map<string, { owner: FrameOwner; index: number; bytes: number }>();
  private pinned = new Set<string>();
  private used = 0;
  private readonly limit: number | (() => number);

  /** `budget`: the bytes to keep, or what tells them now (a limit the user can change). */
  constructor(budget: number | (() => number)) {
    this.limit = budget;
  }

  /** The bytes the cache may keep now. */
  get budget(): number {
    return typeof this.limit === 'number' ? this.limit : this.limit();
  }

  /** The bytes of the frames kept. */
  get bytes(): number {
    return this.used;
  }

  /** Marks the frame as just used. */
  touch(owner: FrameOwner, index: number): void {
    const key = frameKey(owner, index);
    const entry = this.entries.get(key);
    if (entry === undefined) return;
    this.entries.delete(key);
    this.entries.set(key, entry);
  }

  /** Counts a frame just decoded, then forgets old frames past the budget. */
  add(owner: FrameOwner, index: number, bytes: number): void {
    this.entries.set(frameKey(owner, index), { owner, index, bytes });
    this.used += bytes;
    this.trim();
  }

  /** Keeps exactly these frames whatever the budget, until the next call. */
  pin(frames: readonly { owner: FrameOwner; index: number }[]): void {
    this.pinned = new Set(frames.map(({ owner, index }) => frameKey(owner, index)));
  }

  /** Forgets every frame of `owner` (it is closed). */
  drop(owner: FrameOwner): void {
    for (const [key, entry] of this.entries) {
      if (entry.owner !== owner) continue;
      this.entries.delete(key);
      this.used -= entry.bytes;
    }
  }

  /** Forgets old frames while the cache is over its budget (the budget was lowered). */
  trim(): void {
    const budget = this.budget;
    for (const awaited of [false, true]) {
      for (const [key, entry] of this.entries) {
        if (this.used <= budget) return;
        const { owner, index } = entry;
        if (this.pinned.has(key) || owner.shows(index)) continue;
        if (!awaited && owner.awaits?.(index) === true) continue;
        this.entries.delete(key);
        this.used -= entry.bytes;
        owner.forget(index);
      }
    }
  }
}
