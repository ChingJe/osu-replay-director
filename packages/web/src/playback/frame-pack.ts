/**
 * Frames packed into one typed array, to pass them between threads without
 * copying (a long map has hundreds of thousands of frames, which a structured
 * clone would copy object by object).
 */

import type { GameFrame, InputSource } from '@ord/core';

/** Numbers per frame: time, x, y (NaN without a position) and the index of its keys. */
const STRIDE = 4;

export interface PackedFrames {
  readonly data: Float64Array;
  /** The distinct sets of held keys; frames refer to them by index. */
  readonly keys: readonly (readonly InputSource[])[];
}

export function packFrames(frames: readonly GameFrame[]): PackedFrames {
  const data = new Float64Array(frames.length * STRIDE);
  const keys: (readonly InputSource[])[] = [];
  const indexOf = new Map<string, number>();
  frames.forEach((frame, k) => {
    const name = JSON.stringify(frame.keys);
    let index = indexOf.get(name);
    if (index === undefined) {
      index = keys.length;
      keys.push(frame.keys);
      indexOf.set(name, index);
    }
    data[k * STRIDE] = frame.time;
    data[k * STRIDE + 1] = frame.position ? frame.position.x : Number.NaN;
    data[k * STRIDE + 2] = frame.position ? frame.position.y : Number.NaN;
    data[k * STRIDE + 3] = index;
  });
  return { data, keys };
}

export function unpackFrames(packed: PackedFrames): GameFrame[] {
  const { data, keys } = packed;
  const frames: GameFrame[] = [];
  for (let k = 0; k < data.length; k += STRIDE) {
    const x = data[k + 1]!;
    frames.push({
      time: data[k]!,
      // A frame's own position is never NaN: NaN marks a frame without one.
      position: Number.isNaN(x) ? null : { x, y: data[k + 2]! },
      keys: keys[data[k + 3]!]!,
    });
  }
  return frames;
}
