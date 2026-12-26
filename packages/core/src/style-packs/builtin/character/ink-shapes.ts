/** The still shapes of Ink, the black cat, in drawing units. */

import { DESK, above, project, smooth, turned } from './projection.ts';
import type { Point } from './projection.ts';

const TILT = 13;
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

const DESK_BACK_LEFT = project(DESK.x0, 0);
const DESK_BACK_RIGHT = project(DESK.x1, 0);

function deskEdge(x: number): number {
  const t = (x - DESK_BACK_LEFT[0]) / (DESK_BACK_RIGHT[0] - DESK_BACK_LEFT[0]);
  return DESK_BACK_LEFT[1] + (DESK_BACK_RIGHT[1] - DESK_BACK_LEFT[1]) * t;
}

function bellyEdge(x: number): number {
  const t = Math.max(0, Math.min(1, (x - 640) / 740));
  return deskEdge(x) + 6 + 54 * Math.sin(Math.PI * t) ** 0.8;
}

const BODY = above(
  turned(smooth(BODY_POINTS, 6, { closed: true, corners: BODY_CORNERS }), TILT, PIVOT),
  bellyEdge,
);

function below(points: readonly Point[], y: number): Point[] {
  const flipped = points.map(([px, py]): Point => [px, -py]);
  return above(flipped, () => -y).map(([px, py]): Point => [px, -py]);
}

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

export const BODY_UPPER = fewest(
  above(BODY, () => 800),
  64,
);
export const BODY_LOWER = fewest(below(BODY, 740), 64);

export const LEAN_CENTRE: Point = [1000, 1120];

const TAIL_POINTS: readonly Point[] = [
  [1200, 1040],
  [1300, 1036],
  [1450, 950],
  [1506, 800],
  [1450, 670],
  [1476, 540],
  [1566, 490],
];
const TAIL_DENSE = 40;
const TAIL_KEPT = 64;

export const TAIL = (() => {
  const spine = smooth(TAIL_POINTS, TAIL_DENSE);
  const steps = TAIL_POINTS.length - 1;
  const heading = (i: number) =>
    Math.atan2(spine[i + 1]![1] - spine[i]![1], spine[i + 1]![0] - spine[i]![0]);
  const cost = [0];
  for (let i = 1; i < spine.length; i++) {
    const length = Math.hypot(spine[i]![0] - spine[i - 1]![0], spine[i]![1] - spine[i - 1]![1]);
    const turn = i + 1 < spine.length ? Math.abs(Math.sin(heading(i) - heading(i - 1))) : 0;
    cost.push(cost[i - 1]! + length + 120 * turn);
  }
  const kept: number[] = [];
  for (let k = 0, i = 0; k < TAIL_KEPT; k++) {
    const target = (cost.at(-1)! * k) / (TAIL_KEPT - 1);
    while (i < spine.length - 1 && cost[i]! < target) i++;
    kept.push(i);
  }
  return kept.map((i) => ({
    point: spine[i]!,
    share: Math.max(0, (i / TAIL_DENSE - 1) / (steps - 1)),
  }));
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

export function shutLine(width: number): Point[] {
  return smooth(
    [
      [-width / 2, 8],
      [0, 24],
      [width / 2, 4],
    ],
    6,
  );
}
