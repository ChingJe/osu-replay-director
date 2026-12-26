/** The desk of a character: a slab, a drawing tablet and two keys that go down while held. */

import type { StyleNode } from '../../types.ts';
import {
  AREA,
  DESK,
  KEYS,
  KEY_DOWN,
  KEY_UP,
  PEN_SPAN,
  TABLET,
  deskOutline,
  onEdge,
  project,
  slab,
  written,
} from './projection.ts';
import type { DeskRect, Point } from './projection.ts';
import { apart, contrast, lift, lip, shade } from './tones.ts';

const DESK_COLOURS = {
  desk: 'var(--desk)',
  tablet: 'var(--tablet)',
  keys: 'var(--keys)',
  pressed: 'var(--pressed)',
  pen: 'var(--pen)',
} as const;

const DESK_LIP = 1.5;

export const DESK_VARS = {
  area: `luma(var(--tablet)) > 0.3 ? mix(var(--tablet), #000000, 0.12) : mix(var(--tablet), #ffffff, 0.17)`,
  mark: lip(lip('var(--area)')),
} as const;
export const AREA_COLOUR = 'var(--area)';

function shape(id: string, points: readonly Point[], fill: string): StyleNode {
  return { type: 'polygon', id, points: written(points), fill };
}

function outlineOf(
  id: string,
  points: readonly Point[],
  colour: string,
  width: number,
  close = true,
): StyleNode {
  return {
    type: 'polygon',
    id,
    points: written(points),
    ...(close ? {} : { close: 'none' }),
    stroke: { width, colour, join: 'round', cap: 'round' },
  };
}

function slabNodes(
  id: string,
  rect: DeskRect,
  bottom: number,
  top: number,
  colour: string,
  rim: number,
): StyleNode[] {
  const parts = slab(rect, bottom, top);
  return [
    shape(`${id}-side`, parts.side, shade(colour, 0.42)),
    shape(`${id}-top`, parts.top, colour),
    outlineOf(`${id}-rim`, deskOutline(rect, top, rim / 2), lip(colour), rim * 2.6),
  ];
}

/** The shadow a thing standing on the desk casts to the front right, `d` mm long. */
function castShadow(id: string, rect: DeskRect, d: number): StyleNode {
  const moved = {
    ...rect,
    x0: rect.x0 + d * 0.5,
    x1: rect.x1 + d,
    t0: rect.t0 + d * 0.5,
    t1: rect.t1 + d * 0.9,
  };
  return shape(id, deskOutline(moved, 0), shade(DESK_COLOURS.desk, 0.3));
}

function cornerMarks(): StyleNode[] {
  const m = 9;
  const s = PEN_SPAN;
  const corners: readonly [number, number, number, number][] = [
    [s.x0, s.t0, 1, 1],
    [s.x1, s.t0, -1, 1],
    [s.x1, s.t1, -1, -1],
    [s.x0, s.t1, 1, -1],
  ];
  const mark = 'var(--mark)';
  return corners.map(([x, t, a, b], i) =>
    outlineOf(
      `corner-${i + 1}`,
      [
        project(x + a * m, t, TABLET.top),
        project(x, t, TABLET.top),
        project(x, t + b * m, TABLET.top),
      ],
      mark,
      4,
      false,
    ),
  );
}

function buttons(): StyleNode[] {
  const middle = (TABLET.t0 + TABLET.t1) / 2;
  return [0, 1, 2, 3].map((i) => {
    const t = middle - 36 + i * 18 + (i > 1 ? 4 : 0);
    const rect = { x0: TABLET.x0 + 7, x1: TABLET.x0 + 17, t0: t, t1: t + 14, r: 2.4 };
    return shape(`button-${i + 1}`, deskOutline(rect, TABLET.top), lip(DESK_COLOURS.tablet));
  });
}

function key(index: 1 | 2, pressed: boolean): StyleNode {
  const rect = index === 1 ? KEYS[0] : KEYS[1];
  const top = pressed ? KEY_DOWN : KEY_UP;
  const colour = pressed ? DESK_COLOURS.pressed : DESK_COLOURS.keys;
  const id = `key-${index}${pressed ? '-down' : ''}`;
  return {
    type: 'group',
    id,
    visible: pressed ? `k${index}.pressed == true` : `k${index}.pressed != true`,
    children: [
      castShadow(`${id}-shadow`, rect, pressed ? 2 : 6),
      ...slabNodes(id, rect, 0, top, colour, 1.2),
      shape(
        `${id}-dish`,
        deskOutline({ ...rect, r: 7 }, top, 4.5),
        lift(colour, pressed ? 0.24 : 0.3),
      ),
    ],
  };
}

