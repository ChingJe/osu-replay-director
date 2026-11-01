/**
 * The similarity a video group's adjustment applies about its pivot: scale by `scale`, turn
 * clockwise by `degrees` (on a screen whose y runs down, a turn by θ takes (x, y) to
 * (x cos θ − y sin θ, x sin θ + y cos θ)), then move by the group's position:
 * `point → pivot + position + scale × R(θ) × (point − pivot)`.
 */

import type { Vec2 } from '../edit-timeline.ts';

/** A scale and a turn: the linear part of a group's similarity. */
export interface Turn {
  scale: number;
  cos: number;
  sin: number;
}

export function turnOf(scale: number, degrees: number): Turn {
  const radians = (degrees * Math.PI) / 180;
  return { scale, cos: Math.cos(radians), sin: Math.sin(radians) };
}

/** Whether the turn changes nothing (a scale of 1 and an angle of 0 in the group's values). */
export function isIdentityTurn(scale: number, degrees: number): boolean {
  return scale === 1 && degrees === 0;
}

/** `scale × R(θ) × v`. */
export function applyTurn(turn: Turn, v: Readonly<Vec2>): Vec2 {
  return [
    turn.scale * (turn.cos * v[0] - turn.sin * v[1]),
    turn.scale * (turn.sin * v[0] + turn.cos * v[1]),
  ];
}

/** The inverse of {@link applyTurn}: `R(−θ) × v / scale`. */
export function undoTurn(turn: Turn, v: Readonly<Vec2>): Vec2 {
  return [
    (turn.cos * v[0] + turn.sin * v[1]) / turn.scale,
    (turn.cos * v[1] - turn.sin * v[0]) / turn.scale,
  ];
}

/** `v − turn × v`: what `(I − scale × R(θ)) × v` is. */
export function lessTurned(turn: Turn, v: Readonly<Vec2>): Vec2 {
  const turned = applyTurn(turn, v);
  return [v[0] - turned[0], v[1] - turned[1]];
}
