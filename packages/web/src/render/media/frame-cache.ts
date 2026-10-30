/**
 * The decoded frames of a window's animations and videos, the least recently used first, within
 * a budget of bytes. A frame is never forgotten while it is the one its owner shows or one of the
 * frames an export is drawing (`pin`): those may go past the budget.
 */

/** What owns decoded frames: a picture's animation or a video. */
export interface FrameOwner {
  /** The frame it showed last; never forgotten (it may be on screen). */
  readonly shownFrame: number | null;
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
  readonly budget: number;

  constructor(budget: number) {
    this.budget = budget;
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

  private trim(): void {
    for (const [key, entry] of this.entries) {
      if (this.used <= this.budget) break;
      if (this.pinned.has(key) || entry.owner.shownFrame === entry.index) continue;
      this.entries.delete(key);
      this.used -= entry.bytes;
      entry.owner.forget(entry.index);
    }
  }
}
