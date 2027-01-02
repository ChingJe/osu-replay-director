/** The still shapes of Ink, the black cat, in drawing units. */

import { INK_DESK } from './ink-desk.ts';
import { EDGE_X, EDGE_Y, above, onEdge, smooth, turned } from './projection.ts';
import type { Point } from './projection.ts';

const TILT = 13;
const { at: EDGE_AT } = INK_DESK;
const PIVOT: Point = [1000, 900];

const BODY_POINTS: readonly Point[] = [
  [730, 1400],
  [704, 1140],
  [650, 960],
  [612, 800],
  [614, 680],
  [602, 560],
  [596, 424],
  [636, 452],
  [656, 472],
  [652, 496],
  [686, 494],
  [760, 520],
  [880, 510],
  [1040, 494],
  [1130, 446],
  [1212, 376],
  [1236, 462],
  [1244, 580],
  [1278, 680],
  [1312, 800],
  [1316, 940],
  [1296, 1080],
  [1270, 1400],
];
const BODY_CORNERS = [6, 8, 9, 15];

const BODY = turned(smooth(BODY_POINTS, 12, { closed: true, corners: BODY_CORNERS }), TILT, PIVOT);

function fewest(points: readonly Point[], most: number): Point[] {
  const kept = [...points];
  while (kept.length > most) {
    let worst = 0;
    let least = Number.POSITIVE_INFINITY;
    for (let i = 0; i < kept.length; i++) {
      const a = kept[(i + kept.length - 1) % kept.length]!;
      const p = kept[i]!;
      const b = kept[(i + 1) % kept.length]!;
      const area = Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (p[0] - a[0]) * (b[1] - a[1]));
      if (area < least) {
        least = area;
        worst = i;
      }
    }
    kept.splice(worst, 1);
  }
  return kept;
}

/** The head, down to 235 above the desk's back edge: the trunk is drawn over its lower part. */
export const HEAD = fewest(
  above(BODY, (x) => EDGE_AT[1] + ((x - EDGE_AT[0]) * EDGE_Y - 235) / EDGE_X),
  64,
);

const BODY_ON_EDGE = BODY.map((point) => onEdge(EDGE_AT, point));

/**
 * Where the outline of the still body, left (-1) or right (1), is `row` away from the desk's back
 * edge, across that edge, and how far it moves across per unit of row.
 */
export function bodySide(side: -1 | 1, row: number): { across: number; slope: number } {
  const across = (level: number): number => {
    let furthest = Number.NEGATIVE_INFINITY;
    BODY_ON_EDGE.forEach((p, i) => {
      const q = BODY_ON_EDGE[(i + 1) % BODY_ON_EDGE.length]!;
      if (p[1] > level === q[1] > level) return;
      const x = p[0] + ((level - p[1]) / (q[1] - p[1])) * (q[0] - p[0]);
      furthest = Math.max(furthest, side * x);
    });
    return side * furthest;
  };
  return { across: across(row), slope: (across(row + 4) - across(row - 4)) / 8 };
}

export const LEAN_CENTRE: Point = [1000, 1120];

const TAIL_POINTS: readonly Point[] = [
  [1200, 1040],
  [1261, 1039],
  [1334, 1019],
  [1419, 969],
  [1478, 892],
  [1496, 803],
  [1474, 722],
  [1455, 642],
  [1469, 567],
  [1510, 519],
  [1566, 490],
];
const TAIL_DENSE = 60;
/** The part of the tail behind the body, which does not swing. */
const TAIL_STILL = 1 / 6;
const TAIL_PIECES = 3;
const TAIL_KEPT = 87;

const tailWidth = (t: number): number =>
  (104 - 26 * t) * (t > 0.92 ? Math.sqrt(Math.max(0, 1 - ((t - 0.92) / 0.08) ** 2)) : 1);

/**
 * The pieces of the tail from root to tip, each starting inside the one before. Each is a closed
 * outline whose points carry their `share` of the swing, 0 at the root to 1 at the tip.
 */
