/** How much of every pixel a shape covers: 16 lines a pixel, exact along each. */

import type { Point } from './points.ts';

const LINES = 16;

export interface Area {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface Coverage extends Area {
  readonly covered: Float32Array;
}

/** The pixels inside `within` that `rings` lie on, and `margin` more on every side. */
export function areaOf(
  rings: readonly (readonly Point[])[],
  within: Area,
  margin = 0,
): Area | null {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const ring of rings) {
    for (const [x, y] of ring) {
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  left = Math.max(within.left, Math.floor(left) - margin);
  top = Math.max(within.top, Math.floor(top) - margin);
  right = Math.min(within.left + within.width, Math.ceil(right) + 1 + margin);
  bottom = Math.min(within.top + within.height, Math.ceil(bottom) + 1 + margin);
  return right <= left || bottom <= top
    ? null
    : { left, top, width: right - left, height: bottom - top };
}

interface Crossing {
  readonly x: number;
  /** 1 where the ring goes down across the line, -1 where it goes up. */
  readonly way: 1 | -1;
}

function crossingsOf(rings: readonly (readonly Point[])[], area: Area): Crossing[][] {
  const lines = Array.from({ length: area.height * LINES }, (): Crossing[] => []);
  const lineAt = (y: number): number => Math.ceil((y - area.top) * LINES - 0.5);
  for (const ring of rings) {
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length]!;
      if (a[1] === b[1]) return;
      const way = a[1] < b[1] ? 1 : -1;
      const [upper, lower] = way === 1 ? [a, b] : [b, a];
      const slope = (lower[0] - upper[0]) / (lower[1] - upper[1]);
      const last = Math.min(lines.length, lineAt(lower[1]));
      for (let line = Math.max(0, lineAt(upper[1])); line < last; line++) {
        const y = (line + 0.5) / LINES + area.top;
        lines[line]!.push({ x: upper[0] + (y - upper[1]) * slope - area.left, way });
      }
    });
  }
  return lines;
}

function coverSpan(row: Float32Array, from: number, to: number): void {
  const [first, last] = [Math.floor(from), Math.min(row.length - 1, Math.floor(to))];
  const share = 1 / LINES;
  if (first === last) {
    row[first]! += (to - from) * share;
    return;
  }
  row[first]! += (first + 1 - from) * share;
  for (let x = first + 1; x < last; x++) row[x]! += share;
  row[last]! += (to - last) * share;
}

/** What `rings` cover inside `within`; null when that is nothing. */
export function coverageOf(rings: readonly (readonly Point[])[], within: Area): Coverage | null {
  const area = areaOf(rings, within);
  if (area === null) return null;
  const covered = new Float32Array(area.width * area.height);
  crossingsOf(rings, area).forEach((crossings, line) => {
    crossings.sort((a, b) => a.x - b.x);
    const start = Math.floor(line / LINES) * area.width;
    const row = covered.subarray(start, start + area.width);
    let turns = 0;
    for (let i = 0; i < crossings.length - 1; i++) {
      turns += crossings[i]!.way;
      const from = Math.max(0, crossings[i]!.x);
      const to = Math.min(area.width, crossings[i + 1]!.x);
      if (turns !== 0 && to > from) coverSpan(row, from, to);
    }
  });
  // A sum of sixteenths and of parts of a pixel can end a hair over or under the whole.
  for (let i = 0; i < covered.length; i++) if (covered[i]! > 0.9999) covered[i] = 1;
  return { ...area, covered };
}
