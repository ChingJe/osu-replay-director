/** The mouse a character holds: its shell is drawn from sections across it, in mm. */

import type { StyleNode } from '../../types.ts';
import { HAND_SINK, WITH_MOUSE, clickShown } from './device.ts';
import { placed } from './pen.ts';
import { hull, project, written } from './projection.ts';
import type { Point } from './projection.ts';
import { lip, line, shade } from './tones.ts';

const MOUSE = 'var(--mouse)';
const PRESSED = 'var(--pressed)';

export interface MouseLook {
  /** 1 is a mouse 72 mm long. */
  readonly size: number;
  /** The width of the line round it, in drawing units. */
  readonly line: number;
  /** The radius of the hand on it, in drawing units. */
  readonly hand: number;
}

/** Across the mouse `along` mm in front of its sensor: half its width, and how high the shell is. */
interface Section {
  readonly along: number;
  readonly half: number;
  /** Of the edge between its side and its top. */
  readonly edge: number;
  readonly crown: number;
}

const SECTIONS: readonly Section[] = [
  { along: -38, half: 12, edge: 5, crown: 7 },
  { along: -33, half: 17.5, edge: 11, crown: 16 },
  { along: -20, half: 21, edge: 18, crown: 28 },
  { along: -4, half: 19.5, edge: 19, crown: 29 },
  { along: 12, half: 19.5, edge: 16, crown: 23 },
  { along: 26, half: 20.5, edge: 12, crown: 16 },
  { along: 34, half: 18.5, edge: 9, crown: 11.5 },
];
const TOP_INSET = 1.5;
/** Where the shell ends and the two buttons begin, mm. */
const SEAM = 3;
/** How far along the mouse, from its rear, the hand on it reaches. */
const HAND_TO = 0.8;
const SINK = 3;

const at = (x: number, along: number, height = 0): Point =>
  project({ from: 0, at: [0, 0] }, x, along, height);

/** The shell `along` mm in front of the sensor, its curves going on smoothly through the sections. */
function sectionAt(along: number): Section {
  const next = Math.max(
    1,
    SECTIONS.findIndex((s) => s.along >= along),
  );
  const near = [next - 2, next - 1, next, next + 1].map(
    (i) => SECTIONS[Math.max(0, Math.min(SECTIONS.length - 1, i))]!,
  ) as [Section, Section, Section, Section];
  const [before, a, b, after] = near;
  const span = b.along - a.along;
  const t = (along - a.along) / span;
  const between = (key: 'half' | 'edge' | 'crown') => {
    const slopeA = ((b[key] - before[key]) / (b.along - before.along)) * span;
    const slopeB = ((after[key] - a[key]) / (after.along - a.along)) * span;
    return (
      a[key] * (1 + 2 * t) * (1 - t) ** 2 +
      slopeA * t * (1 - t) ** 2 +
      b[key] * t * t * (3 - 2 * t) +
      slopeB * t * t * (t - 1)
    );
  };
  return { along, half: between('half'), edge: between('edge'), crown: between('crown') };
}

/** A point of the top, `across` from -1, its left edge, to 1, its right one. */
function onTop({ along, half, edge, crown }: Section, across: number, raise = 0): Point {
  const height = crown - (crown - edge) * Math.abs(across) ** 1.7;
  return at(across * (half - TOP_INSET), along, height + raise);
}

const between = (from: number, to: number, count: number): number[] =>
  Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);

const REAR = SECTIONS[0]!.along;
const FRONT = SECTIONS.at(-1)!.along;

/** The outline of convex `pieces` side by side, all seen from `centre` without a gap. */
function outlineOfAll(pieces: readonly (readonly Point[])[], centre: Point): Point[] {
  const reach = (angle: number): number => {
    const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
    let furthest = 0;
    for (const piece of pieces) {
      piece.forEach(([ax, ay], i) => {
        const [bx, by] = piece[(i + 1) % piece.length]!;
        const [ex, ey] = [bx - ax, by - ay];
        const across = dx * ey - dy * ex;
        if (Math.abs(across) < 1e-9) return;
        const [px, py] = [ax - centre[0], ay - centre[1]];
        const share = (px * dy - py * dx) / across;
        if (share < -1e-6 || share > 1 + 1e-6) return;
        furthest = Math.max(furthest, (px * ey - py * ex) / across);
      });
    }
    return furthest;
  };
  const corners = pieces
    .flat()
    .map((p) => ({
      angle: Math.atan2(p[1] - centre[1], p[0] - centre[0]),
      distance: Math.hypot(p[0] - centre[0], p[1] - centre[1]),
      point: p,
    }))
    .filter(({ angle, distance }) => distance > reach(angle) - 0.05)
    .sort((a, b) => a.angle - b.angle);
  return fewer(
    corners.map(({ point }) => point),
    0.25,
  );
}

