/** The desk of a character: a slab, a drawing tablet and two keys that go down while held. */

import type { StyleNode } from '../../types.ts';
import { KEY_DOWN, KEY_UP, deskOutline, onEdge, project, slab, written } from './projection.ts';
import type { DeskLayout, DeskPlace, DeskRect, Point } from './projection.ts';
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
  mark: lip('var(--area)', 2),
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
  place: DeskPlace,
  id: string,
  rect: DeskRect,
  bottom: number,
  top: number,
  colour: string,
  rim: number,
): StyleNode[] {
  const parts = slab(place, rect, bottom, top);
  return [
    shape(`${id}-side`, parts.side, shade(colour, 0.42)),
    shape(`${id}-top`, parts.top, colour),
    outlineOf(`${id}-rim`, deskOutline(place, rect, top, rim / 2), lip(colour), rim * 2.6),
  ];
}

/** The shadow a thing standing on the desk casts to the front right, `d` mm long. */
function castShadow(place: DeskPlace, id: string, rect: DeskRect, d: number): StyleNode {
  const moved = {
    ...rect,
    x0: rect.x0 + d * 0.5,
    x1: rect.x1 + d,
    t0: rect.t0 + d * 0.5,
    t1: rect.t1 + d * 0.9,
  };
  return shape(id, deskOutline(place, moved, 0), shade(DESK_COLOURS.desk, 0.3));
}

function cornerMarks(layout: DeskLayout): StyleNode[] {
  const m = 9;
  const { penSpan: s, tablet } = layout;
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
        project(layout, x + a * m, t, tablet.top),
        project(layout, x, t, tablet.top),
        project(layout, x, t + b * m, tablet.top),
      ],
      mark,
      4,
      false,
    ),
  );
}

function buttons(layout: DeskLayout): StyleNode[] {
  const { tablet } = layout;
  const middle = (tablet.t0 + tablet.t1) / 2;
  return [0, 1, 2, 3].map((i) => {
    const t = middle - 36 + i * 18 + (i > 1 ? 4 : 0);
    const rect = { x0: tablet.x0 + 7, x1: tablet.x0 + 17, t0: t, t1: t + 14, r: 2.4 };
    return shape(
      `button-${i + 1}`,
      deskOutline(layout, rect, tablet.top),
      lip(DESK_COLOURS.tablet),
    );
  });
}

function key(layout: DeskLayout, index: 1 | 2, pressed: boolean): StyleNode {
  const rect = layout.keys[index === 1 ? 0 : 1];
  const top = pressed ? KEY_DOWN : KEY_UP;
  const colour = pressed ? DESK_COLOURS.pressed : DESK_COLOURS.keys;
  const id = `key-${index}${pressed ? '-down' : ''}`;
  return {
    type: 'group',
    id,
    visible: pressed ? `k${index}.pressed == true` : `k${index}.pressed != true`,
    children: [
      castShadow(layout, `${id}-shadow`, rect, pressed ? 2 : 6),
      ...slabNodes(layout, id, rect, 0, top, colour, 1.2),
      shape(
        `${id}-dish`,
        deskOutline(layout, { ...rect, r: 7 }, top, 4.5),
        lift(colour, pressed ? 0.24 : 0.3),
      ),
    ],
  };
}

export function deskNodes(layout: DeskLayout): StyleNode[] {
  const { desk, tablet, area } = layout;
  return [
    ...slabNodes(layout, 'desk', desk, desk.bottom, 0, DESK_COLOURS.desk, DESK_LIP),
    castShadow(layout, 'tablet-shadow', tablet, 5),
    ...slabNodes(layout, 'tablet', tablet, 0, tablet.top, DESK_COLOURS.tablet, 1.2),
    shape('area', deskOutline(layout, area, tablet.top), AREA_COLOUR),
    ...cornerMarks(layout),
    ...buttons(layout),
    // From left to right: the shadow of a key falls to its right, under the next one.
    key(layout, 2, false),
    key(layout, 2, true),
    key(layout, 1, false),
    key(layout, 1, true),
  ];
}

/** Where the pen's tip is drawn for the playfield point (`u`, `v`), 0 to 1 each: a straight map. */
export interface PenPlane {
  readonly origin: Point;
  readonly across: Point;
  readonly down: Point;
}

export function penPlane(layout: DeskLayout): PenPlane {
  const { x0, x1, t0, t1 } = layout.penSpan;
  const at = (x: number, t: number) => project(layout, x, t, layout.tablet.top);
  const origin = at(x0, t0);
  const [right, front] = [at(x1, t0), at(x0, t1)];
  return {
    origin,
    across: [right[0] - origin[0], right[1] - origin[1]],
    down: [front[0] - origin[0], front[1] - origin[1]],
  };
}

export const keyTop = (layout: DeskLayout, index: 0 | 1, h: number): Point => {
  const k = layout.keys[index];
  return project(layout, (k.x0 + k.x1) / 2, (k.t0 + k.t1) / 2, h);
};

/** The light line along the desk's back edge, in the frame of that edge, from `x0` to `x1`. */
export function backEdgeLine(place: DeskPlace, id: string, x0: string, x1: string): StyleNode {
  const [, y] = onEdge(place.at, project(place, 0, DESK_LIP / 2));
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
export function hitMarks(layout: DeskLayout): StyleNode {
  const colour = `${contrast('var(--pressed)', 'var(--desk)')} >= 1.6 ? var(--pressed) : ${apart('var(--desk)')}`;
  const mark = (id: string, x: number, spread: number, front: number): StyleNode => {
    const at = (t: number) => project(layout, x + spread * t, front + 9 + 12 * t);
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
  const [first, second] = layout.keys;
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
