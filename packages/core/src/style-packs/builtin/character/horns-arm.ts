/** The bare arms of Horns, from the cuffs to the round hands, and the short sleeves over them. */

import type { StyleNode } from '../../types.ts';
import { ARC, BEND, FORE, HAND_HALF, UPPER, normOf } from './horns-motion.ts';
import type { Arm } from './horns-motion.ts';
import type { Point } from './projection.ts';
import { smooth, written } from './projection.ts';
import { COAT_LINE, COAT_SHADE, JACKET, LINING, LINING_SHADE } from './horns-tones.ts';

const SKIN = { base: '#fdf0ea', shade: '#f0bdb6', line: '#7b3d4d' } as const;

const ARM_HALF = 33.5;
/** How far the light reaches over the edge of the skin that faces away from it. */
const LIGHT = [5, 7] as const;

const v = (name: string) => `var(--${name})`;
const r = (x: number, digits = 2) => `${Number(x.toFixed(digits))}`;
const smoothstep = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

/** A place on the arm's middle line, from the elbow, in shares of the two bones' directions. */
interface Section {
  readonly along: readonly [upper: number, fore: number];
  readonly facing: readonly [upper: number, fore: number];
  readonly norm: number | null;
  readonly half: number;
  /** How much of the hand's width it has, 0 to 1. */
  readonly hand: number;
}

const section = (
  along: Section['along'],
  facing: Section['facing'],
  norm: number | null,
  toHand: number,
): Section => {
  const arm = ARM_HALF * (1.1 - 0.2 * smoothstep((1 - toHand / (UPPER + FORE)) * 1.15));
  const hand = smoothstep(1.12 - toHand / 92);
  return { along, facing, norm, half: arm + (HAND_HALF - arm) * hand, hand };
};

const STRAIGHT = [100, BEND].map((k) => section([-k, 0], [1, 0], null, FORE + k));
const ARCHED = ARC.map((t) =>
  section([-BEND * (1 - t) ** 2, BEND * t ** 2], [1 - t, t], t, FORE - BEND + 2 * BEND * (1 - t)),
);
const FOREARM = [BEND, 88, 97, 105, 113, 121, 129, 137, 145, 153, FORE].map((k) =>
  section([0, k], [0, 1], null, FORE - k),
);
const OUTER: readonly Section[] = [...STRAIGHT, ...ARCHED, ...FOREARM];
/** Inside the bend the edge is short: every other point of the arc will do. */
const INNER: readonly Section[] = [
  ...STRAIGHT,
  ...ARCHED.filter((_, i) => i % 2 === (i < ARC.length / 2 ? 1 : 0)),
  ...FOREARM,
];

const sum = (parts: readonly (readonly [number, string])[]): string => {
  const kept = parts.filter(([k]) => Math.abs(k) >= 0.005);
  return kept.length === 0 ? '0' : kept.map(([k, name]) => `(${r(k, 3)}) * ${name}`).join(' + ');
};

type Written = [string, string];
type Edge = -1 | 1;

const halfOf = (arm: Arm, half: number, hand: number) =>
  arm === 'k' && hand > 0 ? `(${r(half)} + ${r(2.4 * hand)} * ${v('press')})` : r(half);

/** The outline on a section; `lit` draws it in where the edge faces away from the light. */
function edgePoint(arm: Arm, edge: Edge, at: Section, lit: boolean): Written {
  const own = (x: string) => v(`${arm}${x}`);
  const towards = (axis: 'x' | 'y') =>
    `(${sum([
      [at.facing[0], own(`U${axis}`)],
      [at.facing[1], own(`V${axis}`)],
    ])})`;
  const [x, y] = [towards('x'), towards('y')];
  const norm = at.norm === null ? '' : ` / ${normOf(arm, at.norm)}`;
  const half = halfOf(arm, at.half, at.hand);
  const reach = lit
    ? `(${half} - max(0, ${edge} * (${LIGHT[0]} * ${y} - ${LIGHT[1]} * ${x})${norm}))`
    : half;
  const middle = (axis: 'x' | 'y') =>
    sum([
      [at.along[0], own(`U${axis}`)],
      [at.along[1], own(`V${axis}`)],
    ]);
  return [
    `${middle('x')} + ${edge} * ${reach} * ${y}${norm}`,
    `${middle('y')} - ${edge} * ${reach} * ${x}${norm}`,
  ];
}