export const TAIL: readonly (readonly { point: Point; share: number }[])[] = (() => {
  const spine = smooth(TAIL_POINTS, TAIL_DENSE);
  const heading = (i: number) => {
    const [a, b] = [spine[Math.max(0, i - 1)]!, spine[Math.min(spine.length - 1, i + 1)]!];
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  };
  const cost = [0];
  for (let i = 1; i < spine.length; i++) {
    const length = Math.hypot(spine[i]![0] - spine[i - 1]![0], spine[i]![1] - spine[i - 1]![1]);
    const bend = Math.abs(Math.sin(heading(i) - heading(i - 1)));
    const end = Math.max(0, i / (spine.length - 1) - 0.92) * 220;
    cost.push(cost[i - 1]! + length + 120 * bend + end);
  }
  const kept: number[] = [];
  for (let k = 0, i = 0; k < TAIL_KEPT; k++) {
    const target = (cost.at(-1)! * k) / (TAIL_KEPT - 1);
    while (i < spine.length - 1 && cost[i]! < target) i++;
    kept.push(i);
  }
  const edge = (side: -1 | 1) => (i: number) => {
    const along = i / (spine.length - 1);
    const half = (side * tailWidth(along)) / 2;
    const point: Point = [
      spine[i]![0] - Math.sin(heading(i)) * half,
      spine[i]![1] + Math.cos(heading(i)) * half,
    ];
    return { point, share: Math.max(0, (along - TAIL_STILL) / (1 - TAIL_STILL)) };
  };
  const length = Math.floor(TAIL_KEPT / TAIL_PIECES);
  return Array.from({ length: TAIL_PIECES }, (_, i) => {
    const part = kept.slice(Math.max(0, i * length - 3), (i + 1) * length);
    return [...part.map(edge(-1)), ...[...part].reverse().map(edge(1))];
  });
})();

/** The two eyes: their middles, sizes, and the turn of the line through them, degrees. */
const [LEFT_EYE, RIGHT_EYE] = turned(
  [
    [736, 768],
    [1014, 744],
  ],
  TILT,
  PIVOT,
) as [Point, Point];
export const EYES = {
  left: { centre: LEFT_EYE, width: 158, height: 160 },
  right: { centre: RIGHT_EYE, width: 166, height: 164 },
  tilt: (Math.atan2(RIGHT_EYE[1] - LEFT_EYE[1], RIGHT_EYE[0] - LEFT_EYE[0]) * 180) / Math.PI,
} as const;

export function eyeShape(width: number, height: number): Point[] {
  const cut = -height * 0.2;
  const points: Point[] = [
    [-width * 0.49, cut],
    [0, cut - 3],
    [width * 0.5, cut],
    [width * 0.48, height * 0.16],
    [width * 0.28, height * 0.43],
    [-width * 0.04, height * 0.5],
    [-width * 0.34, height * 0.38],
    [-width * 0.5, height * 0.12],
  ];
  return smooth(points, 6, { closed: true, corners: [0, 2] });
}

export function lidBand(width: number, height: number): Point[] {
  const depth = -height * 0.2 + height * 0.12;
  return above(eyeShape(width, height), () => depth, 8);
}

export function pupilShape(width: number, height: number): Point[] {
  return smooth(
    [
      [-width * 0.2, -height * 0.3],
      [0, -height * 0.36],
      [width * 0.21, -height * 0.28],
      [width * 0.22, height * 0.08],
      [width * 0.02, height * 0.3],
      [-width * 0.2, height * 0.1],
    ],
    5,
    { closed: true },
  );
}

export function glintShape(width: number, height: number): Point[] {
  return smooth(
    [
      [-width * 0.13, -height * 0.02],
      [-width * 0.03, -height * 0.05],
      [-width * 0.02, height * 0.06],
      [-width * 0.11, height * 0.08],
    ],
    4,
    { closed: true },
  );
}

/** A closed eye: a line thicker in its middle than at its ends. */
export function shutLine(width: number): Point[] {
  const middle = smooth(
    [
      [-width / 2, 8],
      [0, 24],
      [width / 2, 4],
    ],
    8,
  );
  const half = (i: number) => {
    const t = i / (middle.length - 1);
    return 1.5 + 6 * Math.sin(Math.PI * t) ** 0.7;
  };
  return [
    ...middle.map(([x, y], i): Point => [x, y - half(i)]),
    ...middle.map(([x, y], i): Point => [x, y + half(i)]).reverse(),
  ];
}
