/**
 * Where stable's slider ball is, for tracking.
 *
 * Stable moves the ball along the path's straight pieces, giving each piece
 * whole-millisecond start and end times: it adds up the pieces' durations
 * (length over velocity) from the slider's start through every span, and
 * truncates each piece's start and end. Within a piece the ball moves
 * linearly between those times. The ball is therefore up to a millisecond
 * ahead of the exact position, which matters for a cursor at the edge of the
 * follow circle; replays bear this out. Stable's pieces of a perfect circle
 * are its own (see `arcVertices`); other curves use the path's.
 */

import type { CircularArc } from '../../objects/path-approximator.ts';
import { pathPositionAt } from '../../objects/slider-path.ts';
import type { Slider } from '../../objects/types.ts';
import type { Vec2 } from '../../types.ts';
import { partitionPoint } from '../../math.ts';

/** A straight piece of the ball's way, with whole-millisecond times. */
interface Piece {
  readonly start: number;
  readonly end: number;
  readonly from: Readonly<Vec2>;
  readonly to: Readonly<Vec2>;
}

/**
 * Stable draws a perfect-circle slider as chords of about 8 px: as many as
 * `trunc(arc length × 0.125)` (at least one), at equal angles.
 */
const ARC_CHORDS_PER_PIXEL = 0.125;

/** Stable's chords of a circular arc, from its start along `length` of them, relative to the head. */
function arcVertices(arc: CircularArc, length: number): Vec2[] {
  const chords = Math.max(1, Math.trunc(arc.radius * arc.thetaRange * ARC_CHORDS_PER_PIXEL));
  const at = (k: number): Vec2 => {
    const angle = arc.thetaStart + arc.direction * arc.thetaRange * (k / chords);
    return {
      x: arc.centre.x + arc.radius * Math.cos(angle),
      y: arc.centre.y + arc.radius * Math.sin(angle),
    };
  };
  const result: Vec2[] = [at(0)];
  let travelled = 0;
  for (let k = 1; k <= chords; k++) {
    const from = result.at(-1)!;
    const to = at(k);
    const chord = Math.hypot(to.x - from.x, to.y - from.y);
    // The last chord is cut at the slider's length, or stretched to it.
    if (travelled + chord >= length || k === chords) {
      const w = chord > 0 ? (length - travelled) / chord : 0;
      result.push({ x: from.x + (to.x - from.x) * w, y: from.y + (to.y - from.y) * w });
      return result;
    }
    travelled += chord;
    result.push(to);
  }
  return result;
}

/**
 * The path's vertices up to its (possibly trimmed) length, relative to the
 * head: stable's chords for a perfect circle, the path's own otherwise.
 */
function vertices(slider: Slider): Vec2[] {
  const { path } = slider;
  if (path.arc) return arcVertices(path.arc, path.length);
  const result: Vec2[] = [];
  for (let i = 0; i < path.points.length; i++) {
    if (path.cumulativeLength[i]! >= path.length) break;
    result.push(path.points[i]!);
  }
  result.push(pathPositionAt(path, 1));
  return result;
}

function piecesOf(slider: Slider): Piece[] {
  const points = vertices(slider);
  const { x, y } = slider.stackedPosition;
  const at = (point: Vec2): Vec2 => ({ x: x + point.x, y: y + point.y });
  const pieces: Piece[] = [];
  let time = slider.time;
  for (let span = 0; span < slider.slides; span++) {
    const reversed = span % 2 === 1;
    for (let k = 0; k < points.length - 1; k++) {
      const i = reversed ? points.length - 1 - k : k;
      const j = reversed ? i - 1 : i + 1;
      const from = points[i]!;
      const to = points[j]!;
      const length = Math.fround(Math.hypot(to.x - from.x, to.y - from.y));
      const end = time + length / slider.velocity;
      pieces.push({ start: Math.trunc(time), end: Math.trunc(end), from: at(from), to: at(to) });
      time = end;
    }
  }
  return pieces;
}

const PIECES = new WeakMap<Slider, Piece[]>();

/** Stable's ball position of `slider` at `time` (stacked). */
export function stableBallPosition(slider: Slider, time: number): Vec2 {
  let pieces = PIECES.get(slider);
  if (!pieces) {
    pieces = piecesOf(slider);
    PIECES.set(slider, pieces);
  }
  if (pieces.length === 0) return { ...slider.stackedPosition };
  // The last piece that has started.
  if (time < pieces[0]!.start) return { ...pieces[0]!.from };
  // Not below 0, which is where a NaN time (before nothing) is read.
  const first = partitionPoint(pieces.length, (index) => pieces[index]!.start <= time) - 1;
  const piece = pieces[Math.max(0, first)]!;
  if (time >= piece.end) return { ...piece.to };
  const w = (time - piece.start) / (piece.end - piece.start);
  return {
    x: piece.from.x + (piece.to.x - piece.from.x) * w,
    y: piece.from.y + (piece.to.y - piece.from.y) * w,
  };
}