const ROUND = 16;

/** The round end of the hand, from one edge over the fingers' side to the other. */
function handPoints(arm: Arm, lit: boolean): Written[] {
  const [vx, vy] = [v(`${arm}Vx`), v(`${arm}Vy`)];
  return Array.from({ length: ROUND - 1 }, (_, i): Written => {
    const angle = (Math.PI * (i + 1)) / ROUND;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const half = halfOf(arm, HAND_HALF, 1);
    const away = sum([
      [LIGHT[0] * s - LIGHT[1] * c, vx],
      [LIGHT[0] * c + LIGHT[1] * s, vy],
    ]);
    const reach = lit ? `(${half} - max(0, ${away}))` : half;
    return [
      `${FORE} * ${vx} + ${reach} * (${sum([
        [s, vx],
        [c, vy],
      ])})`,
      `${FORE} * ${vy} + ${reach} * (${sum([
        [-c, vx],
        [s, vy],
      ])})`,
    ];
  });
}

const armPoints = (arm: Arm, lit: boolean): Written[] => [
  ...(arm === 'p' ? INNER : OUTER).map((at) => edgePoint(arm, 1, at, lit)),
  ...handPoints(arm, lit),
  ...[...(arm === 'p' ? OUTER : INNER)].reverse().map((at) => edgePoint(arm, -1, at, lit)),
];

const nameOf = (arm: Arm) => (arm === 'p' ? 'pen-arm' : 'key-arm');

const fromElbow = (arm: Arm, id: string, children: StyleNode[], rotate?: string): StyleNode => ({
  type: 'group',
  id,
  x: `${v(`${arm}Hx`)} - ${FORE} * ${v(`${arm}Vx`)}`,
  y: `${v(`${arm}Hy`)} - ${FORE} * ${v(`${arm}Vy`)}`,
  origin: [0, 0],
  ...(rotate === undefined ? {} : { rotate }),
  children,
});

/** The thumb of the hand over the keys, seen past its edge; along x to the fingers. */
const THUMB: Point[] = smooth(
  [
    [-26, HAND_HALF - 20],
    [-18, HAND_HALF + 1],
    [2, HAND_HALF + 11],
    [9, HAND_HALF + 4],
    [2, HAND_HALF - 8],
    [8, HAND_HALF - 22],
  ],
  5,
  { closed: true },
);

const thumb = (id: string, look: Partial<StyleNode>): StyleNode => ({
  type: 'group',
  id: `${id}-hand`,
  x: v('kHx'),
  y: v('kHy'),
  origin: [0, 0],
  rotate: `atan2(${v('kVy')}, ${v('kVx')}) ?? 0`,
  children: [{ type: 'polygon', id, points: written(THUMB), ...look }],
});

const SKIN_LINE = 4;

