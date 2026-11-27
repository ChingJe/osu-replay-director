/**
 * Mixes the sound the studio's preview plays, ahead of the playhead, as chunks for the stream
 * (`PreviewStream`). It runs in a worker (`mix-worker.ts`); it is a class of its own so that the
 * tests hear what the worker would send.
 *
 * It renders the plan the export mixes (`MixRenderer`: the same cues, the same gains, the same
 * order of adding up), cut to where the playhead is: the plan's time 0 is video frame `fromFrame`.
 * With a loop it renders each lap up to `SEAM_FRAMES` past the loop's end and starts the next lap
 * from a plan cut at the loop's start; the stream crosses the two over, so the sound goes on
 * without a gap or a click.
 */

import { MixRenderer } from '../../export/audio/mix-render.ts';
import type { RenderLevels } from '../../export/audio/mix-meter.ts';
import type { MixAssets } from '../../export/audio/mixer.ts';
import type { MixPlan } from '../../export/audio/mix-types.ts';
import { PREVIEW_RATE, SEAM_FRAMES } from './preview-stream.ts';
import type { JoinMode } from './preview-stream.ts';

/** A plan cut to a span of the video: its time 0 is video frame `fromFrame` (at `PREVIEW_RATE`). */
export interface FeedPlan {
  readonly plan: MixPlan;
  readonly fromFrame: number;
}

/** What to mix from now on, in place of what was being mixed. */
export interface FeedStart {
  /** Told back with every chunk, so that the page knows which sound a chunk is of. */
  readonly gen: number;
  /**
   * Which project the sound is of (the page names a project by a number that changes with the
   * project): told back with every chunk, so that a gain measured for a project reaches the
   * sound of that project and of no other.
   */
  readonly mix: number;
  /** How the sound joins what plays: `seek` (the playhead moved) or `splice` (an edit changed the plan). */
  readonly mode: 'seek' | 'splice';
  readonly first: FeedPlan;
  /** The loop: video frames `[inFrame, outFrame)`, and the plan cut at `inFrame`. Null: no loop. */
  readonly loop: {
    readonly inFrame: number;
    readonly outFrame: number;
    readonly plan: FeedPlan;
  } | null;
}

/** A chunk of mixed sound and how it joins the stream. */
export interface FedChunk {
  readonly gen: number;
  readonly mix: number;
  readonly video: number;
  readonly left: Float32Array;
  readonly right: Float32Array;
  readonly mode: JoinMode;
  /** The peaks of the tracks and of the mix in it, when the feeder meters; else null. */
  readonly levels: RenderLevels | null;
}

/** Frames in a chunk: about 85 ms. */
export const CHUNK_FRAMES = 4096;

/** The video frame of video time `ms`. */
export function frameOfMs(ms: number): number {
  return Math.round((ms * PREVIEW_RATE) / 1000);
}

interface Lap {
  readonly renderer: MixRenderer;
  readonly fromFrame: number;
  /** The video frame at which the lap stops (a loop's end plus a seam); null: at the plan's end. */
  readonly limit: number | null;
}

export class MixFeeder {
  private readonly assets: MixAssets;
  private start: FeedStart | null = null;
  private lap: Lap | null = null;
  private nextMode: JoinMode = 'append';
  private done = false;
  private readonly metered: boolean;

  /** `metered`: the chunks carry the peaks of the tracks and of the mix (the sound is the same). */
  constructor(assets: MixAssets, metered = false) {
    this.assets = assets;
    this.metered = metered;
  }

  /** Mixes `start` from now on. */
  begin(start: FeedStart): void {
    this.start = start;
    this.done = false;
    this.nextMode = start.mode;
    this.lap = this.lapOf(start.first, start.loop === null ? null : start.loop.outFrame);
  }

  private lapOf(plan: FeedPlan, loopEnd: number | null): Lap {
    return {
      renderer: new MixRenderer(plan.plan, this.assets, this.metered),
      fromFrame: plan.fromFrame,
      limit: loopEnd === null ? null : loopEnd + SEAM_FRAMES,
    };
  }

  /** Whether the plan was mixed to its end (and there is no loop). */
  get ended(): boolean {
    return this.done;
  }

  /** The generation being mixed; null before the first `begin`. */
  get gen(): number | null {
    return this.start?.gen ?? null;
  }

  /** The next chunk, of up to `frames` frames; null when there is no more (the end of the plan, no loop). */
  next(frames: number = CHUNK_FRAMES): FedChunk | null {
    const start = this.start;
    const lap = this.lap;
    if (start === null || lap === null || this.done) return null;
    const { renderer } = lap;
    const at = lap.fromFrame + renderer.position;
    if (lap.limit === null) {
      if (renderer.position >= renderer.length) {
        this.done = true;
        return null;
      }
      const [left, right] = renderer.render(frames);
      return this.chunk(start, at, left, right, renderer.lastLevels);
    }
    const want = Math.min(frames, lap.limit - at);
    if (want <= 0) {
      // The next lap, from a plan cut at the loop's start.
      const { loop } = start;
      if (loop === null) return null;
      this.lap = this.lapOf(loop.plan, loop.outFrame);
      this.nextMode = 'loop';
      return this.next(frames);
    }
    const mixed = renderer.render(want);
    // A plan shorter than the loop (the video ends inside it) leaves the rest of the lap silent.
    const left = new Float32Array(want);
    const right = new Float32Array(want);
    left.set(mixed[0]);
    right.set(mixed[1]);
    return this.chunk(start, at, left, right, renderer.lastLevels);
  }

  private chunk(
    start: FeedStart,
    video: number,
    left: Float32Array,
    right: Float32Array,
    levels: RenderLevels | null,
  ): FedChunk {
    const mode = this.nextMode;
    this.nextMode = 'append';
    return { gen: start.gen, mix: start.mix, video, left, right, mode, levels };
  }

  /**
   * Hands `emit` chunks until the stream holds `target` frames (`buffered`: what it holds now);
   * returns whether the mix has more to give.
   */
  fill(buffered: number, target: number, emit: (chunk: FedChunk) => void): boolean {
    let held = buffered;
    while (held < target) {
      const chunk = this.next();
      if (chunk === null) return false;
      // Counted before `emit`: handing a chunk over can detach its buffers (a transfer).
      held += chunk.left.length;
      emit(chunk);
    }
    return true;
  }
}
