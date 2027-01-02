/** The desk of a character: a slab, a drawing tablet and two keys that go down while held. */

import type { StyleNode } from '../../types.ts';
import { BY_MOUSE, WITH_MOUSE, WITH_TABLET } from './device.ts';
import { KEY_DOWN, KEY_UP, deskOutline, onEdge, project, slab, written } from './projection.ts';
import type { DeskLayout, DeskPlace, DeskRect, Point } from './projection.ts';
import { apart, contrast, lift, line, lip, shade } from './tones.ts';

const DESK_COLOURS = {
  desk: 'var(--desk)',
  tablet: 'var(--tablet)',
  keys: 'var(--keys)',
  pressed: 'var(--pressed)',
  pen: 'var(--pen)',
  pad: 'var(--pad)',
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

/** A light rim inside the top, in mm, or a dark line round the whole slab, in drawing units. */
type SlabEdge = { readonly rim: number } | { readonly line: number };

function slabNodes(
  place: DeskPlace,
  id: string,
  rect: DeskRect,
  bottom: number,
  top: number,
  colour: string,
  edge: SlabEdge,
): StyleNode[] {
  const parts = slab(place, rect, bottom, top);
  const faces = [
    shape(`${id}-side`, parts.side, shade(colour, 0.42)),
    shape(`${id}-top`, parts.top, colour),
  ];
  if ('rim' in edge) {
    const { rim } = edge;
    const inner = deskOutline(place, rect, top, rim / 2);
    return [...faces, outlineOf(`${id}-rim`, inner, lip(colour), rim * 2.6)];
  }
  return [
    outlineOf(`${id}-line`, parts.side, line(colour), edge.line * 2),
    ...faces,
    outlineOf(`${id}-edge`, parts.top, line(colour), edge.line * 0.62),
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

function key(layout: DeskLayout, index: 1 | 2, pressed: boolean, edge: SlabEdge): StyleNode {
  const rect = layout.keys[index === 1 ? 0 : 1];
  const top = pressed ? KEY_DOWN : KEY_UP;
  const colour = pressed ? DESK_COLOURS.pressed : DESK_COLOURS.keys;
  const id = `key-${index}${pressed ? '-down' : ''}`;
  return {
    type: 'group',
    id,
    visible: pressed
      ? `k${index}.pressed == true and not (${BY_MOUSE})`
      : `k${index}.pressed != true or ${BY_MOUSE}`,
    children: [
      castShadow(layout, `${id}-shadow`, rect, pressed ? 2 : 6),
      ...slabNodes(layout, id, rect, 0, top, colour, edge),
      shape(
        `${id}-dish`,
        deskOutline(layout, { ...rect, r: 7 }, top, 4.5),
        lift(colour, pressed ? 0.24 : 0.3),
      ),
    ],
  };
}

/** `line`: how wide a dark line goes round everything, in drawing units; none gives light rims. */
export function deskNodes(layout: DeskLayout, { line: width = 0 } = {}): StyleNode[] {
  const { desk, tablet, area, pad } = layout;
  const edge = (rim: number, share = 1): SlabEdge =>
    width > 0 ? { line: width * share } : { rim };
  const keyEdge = edge(1.2);
  return [
    ...slabNodes(layout, 'desk', desk, desk.bottom, 0, DESK_COLOURS.desk, edge(DESK_LIP)),
    {
      type: 'group',
      id: 'tablet-place',
      visible: WITH_TABLET,
      children: [
        castShadow(layout, 'tablet-shadow', tablet, 5),
        ...slabNodes(layout, 'tablet', tablet, 0, tablet.top, DESK_COLOURS.tablet, edge(1.2, 0.9)),
        shape('area', deskOutline(layout, area, tablet.top), AREA_COLOUR),
        ...cornerMarks(layout),
        ...buttons(layout),
      ],
    },
    {
      type: 'group',
      id: 'pad-place',
      visible: WITH_MOUSE,
      children: [
        castShadow(layout, 'pad-shadow', pad, 2),
        ...slabNodes(layout, 'pad', pad, 0, pad.top, DESK_COLOURS.pad, edge(0.8, 0.7)),
        outlineOf('pad-seam', deskOutline(layout, pad, pad.top, 3.5), lip(DESK_COLOURS.pad), 2.6),
      ],
    },
    // From left to right: the shadow of a key falls to its right, under the next one.
    key(layout, 2, false, keyEdge),
    key(layout, 2, true, keyEdge),
    key(layout, 1, false, keyEdge),
    key(layout, 1, true, keyEdge),
  ];
}

/** Where the pen's tip is drawn for the playfield point (`u`, `v`), 0 to 1 each: a straight map. */
export interface PenPlane {
  readonly origin: Point;
  readonly across: Point;
  readonly down: Point;
}

export function devicePlane(layout: DeskLayout, device: 'tablet' | 'mouse'): PenPlane {
  const { x0, x1, t0, t1 } = device === 'mouse' ? layout.mouseSpan : layout.penSpan;
  const { top } = device === 'mouse' ? layout.pad : layout.tablet;
  const at = (x: number, t: number) => project(layout, x, t, top);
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

/**
 * What of the line round the desk (`line` wide, see `deskNodes`) shows along its back edge: how far
 * over the edge its middle is, and its width.
 */
export const darkEdge = (line: number) => ({ above: line * 0.345, width: line * 1.31 });

/**
 * The line along the desk's back edge, in the frame of that edge, from `x0` to `x1`: the light rim,
 * or the dark one when it has a `line`.
 */
export function backEdgeLine(
  place: DeskPlace,
  id: string,
  x0: string,
  x1: string,
  dark?: { readonly line: number },
): StyleNode {
  const rim = onEdge(place.at, project(place, 0, DESK_LIP / 2))[1];
  const { above, width } = darkEdge(dark?.line ?? 0);
  const y = dark === undefined ? rim : -above;
  const stroke =
    dark === undefined
      ? { width: DESK_LIP * 2.6, colour: lip(DESK_COLOURS.desk) }
      : { width, colour: line(DESK_COLOURS.desk) };
  return {
    type: 'polygon',
    id,
    points: [
      [x0, y],
      [x1, y],
    ],
    close: 'none',
    stroke,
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
    visible: `(k1.pressed == true or k2.pressed == true) and (since(key.down) ?? 1000) < 85 and not (${BY_MOUSE})`,
    children: [
      group('hit-first', first, first, 'k2.pressed != true'),
      group('hit-second', second, second, 'k1.pressed != true'),
      group('hit-both', second, first, 'k1.pressed == true and k2.pressed == true'),
    ],
  };
}
