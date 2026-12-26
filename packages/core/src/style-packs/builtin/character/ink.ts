/**
 * Ink, the black cat at a desk. Every piece is drawn a size larger in the outline colour, under
 * all the pieces filled, so that body, head and front legs show one outline with no seams.
 */

import type { StyleNode, StyleParam } from '../../types.ts';
import { builtinManifest } from '../shared.ts';
import { AREA_COLOUR, DESK_VARS, deskNodes, hitMarks } from './desk.ts';
import {
  BODY_LOWER,
  BODY_UPPER,
  EYES,
  LEAN_CENTRE,
  TAIL,
  eyeShape,
  glintShape,
  lidBand,
  pupilShape,
  shutLine,
} from './ink-shapes.ts';
import { INK_VARS, PEN_HOLD } from './ink-motion.ts';
import type { Point } from './projection.ts';
import { written } from './projection.ts';
import { apart, contrast, line, shade } from './tones.ts';

/** The part of the drawing the element shows, in drawing units. */
const VIEW = { x: 232, y: 326, width: 1402, height: 1216 } as const;
const BOX = { width: 380, height: 330 } as const;

const RIM = 9;
const LEG = 104;
const PAW = 124;
const LEG_STEPS = 10;
const SOCK = { middle: 24, sides: 8, reach: PAW / 2 + 1.5 } as const;

const sockLine = (across: number): number =>
  -(SOCK.middle + SOCK.sides * (across / (PAW / 2 - 12)) ** 2);

const SOCK_CORNER = (() => {
  let inside = 0;
  let outside = SOCK.reach;
  for (let i = 0; i < 40; i++) {
    const across = (inside + outside) / 2;
    if (Math.hypot(sockLine(across), across) < SOCK.reach) inside = across;
    else outside = across;
  }
  return inside;
})();

const SOCK_SHAPE: Point[] = (() => {
  const from = Math.atan2(SOCK_CORNER, sockLine(SOCK_CORNER));
  const arc = Array.from({ length: 41 }, (_, i): Point => {
    const angle = from - (2 * from * i) / 40;
    return [SOCK.reach * Math.cos(angle), SOCK.reach * Math.sin(angle)];
  });
  const cut = Array.from({ length: 11 }, (_, i): Point => {
    const across = -SOCK_CORNER + (2 * SOCK_CORNER * (i + 0.5)) / 11;
    return [sockLine(across), across];
  });
  return [...arc, ...cut];
})();

const SOCK_EDGE: Point[] = Array.from({ length: 9 }, (_, i): Point => {
  const across = (SOCK_CORNER - 4) * (i / 4 - 1);
  return [sockLine(across) + 2, across];
});

const BODY = 'var(--body)';
const OUTLINE = 'var(--outline)';
const EYE = 'var(--eyes)';
const PAWS = 'var(--paws)';
const PEN = 'var(--pen)';

const v = (name: string) => `var(--${name})`;

function placed(id: string, points: readonly Point[], fill: string): StyleNode {
  const left = Math.floor(Math.min(...points.map((p) => p[0])));
  const top = Math.floor(Math.min(...points.map((p) => p[1])));
  return { type: 'polygon', id, x: left, y: top, points: written(points, [left, top]), fill };
}

function bodyParts(fill: boolean): StyleNode[] {
  return [BODY_UPPER, BODY_LOWER].map((points, i) => ({
    type: 'polygon',
    id: `body-${i + 1}${fill ? '' : '-rim'}`,
    points: written(points),
    fill: fill ? BODY : OUTLINE,
    ...(fill ? {} : { stroke: { width: RIM * 2, colour: OUTLINE, join: 'round' } }),
  }));
}

function tail(): StyleNode {
  const points = TAIL.map(({ point, share }) => {
    const swing = `sin(time * 0.1116 - ${Math.round(share * 85.94 * 100) / 100})`;
    const reach = Math.round(38 * share ** 1.4 * 100) / 100;
    return [
      `${Math.round(point[0] * 10) / 10} + ${reach} * ${swing}`,
      `${Math.round(point[1] * 10) / 10} + ${Math.round(44 * 0.12 * share * 100) / 100} * abs(${swing})`,
    ];
  });
  const stroke = (id: string, width: number, colour: string): StyleNode => ({
    type: 'polygon',
    id,
    points,
    close: 'none',
    stroke: { width, colour, cap: 'round', join: 'round' },
  });
  return {
    type: 'group',
    id: 'tail',
    children: [stroke('tail-rim', 92 + RIM * 2, OUTLINE), stroke('tail-fill', 92, BODY)],
  };
}