/** The sleeve's shadow on the skin under it, along x away from the shoulder. */
function cuffShade(arm: Arm): StyleNode {
  const [c, s] = [
    v(`${arm}C`),
    `(${v(`${arm}Ux`)} * ${v(`${arm}Vy`)} - ${v(`${arm}Uy`)} * ${v(`${arm}Vx`)})`,
  ];
  const under = [STRAIGHT[1]!, ...ARCHED.slice(0, 4)];
  const point = (edge: Edge, at: Section): Written => {
    const norm = at.norm === null ? '' : ` / ${normOf(arm, at.norm)}`;
    const half = r(edge * (at.half - 1));
    return [
      `${r(at.along[0])} + ${r(at.along[1])} * ${c} + (${half}) * ${r(at.facing[1], 3)} * ${s}${norm}`,
      `${r(at.along[1])} * ${s} - (${half}) * (${r(at.facing[0], 3)} + ${r(at.facing[1], 3)} * ${c})${norm}`,
    ];
  };
  const tone = (a: number) => `alpha(${SKIN.shade}, ${a})`;
  return fromElbow(
    arm,
    `${nameOf(arm)}-cuff`,
    [
      {
        type: 'polygon',
        id: `${nameOf(arm)}-cuff-shade`,
        width: BEND,
        height: 2 * ARM_HALF,
        points: [
          ...under.map((at) => point(1, at)),
          ...[...under].reverse().map((at) => point(-1, at)),
        ],
        fill: `linear-gradient(90deg, ${tone(0.8)}, ${tone(0.75)} 34%, ${tone(0.22)})`,
      },
    ],
    `atan2(${v(`${arm}Uy`)}, ${v(`${arm}Ux`)}) ?? 0`,
  );
}

/** The short crease inside a bent elbow. */
const crease = (arm: Arm): StyleNode => ({
  ...fromElbow(
    arm,
    `${nameOf(arm)}-crease`,
    [
      {
        type: 'polygon',
        id: `${nameOf(arm)}-crease-line`,
        points: written(
          brush(
            [
              [52, 0],
              [34, 0],
              [20, 0],
            ],
            3,
            { end: 0.8, startTip: 0.8, endTip: 0 },
          ),
        ),
        fill: SKIN.line,
      },
    ],
    `atan2(${v(`${arm}Vy`)} - ${v(`${arm}Uy`)}, ${v(`${arm}Vx`)} - ${v(`${arm}Ux`)}) ?? 0`,
  ),
  opacity: `clamp((0.55 - ${v(`${arm}C`)}) / 0.1, 0, 1)`,
});

/** An arm: its line, the skin in shade, and the lit skin over that. */
export function armNodes(arm: Arm): StyleNode[] {
  const name = nameOf(arm);
  const points = armPoints(arm, false);
  const rim = {
    fill: SKIN.line,
    stroke: { width: SKIN_LINE * 2, colour: SKIN.line, join: 'round' },
  } as const;
  const middle = INNER.map((at): Written => {
    const own = (axis: 'x' | 'y') =>
      sum([
        [at.along[0], v(`${arm}U${axis}`)],
        [at.along[1], v(`${arm}V${axis}`)],
      ]);
    return [own('x'), own('y')];
  });
  return [
    fromElbow(arm, `${name}-rim`, [{ type: 'polygon', id: `${name}-rim-shape`, points, ...rim }]),
    ...(arm === 'k' ? [thumb('thumb-rim', rim)] : []),
    fromElbow(arm, `${name}-skin`, [
      { type: 'polygon', id: `${name}-skin-shape`, points, fill: SKIN.shade },
      {
        type: 'polygon',
        id: `${name}-fold`,
        points: middle,
        close: 'none',
        stroke: { width: ARM_HALF * 1.4, colour: SKIN.shade, join: 'round', cap: 'round' },
      },
    ]),
    ...(arm === 'k' ? [thumb('thumb', { fill: SKIN.base })] : []),
    fromElbow(arm, `${name}-lit`, [
      { type: 'polygon', id: `${name}-lit-shape`, points: armPoints(arm, true), fill: SKIN.base },
    ]),
    cuffShade(arm),
    crease(arm),
  ];
}

export const armShadow = (arm: Arm): StyleNode => ({
  ...fromElbow(arm, `${nameOf(arm)}-shadow`, [
    {
      type: 'polygon',
      id: `${nameOf(arm)}-shade`,
      points: armPoints(arm, false),
      fill: 'alpha(#07080c, 0.34)',
    },
  ]),
  translate: [9, 15],
});

