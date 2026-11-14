/**
 * The arithmetic of dragging a number field sideways, as video editors do (the field under the
 * pointer is a left-right arrow, and moving the mouse with the button down changes the value).
 * Pure, with no DOM: `number-scrub.ts` is the DOM side and feeds it the pointer's events.
 *
 * The value must not jump when a drag starts:
 * - the first {@link DRAG_THRESHOLD} pixels of a press do not count (a press that moves less than
 *   that is a click, and the field is typed in); counting starts at the point where the pointer
 *   crossed it;
 * - once the pointer is locked (so that it cannot reach the edge of the screen) the browser
 *   reports a large, false `movementX` for the first events, which are dropped;
 * - a single move of more than {@link MAX_JUMP} pixels is taken for a glitch and dropped.
 */

/** How far (CSS pixels) the pointer moves before a press becomes a drag. */
export const DRAG_THRESHOLD = 3;
/** Moves reported right after the pointer was locked that are not counted. */
export const LOCK_SKIPPED_MOVES = 2;
/** The largest move of one event that counts, pixels. */
export const MAX_JUMP = 120;

/** The modifier keys held. */
export interface DragKeys {
  readonly shift: boolean;
  readonly alt: boolean;
  readonly ctrl: boolean;
}

/** What the drag needs of a pointer event. */
export interface DragMove extends DragKeys {
  readonly clientX: number;
  /** The move since the last event, as the browser reports it (the only move while locked). */
  readonly movementX: number;
}

/** What a drag changes: Shift makes a pixel ten times as much, Alt or Ctrl a tenth as much. */
export function dragMultiplier(keys: DragKeys): number {
  let factor = 1;
  if (keys.shift) factor *= 10;
  if (keys.alt || keys.ctrl) factor *= 0.1;
  return factor;
}

export interface NumberDragConfig {
  /** The value when the press began. */
  readonly start: number;
  /** How much a pixel changes the value (before the modifier keys). */
  readonly perPixel: number;
  /**
   * What a pixel changes while Shift, or Ctrl (which wins), is held, in place of the usual
   * tenfold and tenth: a time field steps by seconds and minutes, say.
   */
  readonly stepWith?: { readonly shift?: number; readonly ctrl?: number };
  readonly min?: number;
  readonly max?: number;
  /** Where the pointer went down. */
  readonly clientX: number;
}

export class NumberDrag {
  private readonly config: NumberDragConfig;
  /** The value before it is rounded by the caller, kept within the limits. */
  private raw: number;
  private began = false;
  private locked = false;
  private skip = 0;
  /** The pointer's x at the last event that counted; null until one is seen. */
  private lastX: number | null;

  constructor(config: NumberDragConfig) {
    this.config = config;
    this.raw = config.start;
    this.lastX = config.clientX;
  }

  /** The change of one pixel with the keys held. */
  private stepOf(keys: DragKeys, perPixel: number): number {
    const { stepWith } = this.config;
    if (keys.ctrl && stepWith?.ctrl !== undefined) return stepWith.ctrl;
    if (keys.shift && !keys.ctrl && stepWith?.shift !== undefined) return stepWith.shift;
    return perPixel * dragMultiplier(keys);
  }

  /** Whether the press moved far enough to be a drag (and not a click). */
  get dragging(): boolean {
    return this.began;
  }

  /** The pointer is locked now: its moves are the events' `movementX` from here on. */
  lock(): void {
    this.locked = true;
    this.skip = LOCK_SKIPPED_MOVES;
  }

  /** The pointer is free again: its moves are the differences of `clientX` once more. */
  unlock(): void {
    this.locked = false;
    this.lastX = null;
  }

  /**
   * The value after the pointer moved; null while the press is not a drag yet and for an event
   * that does not count. The first value of a drag is the starting one.
   */
  move(event: DragMove): number | null {
    if (!this.began) {
      if (this.lastX === null || Math.abs(event.clientX - this.lastX) < DRAG_THRESHOLD) return null;
      this.began = true;
      this.lastX = event.clientX;
      return this.raw;
    }
    let delta: number;
    if (this.locked) {
      if (this.skip > 0) {
        this.skip--;
        return null;
      }
      delta = event.movementX;
    } else {
      const last = this.lastX;
      this.lastX = event.clientX;
      if (last === null) return null;
      delta = event.clientX - last;
    }
    if (delta === 0 || Math.abs(delta) > MAX_JUMP) return null;
    const { min = -Infinity, max = Infinity, perPixel } = this.config;
    this.raw = Math.min(max, Math.max(min, this.raw + delta * this.stepOf(event, perPixel)));
    return this.raw;
  }
}