function legLine(leg: 'p' | 'k', id: string, width: number, colour: string): StyleNode {
  const points = Array.from({ length: LEG_STEPS + 1 }, (_, i) => {
    const t = i / LEG_STEPS;
    return [`${t} * ${v(`${leg}L`)}`, `120 + ${2 * t * (1 - t)} * ${v(`${leg}E`)}`];
  });
  return {
    type: 'polygon',
    id,
    y: -120,
    points,
    close: 'none',
    stroke: { width, colour, cap: 'round', join: 'round' },
  };
}

function round(id: string, radius: number, fill: string): StyleNode {
  return {
    type: 'ellipse',
    id,
    x: -radius,
    y: -radius,
    width: radius * 2,
    height: radius * 2,
    fill,
  };
}

function leg(leg: 'p' | 'k', part: 'rim' | 'fill' | 'sock'): StyleNode {
  const name = leg === 'p' ? 'pen-leg' : 'key-leg';
  const frame: {
    type: 'group';
    id: string;
    x: string;
    y: string;
    rotate: string;
    origin: [number, number];
  } = {
    type: 'group',
    id: `${name}-${part}`,
    x: v(`${leg}Hx`),
    y: v(`${leg}Hy`),
    rotate: v(`${leg}A`),
    origin: [0, 0],
  };
  if (part === 'rim')
    return {
      ...frame,
      children: [
        legLine(leg, `${name}-line-rim`, LEG + RIM * 2, OUTLINE),
        round(`${name}-paw-rim`, PAW / 2 + RIM, OUTLINE),
      ],
    };
  if (part === 'fill')
    return {
      ...frame,
      children: [legLine(leg, `${name}-line`, LEG, BODY), round(`${name}-paw`, PAW / 2, BODY)],
    };
  return {
    ...frame,
    children: [
      {
        type: 'group',
        id: `${name}-sock-turn`,
        rotate: `atan2(0 - ${v(`${leg}E`)}, 0 - ${v(`${leg}L`)} / 2) ?? 180`,
        origin: [0, 0],
        children: [
          { type: 'polygon', id: `${name}-sock-paw`, points: written(SOCK_SHAPE), fill: PAWS },
          {
            type: 'polygon',
            id: `${name}-sock-edge`,
            visible: `${contrast(PAWS, BODY)} < 1.25`,
            points: written(SOCK_EDGE),
            close: 'none',
            stroke: { width: 4, colour: apart(PAWS), cap: 'round', join: 'round' },
          },
        ],
      },
    ],
  };
}

function edge(node: StyleNode, when: string, colour: string): StyleNode {
  const { fill: _fill, ...rest } = node;
  return { ...rest, visible: when, stroke: { width: 4, colour, join: 'round' } };
}

function eye(side: 'left' | 'right'): StyleNode {
  const { centre, width, height } = EYES[side];
  const outline = eyeShape(width, height);
  const look = [`(${v('eu')} - 0.86) * 34`, `(${v('ev')} - 0.25) * 22`];
  const cut = outline.filter((p) => p[1] < -height * 0.2 + 4);
  const cover: Point[] = [
    ...cut.sort((a, b) => a[0] - b[0]),
    [width * 0.5, -height * 0.7],
    [-width * 0.5, -height * 0.7],
  ];
  const shut = `mod(time, 2700) >= ${v('blinkAt')} and mod(time, 2700) < ${v('blinkAt')} + 120`;
  return {
    type: 'group',
    id: `${side}-eye`,
    x: Math.round(centre[0] * 10) / 10,
    y: Math.round(centre[1] * 10) / 10,
    rotate: Math.round(EYES.tilt * 100) / 100,
    origin: [0, 0],
    children: [
      {
        type: 'group',
        id: `${side}-eye-open`,
        visible: `not (${shut})`,
        children: [
          placed(`${side}-eye-white`, outline, EYE),
          placed(`${side}-eye-lid`, lidBand(width, height), shade(EYE, 0.28)),
          {
            type: 'group',
            id: `${side}-eye-look`,
            translate: look,
            children: [
              placed(`${side}-pupil`, pupilShape(width, height), v('pupil')),
              placed(
                `${side}-glint`,
                glintShape(width, height),
                `luma(${v('pupil')}) > 0.5 ? mix(${v('pupil')}, #000000, 0.7) : #ffffff`,
              ),
            ],
          },
          placed(`${side}-eye-cover`, cover, BODY),
          edge(
            placed(`${side}-eye-edge`, outline, EYE),
            `${contrast(EYE, BODY)} < 1.6`,
            apart(EYE),
          ),
        ],
      },
      {
        type: 'polygon',
        id: `${side}-eye-shut`,
        visible: shut,
        x: -width / 2 - 10,
        y: -10,
        points: written(shutLine(width), [-width / 2 - 10, -10]),
        close: 'none',
        stroke: { width: 14, colour: EYE, cap: 'round', join: 'round' },
      },
    ],
  };
}