/** A stroke drawn with a brush: `start` and `end` are the shares of it that taper to their tips. */
function brush(
  points: readonly Point[],
  width: number,
  { start = 0, end = 0, startTip = 0, endTip = 0 },
): Point[] {
  const along = [0];
  for (let i = 1; i < points.length; i++)
    along.push(
      along[i - 1]! +
        Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]),
    );
  const sides = points.map((point, i): [Point, Point] => {
    const share = along[i]! / along.at(-1)!;
    const before = points[Math.max(0, i - 1)]!;
    const after = points[Math.min(points.length - 1, i + 1)]!;
    const [dx, dy] = [after[0] - before[0], after[1] - before[1]];
    const taper = (part: number, tip: number) =>
      part >= 1 ? 1 : tip + (1 - tip) * Math.sin((part * Math.PI) / 2);
    const half =
      ((width / 2) *
        (start > 0 ? taper(share / start, startTip) : 1) *
        (end > 0 ? taper((1 - share) / end, endTip) : 1)) /
      Math.hypot(dx, dy);
    return [
      [point[0] - dy * half, point[1] + dx * half],
      [point[0] + dy * half, point[1] - dx * half],
    ];
  });
  return [...sides.map(([a]) => a), ...sides.map(([, b]) => b).reverse()];
}

const SHOULDER_HALF = 42;
const HEM = 84;
const STEPS = 5;

/** The sleeve hangs along y from the shoulder; x is across it, to the side seen from above. */
const SLEEVE: Point[] = smooth(
  [
    [SHOULDER_HALF, 0],
    [SHOULDER_HALF + 5, 40],
    [SHOULDER_HALF + 11, HEM],
    [20, HEM + 9],
    [-16, HEM + 7],
    [-SHOULDER_HALF - 15, HEM - 4],
    [-SHOULDER_HALF - 9, 38],
    [-SHOULDER_HALF, 0],
    [-26, -33],
    [0, -SHOULDER_HALF],
    [27, -32],
  ],
  STEPS,
  { closed: true, corners: [2, 5] },
);

/** The line of the hem, `up` the sleeve and `inset` short of both its edges. */
const hemLine = (up: number, inset = 0): Point[] =>
  smooth(
    [
      [SHOULDER_HALF + 11 - inset, HEM - up],
      [20, HEM + 9 - up],
      [-16, HEM + 7 - up],
      [-SHOULDER_HALF - 15 + inset, HEM - 4 - up],
    ],
    STEPS,
  );

const SLEEVE_SHADE: Point[] = [
  ...SLEEVE.slice(3 * STEPS, 5 * STEPS + 3),
  ...smooth(
    [
      [-34, -14],
      [-16, -4],
      [-6, 12],
      [-14, 50],
      [-12, HEM + 4],
    ],
    STEPS,
  ),
];

function onSleeve(
  arm: Arm,
  id: string,
  pieces: [string, Point[], Partial<StyleNode>][],
): StyleNode {
  const own = (x: string) => v(`${arm}${x}`);
  const mirror = arm === 'p' ? 1 : -1;
  return {
    type: 'group',
    id: `${nameOf(arm)}-${id}`,
    x: `${own('Hx')} - ${own('Xx')} * ${own('L')}`,
    y: `${own('Hy')} - ${own('Xy')} * ${own('L')}`,
    origin: [0, 0],
    rotate: `atan2(${own('Uy')}, ${own('Ux')}) ?? 0`,
    children: pieces.map(([name, points, look]) => ({
      type: 'polygon',
      id: `${nameOf(arm)}-${name}`,
      points: written(points.map(([x, y]): Point => [y, mirror * x])),
      ...look,
    })),
  };
}

const drawn = (width: number, colour: string) => ({
  close: 'none',
  stroke: { width, colour, join: 'round', cap: 'round' },
});

/** How far the pen's shoulder gets from the body before cloth shows between them. */
const LOOSE = 16;

