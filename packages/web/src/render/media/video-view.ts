/**
 * What a clip on the screen shows of a video: the frame of its clock once that is decoded, until
 * then the latest one decoded for it, never one decoded for another place in the file.
 */

import type { Texture } from 'pixi.js';
import type { DecoderLane } from './decoder-lane.ts';
import { MIN_STEP, STEP_MS, decodedToShow, goesOn, nextDecode, stepAfter } from './player-frame.ts';
import type { Reached } from './player-frame.ts';

/** How long the player may not ask for a frame, ms, before the next one it asks for is a jump and not a step. */
const CATCH_UP_IDLE_MS = 300;
/** How far, ms of media time, the clock goes on from one ask to the next; also how far behind it a decoder goes through every frame rather than to a later key frame. */
export const CATCH_UP_MS = 2000;
/** How many of the player's last asks are remembered (see `VideoView.noteAsked`). */
const ASKS = 4;

/** What a view needs of its video. */
export interface ViewedVideo {
  /** The decoded frames kept, by their place in presentation order. */
  readonly frames: ReadonlyMap<number, Texture>;
  readonly lastFrame: number;
  /** Whether it is loaded and can be decoded. */
  readonly ready: boolean;
  /** How many frames a decode hands over, from the one asked for. */
  readonly ahead: number;
  /** How few decoded frames ahead of the clock make the player ask for more. */
  readonly reserve: number;
  /** Whether the memory holds the frames after the one asked for; else every few frames are shown. */
  readonly keepsRuns: boolean;
  /** `CATCH_UP_MS` in frames. */
  readonly catchUpRange: number;
  /** Whether the player may decode frames the clock has yet to come to. */
  readonly prefetches: boolean;
  /** Whether `view` takes turns on its decoder with another. */
  takesTurns(view: VideoView): boolean;
  touch(index: number): void;
  keyFrameBefore(index: number): Promise<number>;
  /** Runs `job` with a decoder when it is the view's turn to have one. */
  turn<T>(view: VideoView, job: (lane: DecoderLane) => Promise<T>): Promise<T>;
  /** Decodes frame `index` and up to `keep` in all, in a turn, unless the view has it already. */
  decodeOn(
    lane: DecoderLane,
    view: VideoView,
    index: number,
    keep: number,
    signal: AbortSignal,
  ): Promise<unknown>;
  changed(): void;
}

export class VideoView {
  /** The decoder it uses; one closed since is replaced when a decode is asked for. */
  lane: DecoderLane | null = null;
  private readonly video: ViewedVideo;
  /** The frame the player wants next while a decode runs (only the latest is kept). */
  private wanted: number | null = null;
  /** The decode asked for, which `began` when its turn came. */
  private running: { target: number; began: boolean; readonly stop: AbortController } | null = null;
  private shownIndex: number | null;
  /** The latest frame the player's decodes reached (a step's last, or the one asked for); null after an exact decode or a move of the clock. */
  private head: number | null = null;
  private reached: Reached = 'asked';
  private step = MIN_STEP;
  /** When `head` was reached (`performance.now`). */
  private headAt = 0;
  /** When each frame decoded for it was handed over (a count): the latest one not past the clock is shown. */
  private readonly handedAt = new Map<number, number>();
  private handed = 0;
  private readonly asks: number[] = [];
  /** The frames handed over since the clock came to its frame: one the budget let go is not asked for again. */
  private readonly given = new Set<number>();
  /** Whether the frame shown is of where the clock was before it was moved. */
  private held = false;
  /** Where the clock was moved to last, and how many frames had been handed over then (a new object at each move). */
  private move = { floor: 0, since: 0 };
  private closed = false;

  constructor(video: ViewedVideo, shown: number | null = null) {
    this.video = video;
    this.shownIndex = shown;
  }

  /** The frame it showed last; null before any. */
  get shown(): number | null {
    return this.shownIndex;
  }

  get shownTexture(): Texture | null {
    return this.shownIndex === null ? null : (this.video.frames.get(this.shownIndex) ?? null);
  }

  /** A view for a clip that showed what this one does and now goes its own way. */
  split(): VideoView {
    return new VideoView(this.video, this.shownIndex);
  }

  /**
   * Whether frame `index` is kept and was decoded for it. Those decoded for another clip do not
   * count while it has a decoder of its own, which would fall behind by all of them.
   */
  has(index: number): boolean {
    const { video } = this;
    return video.frames.has(index) && (this.handedAt.has(index) || video.takesTurns(this));
  }

  /** A frame decoded for it was handed over: counted then, not when its texture is made, which varies. */
  handedOver(index: number): void {
    this.handedAt.set(index, ++this.handed);
    this.given.add(index);
  }

  forget(index: number): void {
    this.handedAt.delete(index);
  }

  /** The frame its clock is at; null before any. */
  get clock(): number | null {
    return this.asks.at(-1) ?? null;
  }

  /** Whether the clock, going on, comes to frame `index` within `reach` frames. */
  comesTo(index: number, reach: number): boolean {
    const at = this.clock;
    return at !== null && index >= at && index <= at + reach;
  }

