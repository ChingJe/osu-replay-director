/** Where the player's cursor is and which click sources are held. */

import type { InputSource, Vec2 } from '../types.ts';

export class PlayerInput {
  readonly cursor: Vec2;
  /** Number of frames applied so far (see `TrackingSample.frame`). */
  frame = 0;
  private readonly held = new Set<InputSource>();
  /** `held` in the order the sources went down, rebuilt only when it changes. */
  private heldList: readonly InputSource[] = [];

  constructor(cursor: Readonly<Vec2>) {
    this.cursor = { x: cursor.x, y: cursor.y };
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

  press(source: InputSource): void {
    this.held.add(source);
    this.heldList = [...this.held];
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
