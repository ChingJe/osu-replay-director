/**
 * Horns, the girl at the desk. Her head and body are pictures on one canvas, each of one colour
 * that is dyed here; the arms, which bend, and all on the desk are shapes.
 */

import type { StyleNode } from '../../types.ts';
import { builtinManifest } from '../shared.ts';
import { DESK_VARS, backEdgeLine, darkEdge, deskNodes, hitMarks } from './desk.ts';
import { armNodes, armShadow, shoulder, sleeve, sleeveInside, sleeveRim } from './horns-arm.ts';
import { HORNS_DESK } from './horns-desk.ts';
import { HORNS_VARS, MOUSE, PEN_HOLD, SWAY_CENTRE, SWAY_SINE } from './horns-motion.ts';
import { DYES, HAIR } from './horns-tones.ts';
import { DESK_ROWS, colourRow } from './params.ts';
import { penNode } from './pen.ts';
import { WITH_TABLET } from './device.ts';
import { heldMouse } from './mouse.ts';
import { EDGE_TURN } from './projection.ts';
import { EYES_SHUT } from './stance.ts';

/** The part of the drawing the element shows, in drawing units. */
const VIEW = { x: -96, y: 92, width: 1300, height: 1484 } as const;
const BOX = { width: 380, height: 434 } as const;
const CANVAS = { width: 1400, height: 1600 } as const;
/** How wide the dark line round everything on the desk is, in drawing units. */
const LINE = 3.6;
const PEN = { length: 190, width: 22, line: 3.4 } as const;

const BACK = [
  'back-inside',
  'back-inside-shade',
  'back-inside-deep',
  'back-inside-line',
  'back-hair',
  'back-hair-shade',
  'back-hair-line',
];
const BODY = ['body-fixed', 'body-inside', 'body-jacket', 'body-jacket-shade', 'body-jacket-line'];
const FRONT = [
  'front-inside',
  'front-inside-deep',
  'front-inside-line',
  'front-horns',
  'front-horn-shade',
  'front-horn-line',
  'front-hair',
  'front-hair-shade',
  'front-hair-line',
  'front-hair-light',
];
const EYES = ['eye-white', 'iris-eyes', 'iris-fixed', 'face', 'lashes', 'shut'];

const v = (name: string) => `var(--${name})`;

function picture(name: string, look: Partial<StyleNode> = {}, id = name): StyleNode {
  const dye = DYES[name] ?? DYES[name.slice(name.indexOf('-') + 1)];
  return { type: 'image', id, src: name, ...CANVAS, ...dye, ...look } as StyleNode;
}

/** The head turns on the neck, which goes with the body, and nods with what the eyes follow. */
const head = (id: string, children: StyleNode[]): StyleNode => ({
  type: 'group',
  id,
  origin: [690, 940],
  rotate: `5 + (${v('hu')} - 0.45) * 3`,
  translate: [
    `0.8 * (${v('sdx')} + 190.05 * ${SWAY_SINE})`,
    `0.8 * (${v('sdy')} + 1.6 * ${SWAY_SINE})`,
  ],
  children: [
    {
      type: 'group',
      id: `${id}-nod`,
      translate: [`(${v('hu')} - 0.45) * 10`, `58 + (${v('hv')} - 0.4) * 8 + ${v('press')} * 3`],
      children,
    },
  ],
});

const body = (id: string): StyleNode => ({
  type: 'group',
  id,
  origin: [SWAY_CENTRE[0], SWAY_CENTRE[1]],
  rotate: v('sa'),
  translate: [v('sdx'), v('sdy')],
  children: BODY.map((name) => picture(name, {}, `${id}-${name.slice('body-'.length)}`)),
});

/** What of `children` lies on one side of the back edge of the desk. */
function besideEdge(id: string, side: 'behind' | 'on', children: StyleNode[]): StyleNode {
  const [x, y] = HORNS_DESK.at;
  const [width, height] = [1600, 900];
  // The cut is rough: behind the edge it is under the middle of the line along it.
  const up = side === 'behind' ? height + darkEdge(LINE).above : 0;
  return {
    type: 'group',
    id,
    x: x - width / 2,
    y: y - up,
    width,
    height,
    origin: [width / 2, up],
    rotate: EDGE_TURN,
    clip: true,
    children: [
      {
        type: 'group',
        id: `${id}-upright`,
        x: width / 2,
        y: up,
        origin: [0, 0],
        rotate: -EDGE_TURN,
        children: [{ type: 'group', id: `${id}-drawing`, x: -x, y: -y, children }],
      },
    ],
  };
}

