/** How Horns moves, from the frame alone: each arm is two bones of fixed length. */

import { HORNS_DESK } from './horns-desk.ts';
import { handOnMouse } from './mouse.ts';
import { EDGE_X, EDGE_Y } from './projection.ts';
import type { Point } from './projection.ts';
import { BLINK_VARS, STANCE_VARS, overKeys, playHand } from './stance.ts';

export type Arm = 'p' | 'k';

export const UPPER = 150;
export const FORE = 160;
const LONGEST = UPPER + FORE - 3;
const SHORTEST = FORE - UPPER + 6;
/** How far before and after the elbow the arm is an arc instead of straight. */
export const BEND = 78;
/** The shares of that arc its outline has points at, closer where it turns fastest. */
const ARC_HALF = [0.1, 0.2, 0.28, 0.35, 0.41, 0.47];
export const ARC = [...ARC_HALF, ...[...ARC_HALF].reverse().map((t) => 1 - t)];
/** The length of the arm's direction at a share of the arc, before it is made 1 long. */
export const normOf = (arm: Arm, share: number): string => {
  const near = ARC_HALF.findIndex((t) => Math.abs(t - Math.min(share, 1 - share)) < 1e-6);
  return `var(--${arm}N${near + 1})`;
};

export const HAND_HALF = 48;
export const PEN_HOLD = HAND_HALF * 2 * 0.44;
export const MOUSE = { size: 0.86, hand: HAND_HALF + 4 } as const;
const HOLDS = { hold: PEN_HOLD, onMouse: handOnMouse(MOUSE.size, MOUSE.hand) };
export const SWAY_CENTRE: Point = [690, 1180];

const v = (name: string) => `var(--${name})`;
const n = (x: number) => `${Math.round(x * 1000) / 1000}`;

/** A point of the body drawn upright, as she sits: along the desk's edge, leaning to the front. */
const seated = ([x, y]: Point): Point => [
  x - (y - 1000) * 0.16,
  y + ((x - 690) * EDGE_Y * 0.92) / EDGE_X,
];

export const SWAY_SINE = `sin(${v('sa')})`;

const swayed = (point: Point, axis: 0 | 1): string => {
  const at = seated(point);
  const [x, y] = [at[0] - SWAY_CENTRE[0], at[1] - SWAY_CENTRE[1]];
  return axis === 0
    ? `${n(at[0])} + ${v('sdx')} - (${n(y)}) * ${SWAY_SINE}`
    : `${n(at[1])} + ${v('sdy')} + (${n(x)}) * ${SWAY_SINE}`;
};

/**
 * One arm from its hand (`H`) and shoulder (`A`): the directions of its bones (`U`, `V`), the cosine
 * of its bend (`C`) and the norms of its arc. A hand out of reach draws the shoulder after it.
 */
function armVars(arm: Arm, shoulder: Point, reach: number, sink = ''): Record<string, string> {
  const own = (x: string) => v(`${arm}${x}`);
  const side = arm === 'p' ? 1 : -1;
  const out = [`(${-side} * ${own('Xy')})`, `(${side} * ${own('Xx')})`] as const;
  const upper = (axis: 0 | 1) =>
    `(${own(axis === 0 ? 'Xx' : 'Xy')} * ${own('F')} + ${out[axis]} * ${own('O')}) / ${UPPER}`;
  const fore = (axis: 0 | 1) =>
    `(${own(axis === 0 ? 'Xx' : 'Xy')} * (${own('L')} - ${own('F')}) - ${out[axis]} * ${own('O')}) / ${FORE}`;
  const vars: Record<string, string> = {
    Ax: `lerp(${swayed(shoulder, 0)}, ${own('Hx')}, ${reach})`,
    Ay: `lerp(${swayed(shoulder, 1)}${sink}, ${own('Hy')}, ${reach})`,
    D: `max(1, sqrt((${own('Hx')} - ${own('Ax')}) * (${own('Hx')} - ${own('Ax')}) + (${own('Hy')} - ${own('Ay')}) * (${own('Hy')} - ${own('Ay')})))`,
    Xx: `(${own('Hx')} - ${own('Ax')}) / ${own('D')}`,
    Xy: `(${own('Hy')} - ${own('Ay')}) / ${own('D')}`,
    L: `clamp(${own('D')}, ${SHORTEST}, ${LONGEST})`,
    F: `(${UPPER ** 2 - FORE ** 2} + ${own('L')} * ${own('L')}) / (2 * ${own('L')})`,
    O: `sqrt(max(0, ${UPPER ** 2} - ${own('F')} * ${own('F')}))`,
    Ux: upper(0),
    Uy: upper(1),
    Vx: fore(0),
    Vy: fore(1),
    C: `${own('Ux')} * ${own('Vx')} + ${own('Uy')} * ${own('Vy')}`,
  };
  ARC_HALF.forEach((t, i) => {
    vars[`N${i + 1}`] = `sqrt(${n(t ** 2 + (1 - t) ** 2)} + ${n(2 * t * (1 - t))} * ${own('C')})`;
  });
  return Object.fromEntries(Object.entries(vars).map(([name, value]) => [`${arm}${name}`, value]));
}

const PEN_SHOULDER: Point = [590, 1066];
/** The share of the way to the hand that the shoulder goes along. */
const PULL = 0.05;

const edgeBelow = (x: number): number =>
  HORNS_DESK.at[1] + ((x - HORNS_DESK.at[0]) * EDGE_Y) / EDGE_X;

export const HORNS_VARS: Record<string, string> = {
  ...STANCE_VARS,
  sdx: `(${v('hu')} - 0.45) * 62 - (${v('hv')} - 0.5) * 20 + (${v('side')} - 0.5) * 8`,
  sdy: `(${v('hu')} - 0.45) * 10 + (${v('hv')} - 0.5) * 12 + ${v('press')} * 3`,
  sa: `(${v('hu')} - 0.45) * 4.4 - (${v('hv')} - 0.5) * 1.6`,
  pHx: playHand(HORNS_DESK, HOLDS, 0),
  pHy: playHand(HORNS_DESK, HOLDS, 1),
  ...armVars('p', PEN_SHOULDER, PULL),
  pZx: `(${v('pAx')} - ${PULL} * ${v('pHx')}) / ${1 - PULL} - ${v('pHx')} + ${v('pXx')} * ${v('pL')}`,
  pZy: `(${v('pAy')} - ${PULL} * ${v('pHy')}) / ${1 - PULL} - ${v('pHy')} + ${v('pXy')} * ${v('pL')}`,
  kHx: `lerp(${overKeys(HORNS_DESK, 0)} + 6 + (${v('raw')} - ${v('side')}) * 14, lerp(716, 768, ${v('hu')}) + ${v('sdx')} * 0.5, ${v('lift')})`,
  kHy: `lerp(${overKeys(HORNS_DESK, 1)} - 26 - (1 - ${v('press')}) * 5, ${n(edgeBelow(740))} + lerp(62, 52, ${v('hu')}), ${v('lift')}) - sin(180 * min(1, ${v('lift')})) * 16`,
  ...armVars('k', [790, 1066], 0.04, ` + ${v('press')} * 5`),
  ...BLINK_VARS,
};
