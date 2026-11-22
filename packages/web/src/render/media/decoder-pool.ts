/**
 * The video decoders of the window's videos, within the decoders' share of the media memory
 * (`mediaMemory`). A decoder holds the frames it is still working on and the ones it refers back
 * to, which at 1080p is more than a hundred megabytes of the process's memory, so every video that
 * was played from keeps that much for as long as it is loaded. When the decoders are over their
 * share, the one that has gone unused the longest is closed (the video starts a new one from
 * the key frame when it is asked for a frame again); one used a moment ago is never closed, and
 * neither is one that is decoding.
 */

import { mediaMemory } from './media-memory.ts';

/** How long a decoder must have gone unused, ms, before it may be closed for memory. */
export const DECODER_IDLE_MS = 3000;

/** How often, ms, decoders that were all in use are looked at again while over the share. */
const WATCH_MS = 1000;

/** What the pool asks of a video. */
export interface PooledDecoder {
  /** The memory its decoder holds now, bytes (0 without one). */
  readonly decoderBytes: number;
  /** How long ago its decoder was used, ms. */
  readonly idleMs: number;
  /** Closes its decoder unless it is decoding; whether it did. */
  releaseDecoder(): boolean;
}

export class DecoderPool {
  private readonly members = new Set<PooledDecoder>();
  private readonly budget: () => number;
  private readonly minIdleMs: number;
  private timer: ReturnType<typeof setInterval> | null = null;

  /** `budget`: the bytes the decoders may hold, by default their share of the media memory. */
  constructor(
    budget: () => number = () => mediaMemory.budget('decoders'),
    minIdleMs = DECODER_IDLE_MS,
  ) {
    this.budget = budget;
    this.minIdleMs = minIdleMs;
  }

  /** The bytes the decoders hold now. */
  get bytes(): number {
    let total = 0;
    for (const member of this.members) total += member.decoderBytes;
    return total;
  }

  /** How many decoders are open. */
  get open(): number {
    let count = 0;
    for (const member of this.members) if (member.decoderBytes > 0) count++;
    return count;
  }

  add(member: PooledDecoder): void {
    this.members.add(member);
  }

  remove(member: PooledDecoder): void {
    this.members.delete(member);
    if (this.members.size === 0) this.unwatch();
  }

  /**
   * Closes decoders, the most idle first, while the pool is over its budget and one has been
   * idle for `minIdleMs` (0 closes every one that is not decoding). Called when a decoder was
   * opened and when the limit changes; while over the budget with every decoder in use it looks
   * again every second.
   */
  settle(minIdleMs = this.minIdleMs): void {
    const refused = new Set<PooledDecoder>();
    const limit = this.budget();
    while (this.bytes > limit) {
      let best: PooledDecoder | null = null;
      for (const member of this.members) {
        if (member.decoderBytes === 0 || refused.has(member) || member.idleMs < minIdleMs) continue;
        if (best === null || member.idleMs > best.idleMs) best = member;
      }
      if (best === null) {
        this.watch();
        return;
      }
      if (!best.releaseDecoder()) refused.add(best);
    }
    this.unwatch();
  }

  /** Closes every decoder idle for `minIdleMs` that is not decoding, whatever the budget; how many it closed. */
  releaseIdle(minIdleMs = this.minIdleMs): number {
    let closed = 0;
    for (const member of this.members) {
      if (member.decoderBytes > 0 && member.idleMs >= minIdleMs && member.releaseDecoder())
        closed++;
    }
    return closed;
  }

  private watch(): void {
    this.timer ??= setInterval(() => this.settle(), WATCH_MS);
  }

  private unwatch(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
  }
}