/** How far to both sides of the middle the body reaches where the desk hides it. */
const WAIST = 108;

/** The line of the desk over the end of the body. */
const edgeLine: StyleNode = {
  type: 'group',
  id: 'desk-back',
  x: HORNS_DESK.at[0],
  y: HORNS_DESK.at[1],
  origin: [0, 0],
  rotate: EDGE_TURN,
  children: [
    backEdgeLine(HORNS_DESK, 'desk-back-line', `${v('sdx')} - ${WAIST}`, `${v('sdx')} + ${WAIST}`, {
      line: LINE,
    }),
  ],
};

const iris: StyleNode = {
  type: 'group',
  id: 'irises',
  translate: [`(${v('eu')} - 0.85) * 15`, `(${v('ev')} - 0.2) * 9`],
  children: [picture('iris-eyes'), picture('iris-fixed')],
};

/** The irises lie under the face, which has holes for the eyes, and under the lids that fill them. */
const face: StyleNode[] = [
  picture('eye-white'),
  iris,
  picture('face'),
  picture('lashes', { visible: `not (${EYES_SHUT})` }),
  picture('shut', { visible: EYES_SHUT }),
];

/**
 * The body is drawn twice, behind the desk and again over the arms where they come out of it;
 * between the two, what lies on the desk.
 */
const drawing: StyleNode[] = [
  head('head-back', [
    picture('rim', { visible: `luma(${HAIR}) < 0.06` }),
    ...BACK.map((name) => picture(name)),
  ]),
  body('body-behind'),
  ...deskNodes(HORNS_DESK, { line: LINE }),
  besideEdge('shadows', 'on', [armShadow('p'), armShadow('k')]),
  hitMarks(HORNS_DESK),
  heldMouse({ ...MOUSE, line: LINE }),
  shoulder('line'),
  sleeveRim('p'),
  sleeveRim('k'),
  besideEdge('body-front', 'behind', [body('body')]),
  edgeLine,
  sleeveInside('p'),
  sleeveInside('k'),
  ...armNodes('k'),
  ...armNodes('p'),
  shoulder('cloth'),
  sleeve('p'),
  sleeve('k'),
  head('head-front', [
    ...face,
    ...FRONT.map((name) => picture(name)),
    picture('lashes', { visible: `not (${EYES_SHUT})`, opacity: 0.35 }, 'lashes-through-hair'),
  ]),
  {
    ...penNode(`${v('pHx')} + ${PEN_HOLD}`, `${v('pHy')} + ${PEN_HOLD}`, PEN),
    visible: WITH_TABLET,
  },
];

export const CHARACTER_HORNS = builtinManifest({
  styleId: 'character.horns',
  type: 'character',
  name: 'Horns',
  description: 'A girl with horns at a desk: the pen follows the cursor, a hand presses the keys.',
  box: BOX,
  place: { x: 1520, y: 520 },
  params: [
    colourRow('hair', 'Hair', '#25262e', 'Girl'),
    colourRow('inside', 'Hair inside', '#d8344c', 'Girl'),
    colourRow('eyes', 'Eyes', '#d8344c', 'Girl'),
    colourRow('jacket', 'Jacket', '#e4e8ef', 'Girl'),
    colourRow('horns', 'Horns', '#d8344c', 'Girl'),
    ...DESK_ROWS,
  ],
  assets: Object.fromEntries(
    ['rim', ...BACK, ...BODY, ...EYES, ...FRONT].map((name) => [
      name,
      { file: `images/${name}.png` },
    ]),
  ),
  vars: { ...HORNS_VARS, ...DESK_VARS },
  root: [
    {
      type: 'group',
      id: 'horns',
      scale: BOX.width / VIEW.width,
      origin: [0, 0],
      // All she does is inside; the transparent borders of the pictures are not.
      width: VIEW.width,
      height: VIEW.height,
      clip: true,
      children: [{ type: 'group', id: 'drawing', x: -VIEW.x, y: -VIEW.y, children: drawing }],
    },
  ],
});
