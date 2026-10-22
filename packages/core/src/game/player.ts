/** Where the player's cursor is and which click sources are held. */

import type { InputSource, Vec2 } from '../types.ts';

export class PlayerInput {
  readonly cursor: Vec2;
  /** Number of frames applied so far (see `TrackingSample.frame`). */
  frame = 0;
  /** The sources that went down at the current frame, in order (see `TrackingSample.pressed`). */
  pressed: InputSource[] = [];
  /** See `TrackingSample.heldBefore`. */
  heldBefore: readonly (readonly InputSource[])[] = [];
  private readonly held = new Set<InputSource>();
  /** `held` in the order the sources went down, rebuilt only when it changes. */
  private heldList: readonly InputSource[] = [];
  /** `heldList` when the current frame began. */
  private heldAtFrameStart: readonly InputSource[] = [];
  /** The click sources held when the current frame began (see `TrackingSample.previousKeys`). */
  keysBeforeFrame: readonly InputSource[] = [];

  constructor(cursor: Readonly<Vec2>) {
    this.cursor = { x: cursor.x, y: cursor.y };
    this.previousCursor = { x: cursor.x, y: cursor.y };
  }

  /** The held click sources, in the order they went down. */
  get keys(): readonly InputSource[] {
    return this.heldList;
  }

  /** Whether any click source is held. */
  get anyHeld(): boolean {
    return this.held.size > 0;
  }

  isHeld(source: InputSource): boolean {
    return this.held.has(source);
  }

  /** Time of the current frame; null before the first. */
  frameTime: number | null = null;
  /** Time of the frame before the current one; null when there is none. */
  previousFrameTime: number | null = null;
  /** Where the cursor was when the current frame began. */
  readonly previousCursor: Vec2;

  /**
   * The current frame is one of the game's updates between recorded frames
   * (see `GameFrame.betweenFrames`).
   */
  betweenFrames = false;

  /**
   * A new frame begins at `time` (`betweenFrames`: an update between
   * recorded frames): nothing has gone down at it yet.
   */
  beginFrame(time: number, betweenFrames = false): void {
    this.frame++;
    this.betweenFrames = betweenFrames;
    this.previousFrameTime = this.frameTime;
    this.frameTime = time;
    this.previousCursor.x = this.cursor.x;
    this.previousCursor.y = this.cursor.y;
    this.pressed = [];
    this.heldAtFrameStart = this.heldList;
    this.keysBeforeFrame = this.heldList;
  }

  /**
   * The frame's key changes are done: when the set of held sources differs
   * from the one the frame began with, that one becomes the most recent of
   * `heldBefore`.
   */
  commitKeys(): void {
    const before = this.heldAtFrameStart;
    const after = this.heldList;
    if (before.length === after.length && before.every((source) => this.held.has(source))) return;
    this.heldBefore = [before, ...this.heldBefore.slice(0, 1)];
    this.heldAtFrameStart = after;
  }

  press(source: InputSource): void {
    this.held.add(source);
    this.heldList = [...this.held];
    this.pressed.push(source);
  }

  release(source: InputSource): void {
    this.held.delete(source);
    this.heldList = [...this.held];
  }

  moveTo(x: number, y: number): void {
    this.cursor.x = x;
    this.cursor.y = y;
  }
}