/** `points` without those less than `least` away from the line between their neighbours. */
function fewer(points: readonly Point[], least: number): Point[] {
  const kept = [...points];
  for (let i = 0; i < kept.length && kept.length > 3;) {
    const [a, p, b] = [kept.at(i - 1)!, kept[i]!, kept[(i + 1) % kept.length]!];
    const length = Math.max(1e-6, Math.hypot(b[0] - a[0], b[1] - a[1]));
    const off = Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (p[0] - a[0]) * (b[1] - a[1])) / length;
    if (off < least) kept.splice(i, 1);
    else i++;
  }
  return kept;
}

const SLICES = between(REAR, FRONT, 24).map(sectionAt);
const ACROSS = between(-1, 1, 6);
const sliced = (points: (section: Section) => Point[]) =>
  SLICES.slice(1).map((section, i) => hull([...points(SLICES[i]!), ...points(section)]));
/** How far back the top is seen `across` it: behind that it falls away from us. */
const horizon = (across: number): number =>
  SLICES.reduce((a, b) => (onTop(b, across)[1] < onTop(a, across)[1] ? b : a)).along;
const seenTop = (section: Section) =>
  ACROSS.map((x) => onTop(sectionAt(Math.max(section.along, horizon(x))), x));
const topOf = (section: Section) => ACROSS.map((x) => onTop(section, x));
const footOf = ({ half, along }: Section) => [at(-half, along), at(half, along)];
const INSIDE = at(0, 0, 12);

const TOP = outlineOfAll(sliced(seenTop), INSIDE);
const SHELL = outlineOfAll(
  sliced((section) => [...topOf(section), ...footOf(section)]),
  INSIDE,
);
const FOOT = [
  ...SLICES.map((s) => at(s.half, s.along)),
  ...[...SLICES].reverse().map((s) => at(-s.half, s.along)),
];

function insideCircle(shape: readonly Point[], centre: Point, radius: number): Point[] {
  const steps = 28;
  const corner = (i: number): Point => [
    centre[0] + radius * Math.cos((i * 2 * Math.PI) / steps),
    centre[1] + radius * Math.sin((i * 2 * Math.PI) / steps),
  ];
  let kept = [...shape];
  for (let i = 0; i < steps; i++) {
    const [a, b] = [corner(i), corner(i + 1)];
    const side = (p: Point) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    kept = kept.flatMap((p, j) => {
      const q = kept[(j + 1) % kept.length]!;
      const [sp, sq] = [side(p), side(q)];
      const cut = (): Point => {
        const t = sp / (sp - sq);
        return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      };
      if (sp >= 0) return sq >= 0 ? [p] : [p, cut()];
      return sq >= 0 ? [cut()] : [];
    });
  }
  return kept;
}

const ridge = (along: number): Point => onTop(sectionAt(along), 0);

/**
 * Where the middle of a round hand `radius` wide lies on the back of the mouse, from its sensor, in
 * drawing units.
 */
export const handOnMouse = (size: number, radius: number): Point => {
  let [near, far] = [REAR, REAR + (FRONT - REAR) * HAND_TO];
  const front = ridge(far);
  for (let i = 0; i < 30; i++) {
    const middle = (near + far) / 2;
    const [x, y] = ridge(middle);
    if (Math.hypot(front[0] - x, front[1] - y) * size > radius) near = middle;
    else far = middle;
  }
  const [x, y] = ridge(far);
  return [x * size, y * size];
};

/** The top from `from` to `to` mm in front of the sensor and from `left` to `right` across it. */
const patch = (from: number, to: number, left: number, right: number, raise = 0): Point[] => [
  ...between(from, to, 6).map((s) => onTop(sectionAt(s), right, raise)),
  ...between(right, left, 4)
    .slice(1, -1)
    .map((x) => onTop(sectionAt(to), x, raise)),
  ...between(to, from, 6).map((s) => onTop(sectionAt(s), left, raise)),
  ...between(left, right, 4)
    .slice(1, -1)
    .map((x) => onTop(sectionAt(from), x, raise)),
];

/** The part of the top behind the buttons that turns away from the light. */
const SLOPE: readonly Point[] = [
  ...between(horizon(1), SEAM, 10).map((s) => onTop(sectionAt(s), 1)),
  ...between(SEAM, horizon(0.62), 10).map((s) => onTop(sectionAt(s), 0.62)),
  ...between(0.62, 1, 6)
    .slice(1, -1)
    .map((x) => onTop(sectionAt(horizon(x)), x)),
];