export function deskNodes(): StyleNode[] {
  return [
    ...slabNodes('desk', DESK, DESK.bottom, 0, DESK_COLOURS.desk, DESK_LIP),
    castShadow('tablet-shadow', TABLET, 5),
    ...slabNodes('tablet', TABLET, 0, TABLET.top, DESK_COLOURS.tablet, 1.2),
    shape('area', deskOutline(AREA, TABLET.top), AREA_COLOUR),
    ...cornerMarks(),
    ...buttons(),
    key(1, false),
    key(1, true),
    key(2, false),
    key(2, true),
  ];
}

/** Where the pen's tip is drawn for the playfield point (`u`, `v`), 0 to 1 each: a straight map. */
export const PEN_PLANE = {
  origin: project(PEN_SPAN.x0, PEN_SPAN.t0, TABLET.top),
  across: [
    project(PEN_SPAN.x1, PEN_SPAN.t0, TABLET.top)[0] -
      project(PEN_SPAN.x0, PEN_SPAN.t0, TABLET.top)[0],
    project(PEN_SPAN.x1, PEN_SPAN.t0, TABLET.top)[1] -
      project(PEN_SPAN.x0, PEN_SPAN.t0, TABLET.top)[1],
  ],
  down: [
    project(PEN_SPAN.x0, PEN_SPAN.t1, TABLET.top)[0] -
      project(PEN_SPAN.x0, PEN_SPAN.t0, TABLET.top)[0],
    project(PEN_SPAN.x0, PEN_SPAN.t1, TABLET.top)[1] -
      project(PEN_SPAN.x0, PEN_SPAN.t0, TABLET.top)[1],
  ],
} as const;

export const keyTop = (index: 0 | 1, h: number): Point => {
  const k = KEYS[index];
  return project((k.x0 + k.x1) / 2, (k.t0 + k.t1) / 2, h);
};

/** The light line along the desk's back edge, in the frame of that edge, from `x0` to `x1`. */
export function backEdgeLine(id: string, x0: string, x1: string): StyleNode {
  const [, y] = onEdge(project(0, DESK_LIP / 2));
  return {
    type: 'polygon',
    id,
    points: [
      [x0, y],
      [x1, y],
    ],
    close: 'none',
    stroke: { width: DESK_LIP * 2.6, colour: lip(DESK_COLOURS.desk) },
  };
}

/** Three marks in front of the keys held, thick near the keys and running out away from them. */
export function hitMarks(): StyleNode {
  const colour = `${contrast('var(--pressed)', 'var(--desk)')} >= 1.6 ? var(--pressed) : ${apart('var(--desk)')}`;
  const mark = (id: string, x: number, spread: number, front: number): StyleNode => {
    const at = (t: number) => project(x + spread * t, front + 9 + 12 * t);
    const [from, to] = [at(0), at(1)];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const aside: Point = [(from[1] - to[1]) / length, (to[0] - from[0]) / length];
    const edge =
      (side: number) =>
      (t: number): Point => {
        const half = side * 5.5 * Math.sin(Math.PI * t ** 0.6) ** 0.7;
        const [px, py] = at(t);
        return [px + aside[0] * half, py + aside[1] * half];
      };
    const steps = Array.from({ length: 9 }, (_, i) => i / 8);
    return shape(id, [...steps.map(edge(1)), ...steps.map(edge(-1)).reverse()], colour);
  };
  const group = (id: string, first: DeskRect, last: DeskRect, visible: string): StyleNode => ({
    type: 'group',
    id,
    visible,
    children: [
      mark(`${id}-1`, first.x0 + 6, -4, first.t1),
      mark(`${id}-2`, (first.x0 + last.x1) / 2, 0, first.t1),
      mark(`${id}-3`, last.x1 - 6, 4, first.t1),
    ],
  });
  const [first, second] = KEYS;
  return {
    type: 'group',
    id: 'hit',
    visible: '(k1.pressed == true or k2.pressed == true) and (since(key.down) ?? 1000) < 85',
    children: [
      group('hit-first', first, first, 'k2.pressed != true'),
      group('hit-second', second, second, 'k1.pressed != true'),
      group('hit-both', second, first, 'k1.pressed == true and k2.pressed == true'),
    ],
  };
}