/** The cloth from a shoulder drawn after a fast pen back to the body; a dot while it is at rest. */
export function shoulder(part: 'line' | 'cloth'): StyleNode {
  const [x, y] = [v('pZx'), v('pZy')];
  const share = `max(0, 1 - ${LOOSE} / max(${LOOSE}, sqrt(${x} * ${x} + ${y} * ${y})))`;
  return {
    type: 'group',
    id: `shoulder-${part}`,
    x: `${v('pHx')} - ${v('pXx')} * ${v('pL')}`,
    y: `${v('pHy')} - ${v('pXy')} * ${v('pL')}`,
    origin: [0, 0],
    children: [
      {
        type: 'polygon',
        id: `shoulder-${part}-shape`,
        points: [
          [0, 0],
          [`0.1 + ${x} * ${share}`, `${y} * ${share}`],
        ],
        ...drawn(
          2 * SHOULDER_HALF + (part === 'line' ? 8 : 0),
          part === 'line' ? COAT_LINE : JACKET,
        ),
      },
    ],
  };
}

/** The line round a sleeve, which the body covers where the sleeve is part of it. */
export const sleeveRim = (arm: Arm): StyleNode =>
  onSleeve(arm, 'sleeve-rim', [
    [
      'sleeve-line',
      SLEEVE,
      { fill: COAT_LINE, stroke: { width: 8, colour: COAT_LINE, join: 'round' } },
    ],
  ]);

/** The far side of the sleeve's inside, behind the arm. */
export const sleeveInside = (arm: Arm): StyleNode =>
  onSleeve(arm, 'sleeve-inside', [
    [
      'sleeve-lining',
      smooth(
        [
          [SHOULDER_HALF + 10, HEM],
          [0, HEM + 14],
          [-SHOULDER_HALF - 14, HEM - 4],
          [0, HEM - 14],
        ],
        10,
        { closed: true },
      ),
      { fill: LINING_SHADE, stroke: { width: 4, colour: COAT_LINE, join: 'round' } },
    ],
  ]);

export function sleeve(arm: Arm): StyleNode {
  const stroke = (points: Point[], width: number, taper: Parameters<typeof brush>[2]) =>
    brush(smooth(points, STEPS), width, taper);
  const trim = [...hemLine(0), ...hemLine(14.5, 2).reverse()];
  const half = SHOULDER_HALF;
  return onSleeve(arm, 'sleeve', [
    ['sleeve-cloth', SLEEVE, { fill: JACKET }],
    ['sleeve-shade', SLEEVE_SHADE, { fill: COAT_SHADE }],
    ['sleeve-trim', trim, { fill: LINING }],
    ['sleeve-trim-line', hemLine(15, 2), drawn(2.6, COAT_LINE)],
    [
      'sleeve-crease-1',
      stroke(
        [
          [8, HEM - 16],
          [12, 44],
          [6, 22],
        ],
        5,
        { start: 0.1, end: 0.7, startTip: 0.12, endTip: 0.05 },
      ),
      { fill: COAT_SHADE },
    ],
    [
      'sleeve-crease-2',
      stroke(
        [
          [-28, HEM - 18],
          [-18, 48],
          [-22, 26],
        ],
        3,
        { start: 0.1, end: 0.8, startTip: 0.12, endTip: 0.05 },
      ),
      { fill: COAT_LINE },
    ],
    [
      'sleeve-edge-1',
      stroke(
        [
          [half - 2, -8],
          [half + 1, 8],
          [half + 5, 40],
          [half + 11, HEM],
        ],
        4.6,
        { start: 0.35 },
      ),
      { fill: COAT_LINE },
    ],
    [
      'sleeve-edge-2',
      stroke(
        [
          [-half + 4, -2],
          [-half - 9, 38],
          [-half - 15, HEM - 4],
        ],
        4.6,
        { start: 0.5 },
      ),
      { fill: COAT_LINE },
    ],
    ['sleeve-hem', hemLine(0), drawn(4, COAT_LINE)],
  ]);
}