/** A strip of the side we see, `low` to `high` of the way up it. */
const onSide = (from: number, to: number, low: number, high: number): Point[] => {
  const point = (s: number, up: number): Point => {
    const { half, edge } = sectionAt(s);
    return at(half - TOP_INSET * up, s, edge * up);
  };
  return [
    ...between(from, to, 3).map((s) => point(s, low)),
    ...between(to, from, 3).map((s) => point(s, high)),
  ];
};

export function heldMouse(look: MouseLook): StyleNode {
  const { size } = look;
  const sized = (points: readonly Point[]): Point[] =>
    points.map(([px, py]) => [px * size, py * size]);
  const shape = (id: string, points: readonly Point[], fill: string) =>
    placed(`mouse-${id}`, sized(points), fill);
  const stroked = (id: string, points: readonly Point[], colour: string, width: number) =>
    ({
      type: 'polygon',
      id: `mouse-${id}`,
      points: written(sized(points)),
      close: 'none',
      stroke: { width, colour, join: 'round', cap: 'round' },
    }) as StyleNode;
  const dark = line(MOUSE);
  const gap = 0.07;
  const button = (key: 1 | 2, raise = 0) =>
    key === 1 ? patch(SEAM, FRONT, gap, 1, raise) : patch(SEAM, FRONT, -1, -gap, raise);
  const plateUp = (key: 1 | 2): StyleNode => ({
    type: 'group',
    id: `mouse-button-${key}`,
    visible: `not (${clickShown(key)})`,
    children: [
      shape(`button-${key}-top`, button(key), MOUSE),
      ...(key === 1
        ? [shape('button-1-slope', patch(SEAM, FRONT, 0.62, 1), shade(MOUSE, 0.13))]
        : []),
    ],
  });
  const plateDown = (key: 1 | 2): StyleNode => ({
    ...shape(`button-${key}-down`, button(key, -SINK), PRESSED),
    visible: clickShown(key),
    stroke: { width: look.line * 0.62, colour: line(PRESSED), join: 'round' },
  });
  const hold = handOnMouse(size, look.hand);
  return {
    type: 'group',
    id: 'mouse',
    visible: WITH_MOUSE,
    x: `var(--pHx) - ${Math.round(hold[0] * 1000) / 1000}`,
    y: `var(--pHy) - ${Math.round(hold[1] * 1000) / 1000} - ${HAND_SINK}`,
    origin: [0, 0],
    children: [
      {
        ...shape('shadow', FOOT, 'alpha(#07080c, 0.34)'),
        translate: [9 * size, 13 * size],
      },
      {
        ...shape('line', SHELL, dark),
        stroke: { width: look.line * 2, colour: dark, join: 'round' },
      },
      shape('side', SHELL, shade(MOUSE, 0.46)),
      shape('side-grip', onSide(-30, 20, 0.14, 0.44), shade(MOUSE, 0.6)),
      shape('side-button-1', onSide(-15, -3.5, 0.6, 0.86), dark),
      shape('side-button-2', onSide(-1.5, 9, 0.6, 0.86), dark),
      shape('top', TOP, MOUSE),
      shape('slope', SLOPE, shade(MOUSE, 0.13)),
      {
        ...shape('gap', patch(SEAM - 1.2, FRONT, -1, 1), dark),
        stroke: { width: 3, colour: dark, join: 'round' },
      },
      shape(
        'front',
        [
          ...[-1, -0.5, 0, 0.5, 1].map((x) => onTop(sectionAt(FRONT), x)),
          ...footOf(sectionAt(FRONT)).reverse(),
        ],
        shade(MOUSE, 0.34),
      ),
      plateUp(2),
      plateUp(1),
      stroked(
        'edge',
        [
          ...SLICES.filter((s) => s.along >= horizon(1)).map((section) => onTop(section, 1)),
          ...[0.5, 0, -0.5, -1].map((x) => onTop(sectionAt(FRONT), x)),
        ],
        dark,
        look.line * 0.62,
      ),
      plateDown(2),
      plateDown(1),
      shape('wheel-well', patch(13.5, 29.5, -0.19, 0.19), dark),
      shape('wheel', patch(15, 28, -0.12, 0.12, 1), lip(MOUSE, 1.6)),
      shape(
        'hand-shade',
        insideCircle(TOP, [hold[0] / size - 10, hold[1] / size + 16], look.hand / size),
        'alpha(#07080c, 0.26)',
      ),
    ],
  };
}