function pen(): StyleNode {
  const w = 27;
  const h = w / 2;
  const length = 250;
  const r = h * 0.7;
  const body: Point[] = [
    [w * 1.5, h * 0.86],
    [w * 2.6, h],
    [length - r, h],
    [length - r * 0.3, h - r * 0.3],
    [length, h - r],
    [length, -h + r],
    [length - r * 0.3, -h + r * 0.3],
    [length - r, -h],
    [w * 2.6, -h],
    [w * 1.5, -h * 0.86],
  ];
  const nib: Point[] = [
    [0, 0],
    [w * 1.5, h * 0.86],
    [w * 1.5, -h * 0.86],
  ];
  const penLine = line(PEN);
  const penShade = shade(PEN, 0.26);
  const edged = (id: string, points: Point[]): StyleNode => ({
    ...placed(id, points, penLine),
    stroke: { width: 8, colour: penLine, join: 'round' },
  });
  return {
    type: 'group',
    id: 'pen',
    x: `${v('pHx')} + ${PEN_HOLD}`,
    y: `${v('pHy')} + ${PEN_HOLD}`,
    rotate: -102,
    origin: [0, 0],
    children: [
      edged('pen-edge', body),
      edged('pen-nib-edge', nib),
      placed('pen-body', body, PEN),
      placed(
        'pen-shade',
        [
          [w * 2.6, -h],
          [length - r, -h],
          [length - r, -h * 0.25],
          [w * 2.6, -h * 0.25],
        ],
        penShade,
      ),
      placed('pen-nib', nib, penShade),
      placed(
        'pen-point',
        [
          [0, 0],
          [w * 0.62, h * 0.36],
          [w * 0.62, -h * 0.36],
        ],
        `luma(${AREA_COLOUR}) < 0.18 ? mix(${PEN}, #ffffff, 0.82) : mix(${PEN}, #14121c, 0.9)`,
      ),
      placed(
        'pen-band',
        [
          [length * 0.82, -h],
          [length * 0.86, -h],
          [length * 0.86, h],
          [length * 0.82, h],
        ],
        penLine,
      ),
    ],
  };
}

const LEAN = {
  type: 'group',
  origin: [LEAN_CENTRE[0], LEAN_CENTRE[1]],
  rotate: v('la'),
  translate: [v('ldx'), v('ldy')],
} as const;

function cat(): StyleNode[] {
  return [
    { ...LEAN, id: 'body-rim', children: bodyParts(false) },
    leg('p', 'rim'),
    leg('k', 'rim'),
    { ...LEAN, id: 'body', children: bodyParts(true) },
    leg('p', 'fill'),
    leg('k', 'fill'),
    leg('k', 'sock'),
    leg('p', 'sock'),
    { ...LEAN, id: 'eyes', children: [eye('left'), eye('right')] },
  ];
}

const colour = (key: string, label: string, fallback: string, group: string): StyleParam => ({
  key,
  kind: 'colour',
  label,
  default: fallback,
  group,
});

export const CHARACTER_INK = builtinManifest({
  styleId: 'character.ink',
  type: 'character',
  name: 'Ink',
  description: 'A black cat at a desk: the pen follows the cursor, a paw presses the keys.',
  box: BOX,
  place: { x: 1520, y: 520 },
  params: [
    colour('body', 'Body', '#16171c', 'Cat'),
    colour('outline', 'Outline', '#a9b6c4', 'Cat'),
    colour('eyes', 'Eyes', '#f5c542', 'Cat'),
    colour('paws', 'Paws', '#dfe6ee', 'Cat'),
    colour('desk', 'Desk', '#465163', 'Desk'),
    colour('tablet', 'Tablet', '#222833', 'Desk'),
    colour('keys', 'Keys', '#c4ced9', 'Desk'),
    colour('pressed', 'Pressed key', '#ff7a3d', 'Desk'),
    colour('pen', 'Pen', '#ff7a3d', 'Desk'),
  ],
  vars: {
    ...INK_VARS,
    ...DESK_VARS,
    pupil: `${contrast(`mix(${BODY}, #14121c, 0.88)`, EYE)} >= 2.2 ? mix(${BODY}, #14121c, 0.88) : mix(${EYE}, #ffffff, 0.78)`,
  },
  root: [
    {
      type: 'group',
      id: 'ink',
      scale: BOX.width / VIEW.width,
      origin: [0, 0],
      children: [
        {
          type: 'group',
          id: 'drawing',
          x: -VIEW.x,
          y: -VIEW.y,
          children: [tail(), ...deskNodes(), hitMarks(), ...cat(), pen()],
        },
      ],
    },
  ],
});
