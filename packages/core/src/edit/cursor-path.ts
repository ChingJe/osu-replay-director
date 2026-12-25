import type { GameFrame } from '../game/types.ts';
import { clamp, partitionPoint } from '../math.ts';
import { PLAYFIELD_HEIGHT, PLAYFIELD_WIDTH } from '../objects/playfield.ts';

/** The cursor of a play, kept small enough to read at every frame of a video. */
export interface CursorPath {
  /** Beatmap ms, never falling. */
  readonly times: Float64Array;
  /** From the playfield's middle: -1 at its left edge, 1 at its right, held there outside it. */
  readonly xs: Float32Array;
  /** The same from top (-1) to bottom (1). */
  readonly ys: Float32Array;
}

const share = (position: number, size: number): number => clamp((position * 2) / size - 1, -1, 1);

export function cursorPathOf(frames: readonly GameFrame[]): CursorPath {
  const times = new Float64Array(frames.length);
  const xs = new Float32Array(frames.length);
  const ys = new Float32Array(frames.length);
  let kept = 0;
  let last = Number.NEGATIVE_INFINITY;
  for (const { time, position } of frames) {
    if (position === null || !Number.isFinite(position.x) || !Number.isFinite(position.y)) continue;
    if (!(time >= last)) continue;
    last = time;
    times[kept] = time;
    xs[kept] = share(position.x, PLAYFIELD_WIDTH);
    ys[kept] = share(position.y, PLAYFIELD_HEIGHT);
    kept += 1;
  }
  return { times: times.slice(0, kept), xs: xs.slice(0, kept), ys: ys.slice(0, kept) };
}

/** The cursor at beatmap `time`, held at the path's ends; null for a path with no frame. */
export function cursorAt(path: CursorPath, time: number): { x: number; y: number } | null {
  const { times, xs, ys } = path;
  if (times.length === 0) return null;
  const next = partitionPoint(times.length, (i) => times[i]! <= time);
  const after = Math.min(next, times.length - 1);
  const before = Math.max(next - 1, 0);
  const span = times[after]! - times[before]!;
  const part = span > 0 ? clamp((time - times[before]!) / span, 0, 1) : 0;
  return {
    x: xs[before]! + (xs[after]! - xs[before]!) * part,
    y: ys[before]! + (ys[after]! - ys[before]!) * part,
  };
}