  /**
   * What to draw with the clock at frame `index`: that frame once decoded; until then the latest
   * decoded before it, so that a decode that runs behind the clock shows the video going on, late.
   * Null while nothing can be drawn.
   */
  textureAt(index: number): Texture | null {
    this.noteAsked(index);
    const { video } = this;
    const frame = video.frames.get(index);
    if (frame !== undefined) {
      video.touch(index);
      this.shownIndex = index;
      this.held = false;
      this.prefetch(index);
      return frame;
    }
    if (video.ready && !this.given.has(index)) this.want(index);
    const next = decodedToShow(
      { shown: this.shownIndex, held: this.held, ...this.move },
      index,
      this.keptFrames(),
    );
    if (next !== null) {
      this.shownIndex = next;
      this.held = false;
    }
    return this.shownTexture;
  }

  private *keptFrames(): Iterable<[frame: number, handed: number]> {
    for (const entry of this.handedAt) if (this.video.frames.has(entry[0])) yield entry;
  }

  private noteAsked(index: number): void {
    const range = this.video.catchUpRange;
    const last = this.asks.at(-1);
    const moved = last === undefined || !goesOn(last, index, range);
    if (index !== last) this.given.clear();
    // The playback view does not say which clip asks: two that show the file at once ask in turn,
    // and if each stopped the other's decode at every frame drawn, neither would ever be shown.
    const inTurn = this.asks.some((asked) => goesOn(asked, index, range));
    this.asks.push(index);
    if (this.asks.length > ASKS) this.asks.shift();
    if (!moved) return;
    this.held = true;
    this.move = { floor: index, since: this.handed };
    this.head = null;
    this.step = MIN_STEP;
    if (!inTurn) this.supersede(index);
  }

  /** Frame `index` is wanted now: stops the decode towards a place the clock has left. */
  supersede(index: number): void {
    this.wanted = null;
    const { running } = this;
    if (running === null || goesOn(running.target, index, this.video.catchUpRange)) return;
    if (running.began) running.stop.abort();
    else running.target = index;
  }

  /** Another decode moved its decoder: how far that is from the clock says nothing about being behind. */
  lostHead(): void {
    this.head = null;
  }

  /**
   * Playing forward, asks for the frames after the decoded ones while a few are still ahead of
   * `index`, so that they come out before the clock reaches them.
   */
  private prefetch(index: number): void {
    const { video } = this;
    if (!video.prefetches || this.wanted !== null) return;
    let last = index - 1;
    while (this.has(last + 1)) last++;
    if (last - index >= video.reserve || last + 1 > video.lastFrame) return;
    if (this.given.has(last + 1)) return;
    this.want(last + 1);
  }

  /** Starts decoding `index` for the player, or after the decode that runs. */
  private want(index: number): void {
    this.wanted = index;
    if (this.running === null) this.decodeWanted();
  }

  private decodeWanted(): void {
    const target = this.wanted;
    this.wanted = null;
    this.running = null;
    if (target === null || this.closed || !this.video.ready) return;
    const stop = new AbortController();
    const running = { target, began: false, stop };
    this.running = running;
    this.video
      .turn(this, async (lane) => {
        stop.signal.throwIfAborted();
        // The clock went on while the decoder worked for another view.
        if (this.wanted !== null && this.video.takesTurns(this)) {
          running.target = this.wanted;
          this.wanted = null;
        }
        running.began = true;
        return this.decodeToward(lane, running.target, stop.signal);
      })
      .then(
        (decoded) => {
          // A turn with nothing left to do changes nothing: each redraw would ask for another.
          if (decoded || this.shownIndex !== this.clock) this.video.changed();
          this.decodeWanted();
        },
        () => {
          if (stop.signal.aborted) {
            this.decodeWanted();
            return;
          }
          this.video.changed();
          this.running = null;
        },
      );
  }

  /**
   * Decodes for the player towards the clock's frame, `target`: a decoder that is behind the clock
   * goes on in steps (`nextDecode`), or from a later key frame when it is far behind. Resolves to
   * whether there was a frame to decode.
   */
  private async decodeToward(
    lane: DecoderLane,
    target: number,
    signal: AbortSignal,
  ): Promise<boolean> {
    const { video, move } = this;
    if (!lane.isWhereLeft(this)) this.head = null;
    const { head } = this;
    let index = target;
    let reached: Reached = 'asked';
    // Only while the player keeps asking: a frame asked for after a pause is a jump.
    const began = performance.now();
    if (head !== null && began - this.headAt < CATCH_UP_IDLE_MS) {
      const range = video.catchUpRange;
      const lead = Math.ceil((range * STEP_MS) / CATCH_UP_MS);
      const next = nextDecode(
        { head, reached: this.reached, step: this.step },
        target,
        lead,
        video.lastFrame,
        video.keepsRuns,
      );
      if (next === null) return false;
      ({ index, reached } = next);
      if (target - head > range) index = Math.max(index, await video.keyFrameBefore(target));
    }
    const keep = reached === 'step' || !video.keepsRuns ? 1 : video.ahead;
    const missing = !this.has(index);
    await video.decodeOn(lane, this, index, keep, signal);
    if (reached === 'step') this.step = stepAfter(this.step, performance.now() - began);
    this.reached = reached;
    // The clock was moved meanwhile: how far this is from it says nothing about being behind.
    this.head = this.move === move ? index : null;
    this.headAt = performance.now();
    return missing;
  }

  close(): void {
    this.closed = true;
    this.wanted = null;
    this.running?.stop.abort();
  }
}
