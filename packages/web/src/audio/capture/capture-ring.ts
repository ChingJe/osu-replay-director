/**
 * The last stretch of an audio stream kept as raw samples (stereo), for the diagnostic capture of
 * test builds. Blocks are pushed with the audio context's frame of their first sample; the ring
 * keeps the newest `capacity` frames.
 */

/** A hole (or overlap) in the frames pushed: the block began at `frame`, `frames` after the expected one. */
export interface CaptureGap {
  readonly frame: number;
  readonly frames: number;
}

/** What the ring holds, oldest first. */
export interface CaptureSnapshot {
  /** The context frame of the first sample. */
  readonly startFrame: number;
  readonly left: Float32Array;
  readonly right: Float32Array;
  readonly gaps: readonly CaptureGap[];
}

export class CaptureRing {
  private readonly left: Float32Array;
  private readonly right: Float32Array;
  /** Frames written in all (the ring holds the newest `capacity` of them). */
  private written = 0;
  /** The context frame the next block should begin at; null before the first. */
  private next: number | null = null;
  private gaps: CaptureGap[] = [];
  /** Frames written beyond the context's: blocks that began before the expected frame. */
  private ahead = 0;

  readonly capacity: number;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.left = new Float32Array(capacity);
    this.right = new Float32Array(capacity);
  }

  /** Adds a block that begins at context frame `frame`. */
  push(frame: number, left: Float32Array, right: Float32Array): void {
    if (this.next !== null && frame !== this.next) {
      const missing = frame - this.next;
      // A stream that jumps forward is silent over the hole; one that goes back just goes on.
      // Chromium under load tells one block's frame twice and then jumps to the right one, with
      // no sound lost between them: that jump is no hole.
      this.gaps.push({ frame, frames: missing });
      if (this.gaps.length > 1000) this.gaps.shift();
      const silent = Math.max(0, missing - this.ahead);
      this.ahead = Math.max(0, this.ahead - missing);
      if (silent > 0) this.write(new Float32Array(Math.min(silent, this.capacity)), null);
    }
    this.write(left, right);
    this.next = frame + left.length;
  }

  /** Writes `left` (and `right`; null: silence on both) at the end. */
  private write(left: Float32Array, right: Float32Array | null): void {
    for (let at = 0; at < left.length;) {
      const to = this.written % this.capacity;
      const count = Math.min(left.length - at, this.capacity - to);
      this.left.set(left.subarray(at, at + count), to);
      if (right === null) this.right.fill(0, to, to + count);
      else this.right.set(right.subarray(at, at + count), to);
      this.written += count;
      at += count;
    }
  }

  /** The samples kept, in order; null while there are none. */
  snapshot(): CaptureSnapshot | null {
    if (this.next === null) return null;
    const frames = Math.min(this.written, this.capacity);
    const from = (this.written - frames) % this.capacity;
    const ordered = (source: Float32Array): Float32Array => {
      const out = new Float32Array(frames);
      const head = Math.min(frames, this.capacity - from);
      out.set(source.subarray(from, from + head), 0);
      out.set(source.subarray(0, frames - head), head);
      return out;
    };
    return {
      startFrame: this.next - frames,
      left: ordered(this.left),
      right: ordered(this.right),
      gaps: [...this.gaps],
    };
  }
}
