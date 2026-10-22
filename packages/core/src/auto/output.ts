/**
 * What every Auto style writes into: the inputs it generates, each with the
 * keys that order inputs at equal times, and the settings the styles share.
 */

import type { GameInput } from '../game/types.ts';
import type { Point } from '../math.ts';
import type { ProcessedBeatmap } from '../objects/types.ts';

/** An input with its sort keys. */
export interface Keyed {
  input: GameInput;
  /** Inputs at equal times are ordered by object, then in generation order. */
  objectIndex: number;
  order: number;
}

export const byTime = (a: Keyed, b: Keyed): number =>
  a.input.time - b.input.time || a.objectIndex - b.objectIndex || a.order - b.order;

/** Collects inputs with their sort keys. */
export class Output {
  readonly entries: Keyed[] = [];
  private order = 0;

  add(objectIndex: number, input: GameInput): Keyed {
    const entry = { input, objectIndex, order: this.order++ };
    this.entries.push(entry);
    return entry;
  }

  move(objectIndex: number, time: number, position: Point): Keyed {
    return this.add(objectIndex, { type: 'move', time, x: position.x, y: position.y });
  }

  sorted(): GameInput[] {
    return this.entries.sort(byTime).map((entry) => entry.input);
  }
}

/** What a style plays with. */
export interface StyleContext {
  readonly beatmap: ProcessedBeatmap;
  readonly interval: number;
  readonly travel: boolean;
  readonly output: Output;
  /** Beatmap milliseconds per real millisecond (DT). */
  readonly clockRate: number;
}
