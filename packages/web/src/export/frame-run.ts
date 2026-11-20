/**
 * How a frame renderer gets from one frame to the next that it is asked for: in order (each frame
 * follows the last), by a jump (the playbacks and elements the frame draws are gone through the
 * frames they have been running over first, drawing nothing: the warm-up), or from where a
 * warm-up left them. It knows nothing of the compositor: `FrameSteps` is what it does with the
 * frames, so that the order of the work is tested without a graphics card.
 *
 * `exactNext` is what makes a jump forward cheap: the frame the playbacks and elements are exactly
 * at (they went through every frame of the video before it, and none after), null when they are
 * not exactly anywhere. A frame at or after it goes on from there instead of starting over.
 */

import { createPace, goThrough, resumeFrom, warmUpStartPaced } from './warm-up.ts';
import type { LoopControl } from './warm-up.ts';

/** A frame was not drawn because the caller moved on (`RunOptions.abandon`) or the renderer was let go. */
export class Abandoned extends Error {
  override readonly name = 'Abandoned';
}

/** What a run does with the frames. */
export interface FrameSteps {
  /** Forgets what the playbacks and elements went through. */
  restart(): void;
  /** The keys of what frame `index` draws that goes on from one frame to the next (`continuingKeys`). */
  keysAt(index: number): ReadonlySet<string>;
  /** Goes through frame `index` drawing nothing. */
  advance(index: number): void;
  /** Draws frame `index`; `wait`: for the frames of its pictures and videos to be decoded. */
  draw(index: number, wait: boolean): Promise<void>;
  /** Whether the renderer was let go: the run ends as abandoned. */
  disposed(): boolean;
}

/** How a frame that does not follow the last is got to. */
export interface RunOptions {
  /**
   * `restart` (default): the frames the playbacks have been running over are gone through
   * first, so the frame is the one the whole video has. `follow`: the playbacks go on from where
   * the last frame left them, whatever the distance (a frame clock that skips frames when the
   * computer is behind).
   */
  readonly jump?: 'restart' | 'follow';
  /**
   * With `restart`: the most frames of warm-up (fewer than the exact one is quick, and may differ
   * slightly). A quick warm-up from where the playbacks exactly are, at most this far back, is
   * not quick: it is the exact one, and goes on from there.
   */
  readonly warmUpFrames?: number;
  /**
   * Whether to wait for the frames of the pictures and videos the frame shows to be decoded
   * (default). False draws what is decoded, and the media asks for a new frame when more is.
   */
  readonly waitForMedia?: boolean;
  /** With `restart`: stops the warm-up when it returns true (the caller moved on); the frame is then not drawn. */
  readonly abandon?: () => boolean;
  /**
   * With `restart`: the warm-up gives the main thread back about every few milliseconds (the page
   * stays usable while a long one runs). Without it, it runs in one go, as the export's does.
   */
  readonly yielding?: boolean;
  /** With `restart`: hears how far the warm-up is, from 0 to 1, whenever it gave the thread back. */
  readonly progress?: (fraction: number) => void;
}

/** The share of an exact warm-up's progress that the search for its start is. */
const SEARCH_SHARE = 0.3;

export class FrameRun {
  private readonly steps: FrameSteps;
  /** The index of the frame drawn last; `-2` before the first. */
  private last = -2;
  private exactNext: number | null = null;

  constructor(steps: FrameSteps) {
    this.steps = steps;
  }

  /** What the playbacks went through may have changed (an edit): they are nowhere exact. */
  invalidate(): void {
    this.exactNext = null;
  }

  /**
   * Draws frame `index`. Frames are drawn in increasing order; a first frame, or one that does not
   * follow the last, is a start (see `RunOptions`). Resolves to whether the frame is the one the
   * whole video has (the playbacks were exactly at the frame before it).
   */
  async render(index: number, options: RunOptions = {}): Promise<boolean> {
    const { steps } = this;
    if (steps.disposed()) throw new Abandoned();
    const follow = options.jump === 'follow' && this.last >= -1;
    const sequential = index === this.last + 1;
    let exact = this.exactNext === index && sequential;
    if (!sequential && !follow) {
      this.last = -2;
      exact = await this.warmUp(index, options);
    } else if (!sequential) {
      exact = false;
    }
    if (steps.disposed()) throw new Abandoned();
    // A frame that fails half way leaves the playbacks nowhere exact.
    this.exactNext = null;
    await steps.draw(index, options.waitForMedia !== false);
    this.last = index;
    this.exactNext = exact ? index + 1 : null;
    return exact;
  }

  /**
   * Gets the playbacks and elements ready for frame `index`, drawing nothing: from where they are
   * when they are exactly at a frame before it, else afresh, going through the frames before it
   * that they have been running over. True when they are exactly where the video has them.
   */
  private async warmUp(index: number, options: RunOptions): Promise<boolean> {
    const { steps } = this;
    const limit = options.warmUpFrames ?? Number.POSITIVE_INFINITY;
    const pace = options.yielding === true ? createPace() : () => null;
    const report = options.progress;
    const control = (share: number, offset: number): LoopControl => {
      const stop = (): boolean => steps.disposed() || options.abandon?.() === true;
      if (report === undefined) return { pace, stop };
      return {
        pace,
        stop,
        progress: (done, total) => report(offset + (share * done) / Math.max(1, total)),
      };
    };
    let start = resumeFrom(this.exactNext, index, limit);
    let searched = SEARCH_SHARE;
    // A warm-up that goes on from the exact place is the exact one, however near it was asked to be.
    const exact = options.warmUpFrames === undefined || start !== null;
    if (start === null) {
      this.exactNext = null;
      steps.restart();
      start = await warmUpStartPaced(
        index,
        (at) => steps.keysAt(at),
        limit,
        control(SEARCH_SHARE, 0),
      );
      if (start === null) throw new Abandoned();
    } else {
      searched = 0;
    }
    const reached = await goThrough(
      start,
      index,
      (at) => {
        // Not exact while a frame is half done (it may throw), and exact once it is done: after a quick
        // start nothing is exact.
        this.exactNext = null;
        steps.advance(at);
        if (exact) this.exactNext = at + 1;
      },
      control(1 - searched, searched),
    );
    if (reached < index) throw new Abandoned();
    return exact;
  }
}
