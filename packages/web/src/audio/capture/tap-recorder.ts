/**
 * What a test build records of the preview's real output: the blocks the audio worklet played
 * and the moments the page told the sound something, so that a test can look at the samples
 * around a moment. It exists only when the build has the test hooks.
 */

import { trace } from './audio-capture.ts';

/** The most blocks kept (about 4 minutes at 128 frames). */
const MAX_BLOCKS = 100_000;

export interface TapEvent {
  readonly label: string;
  /** The context frame of the latest block the page had heard of when it happened (approximate: the sound ran on after that block). */
  readonly frame: number;
}

/** A block of what the preview's worklet played. */
export interface WorkletBlock {
  readonly frame: number;
  readonly left: Float32Array;
  readonly right: Float32Array;
  /** The normalisation gain at the end of the block. */
  readonly norm: number;
}

/** A block of what reaches the speakers. */
export interface FinalBlock {
  readonly frame: number;
  readonly left: Float32Array;
  readonly right: Float32Array;
}

export interface TapRecording {
  /** The context frame of the first sample. */
  readonly first: number;
  readonly left: Float32Array;
  readonly right: Float32Array;
  /** The blocks after the listening volume (the speakers' samples), made as `left` and `right` are. */
  readonly finalLeft: Float32Array;
  readonly finalRight: Float32Array;
  /** The context frame of the first of them. */
  readonly finalFirst: number;
  /** The normalisation gain at the end of each block, with the frame of the block's first sample. */
  readonly norms: readonly (readonly [number, number])[];
  readonly events: readonly TapEvent[];
}

export class TapRecorder {
  private blocks: WorkletBlock[] = [];
  private finals: FinalBlock[] = [];
  private events: TapEvent[] = [];
  private recording = false;
  private latest = 0;

  take(block: WorkletBlock): void {
    this.latest = block.frame;
    if (!this.recording || this.blocks.length >= MAX_BLOCKS) return;
    this.blocks.push(block);
  }

  takeFinal(block: FinalBlock): void {
    if (this.recording && this.finals.length < MAX_BLOCKS) this.finals.push(block);
  }

  /** Notes that something happened now. */
  note(label: string): void {
    if (this.recording) this.events.push({ label, frame: this.latest });
  }

  start(): void {
    this.blocks = [];
    this.finals = [];
    this.events = [];
    this.recording = true;
  }

  stop(): TapRecording {
    this.recording = false;
    const join = (list: readonly { left: Float32Array; right: Float32Array }[]) => {
      const frames = list.reduce((sum, block) => sum + block.left.length, 0);
      const left = new Float32Array(frames);
      const right = new Float32Array(frames);
      let at = 0;
      for (const block of list) {
        left.set(block.left, at);
        right.set(block.right, at);
        at += block.left.length;
      }
      return { left, right };
    };
    const { blocks, finals } = this;
    const { left, right } = join(blocks);
    const after = join(finals);
    const norms = blocks.map((block) => [block.frame, block.norm] as const);
    return {
      first: blocks[0]?.frame ?? 0,
      left,
      right,
      finalLeft: after.left,
      finalRight: after.right,
      finalFirst: finals[0]?.frame ?? 0,
      norms,
      events: this.events,
    };
  }
}

/** The one recorder of the page; there is none outside test builds. */
export const tapRecorder: TapRecorder | null = __ORD_TEST_HOOKS__ ? new TapRecorder() : null;

/** Notes something the page told the preview's sound, for a test's recording and the capture's timeline. */
export function noteSound(label: string): void {
  tapRecorder?.note(label);
  trace('preview', label);
}
