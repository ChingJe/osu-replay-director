/**
 * The updates a game client makes while it plays recorded frames (a
 * replay's, or Auto's), as frames for the engine.
 *
 * Lazer's replay playback is ported from osu!lazer's `FrameStabilityContainer`
 * (`applyFrameStability`), `FramedReplayInputHandler.SetFrameFromTime` and
 * `OsuFramedReplayInputHandler.CollectReplayInputs`, with the interpolation
 * of osu!framework's `Interpolation.ValueAt` for vectors (MIT licence,
 * Copyright (c) ppy Pty Ltd <contact@ppy.sh>).
 */

import type { FrameUpdates } from '../rules/types.ts';
import type { Vec2 } from '../types.ts';
import type { GameFrame } from './types.ts';

/** Lazer's `sixty_frame_time`: the most its clock moves in one update when it has to catch up. */
const SIXTY_FRAME_TIME = 1000 / 60;
/**
 * A clock step longer than this (lazer: `sixty_frame_time * 1.2f`, the
 * single-precision 1.2) is cut to `SIXTY_FRAME_TIME`, and the rest is
 * caught up in further updates.
 */
const MAX_UNCUT_STEP = SIXTY_FRAME_TIME * Math.fround(1.2);

/**
 * Where the cursor is at `time` between frames at `startTime` (at `start`)
 * and `endTime` (at `end`): linear, in single precision as lazer works it out.
 */
function interpolate(
  time: number,
  start: Readonly<Vec2>,
  end: Readonly<Vec2>,
  startTime: number,
  endTime: number,
): Vec2 {
  const current = Math.fround(time - startTime);
  const duration = Math.fround(endTime - startTime);
  if (duration === 0 || current === 0) return { x: start.x, y: start.y };
  const t = Math.fround(current / duration);
  return {
    x: Math.fround(start.x + Math.fround(t * Math.fround(end.x - start.x))),
    y: Math.fround(start.y + Math.fround(t * Math.fround(end.y - start.y))),
  };
}

/** The frames a game plays, one at a time, with the time of the next one known in advance. */
export interface FrameIterator extends Iterator<GameFrame> {
  /** The time of the frame `next` returns, or null when none is left. */
  peekTime(): number | null;
  /** The iterator itself, so that the rest of the frames can be played with `for … of`. */
  [Symbol.iterator](): FrameIterator;
}

/** Frames that can be played any number of times, each time from the start. */
export interface FrameSequence extends Iterable<GameFrame> {
  [Symbol.iterator](): FrameIterator;
}

/**
 * The frames the engine plays for `frames` when the game updates as
 * `updates` says (see `FrameUpdates`), made one at a time as they are
 * played, so that the updates between frames (hundreds of thousands for
 * a long lazer replay) are never all held at once. With `'frames'`,
 * `frames` themselves.
 *
 * With `'display'`, lazer's playback: its clock is offered the display's
 * times, `interval` apart from time 0 (where lazer's display updates fall
 * relative to the beatmap is not recorded). An update never passes a frame:
 * a time at or beyond the next frame stops at that frame, and the next
 * offered time goes on from there. A time more than 20 ms ahead of the
 * clock (lazer's frame stability) moves it by a sixtieth of a second only,
 * and the rest follows in further updates. Every update strictly between
 * two frames becomes a frame of its own (`GameFrame.betweenFrames`), with
 * the cursor interpolated linearly between the two frames and the keys of
 * the earlier one. There are none before the first frame, after the last,
 * or between frames at the same time.
 *
 * Lazer can also hold back updates between frames while keys are held
 * (its `FrameAccuratePlayback`), but the game never turns that on, so
 * nothing here does either.
 */
export function framesWithUpdates(
  frames: readonly GameFrame[],
  updates: FrameUpdates,
): FrameSequence {
  const interval = updates.kind === 'display' ? updates.interval : null;
  if (interval !== null && (!(interval > 0) || !Number.isFinite(interval))) {
    throw new RangeError(
      `The time between updates must be a positive number of beatmap milliseconds, not ${interval}.`,
    );
  }
  return { [Symbol.iterator]: () => new UpdateIterator(frames, interval) };
}

class UpdateIterator implements FrameIterator {
  /** The next recorded frame. */
  private index = 0;
  /** The cursor of the last recorded frame played that had one. */
  private cursor: Readonly<Vec2> | null = null;
  /** The clock: the time of the last frame or update played. */
  private now = Number.NEGATIVE_INFINITY;
  /** The index of the next display time to offer, once an update of the current gap is made. */
  private display: number | null = null;
  /** The frame `next` returns, once worked out. */
  private pending: GameFrame | null = null;

  private readonly frames: readonly GameFrame[];
  /** Beatmap milliseconds between display updates; null to play the frames only. */
  private readonly interval: number | null;

  constructor(frames: readonly GameFrame[], interval: number | null) {
    this.frames = frames;
    this.interval = interval;
  }

  peekTime(): number | null {
    this.pending ??= this.advance();
    return this.pending?.time ?? null;
  }

  next(): IteratorResult<GameFrame> {
    const frame = this.pending ?? this.advance();
    this.pending = null;
    return frame === null ? { done: true, value: undefined } : { done: false, value: frame };
  }

  [Symbol.iterator](): FrameIterator {
    return this;
  }

  /** The next frame or update, or null when none is left. */
  private advance(): GameFrame | null {
    const { frames, interval } = this;
    const frame = frames[this.index];
    if (frame === undefined) return null;
    const before = frames[this.index - 1];
    // None between frames at one time, nor next to a time that is not a
    // number (whose updates would never reach it).
    if (interval !== null && before !== undefined && frame.time > before.time) {
      const update = this.updateBefore(frame, before, interval);
      if (update !== null) return update;
    }
    this.index++;
    this.now = frame.time;
    this.display = null;
    if (frame.position) this.cursor = frame.position;
    return frame;
  }

  /** The next update strictly between `before` and `frame`, or null when the clock reaches `frame`. */
  private updateBefore(frame: GameFrame, before: GameFrame, interval: number): GameFrame | null {
    const { now } = this;
    if (this.display === null) {
      // The first display time after the clock.
      let display = Math.floor(now / interval) + 1;
      while (display * interval <= now) display++;
      this.display = display;
    }
    const offered = this.display * interval;
    const cut = offered - now > MAX_UNCUT_STEP;
    const time = cut ? now + SIXTY_FRAME_TIME : offered;
    if (time >= frame.time) return null;
    this.now = time;
    if (!cut) this.display++;
    const start = this.cursor;
    const end = frame.position ?? start;
    return {
      time,
      position: start && end ? interpolate(time, start, end, before.time, frame.time) : null,
      keys: before.keys,
      betweenFrames: true,
    };
  }
}
