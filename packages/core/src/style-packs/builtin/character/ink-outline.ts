/** The outline of Ink below its head: the trunk down to the desk's back edge, and the front legs. */

import type { StyleNode } from '../../types.ts';
import { LEAN_CENTRE, bodySide } from './ink-shapes.ts';
import { INK_DESK } from './ink-desk.ts';
import { EDGE_TURN, EDGE_X, EDGE_Y, onEdge } from './projection.ts';

type Leg = 'p' | 'k';
type Pair = [string | number, string | number];

const { at: EDGE_AT } = INK_DESK;

const LEG_HALF = 52;
export const PAW_HALF = 62;
/** How far the outline reaches round every piece. */
export const RIM = 9;
/** How much further than its half width the slanting ends of the arched leg reach sideways. */
const SLANT = 4.1;
/** The shares of the leg, 0 the paw and 1 the shoulder, where it has narrowed from the paw. */
const WRIST = 0.19;

const v = (name: string) => `var(--${name})`;
const r = (x: number, digits = 2) => `${Number(x.toFixed(digits))}`;
const outward = (leg: Leg): -1 | 1 => (leg === 'p' ? -1 : 1);

/** The leg's share where its outer edge crosses the row `row`. */
const shareAt = (leg: Leg, row: number) =>
  `(0 - ${v(`${leg}Q`)} - sqrt(max(0, ${v(`${leg}R`)} + ${4 * row} * ${v(`${leg}P`)}))) / (2 * ${v(`${leg}P`)})`;

/**
 * A leg's outer edge lies `W * t * (1 - t)` beside the line from paw to shoulder at the share t:
 * on the row `P * t² + Q * t + O`, at `C + row * G + J * sqrt(R + 4 * row * P)` across.
 */
export function legEdgeVars(leg: Leg, elbow: string): Record<string, string> {
  const own = (x: string) => v(`${leg}${x}`);
  const side = outward(leg);
  const start = r(side * (LEG_HALF + SLANT));
  const [cos, sin] = [r(EDGE_X, 6), r(EDGE_Y, 6)];
  const turned = (x: string, y: string) => ({
    across: `(${x} * ${cos} + ${y} * ${sin})`,
    row: `(${y} * ${cos} - ${x} * ${sin})`,
  });
  const paw = turned(`(${own('Hx')} - ${EDGE_AT[0]})`, `(${own('Hy')} - ${EDGE_AT[1]})`);
  const line = turned(own('Dx'), own('Dy'));
  return {
    W: `${side * 2} * ${elbow} - (${r(side * 4 * SLANT)})`,
    O: `${paw.row} + (${start}) * ${line.across} / ${own('L')}`,
    // At 0 the row would be a straight line of t, and the crossing above has no value.
    P: `abs(${own('W')} * ${line.across}) < 1 ? 0.003 : 0 - ${own('W')} * ${line.across} / ${own('L')}`,
    Q: `${line.row} - ${own('P')}`,
    G: `${own('W')} * ${line.row} / ${own('L')} / ${own('P')}`,
    J: `(${own('P')} * ${own('G')} - ${line.across} + ${own('G')} * ${own('Q')}) / (2 * ${own('P')})`,
    C: `${paw.across} - (${start}) * ${line.row} / ${own('L')} - ${own('G')} * ${own('O')} + ${own('J')} * ${own('Q')}`,
    R: `${own('Q')} * ${own('Q')} - 4 * ${own('P')} * ${own('O')}`,
    // The shares where the leg and its shadow end, and how far the body gives way to the leg.
    Top: shareAt(leg, -80),
    Dim: `max(${WRIST + 0.01}, ${shareAt(leg, -10)})`,
    In: drawnIn(leg),
  };
}

/** How far the elbow stands out from the line from paw to shoulder, signed towards its side. */
export const elbowOf = (leg: Leg): string =>
  `(${v(`${leg}W`)} + (${r(outward(leg) * 4 * SLANT)})) / 2`;

/** `coefficient` times a variable, written to follow a sum. */
const term = (coefficient: number, name: string, digits: number): string => {
  const size = r(Math.abs(coefficient), digits);
  return size === '0' ? '' : ` ${coefficient < 0 ? '-' : '+'} ${size} * ${v(name)}`;
};

const legAcross = (leg: Leg, row: number) =>
  `${v(`${leg}C`)}${term(row, `${leg}G`, 2)} + ${v(`${leg}J`)} * sqrt(max(0, ${v(`${leg}R`)}${term(4 * row, `${leg}P`, 2)}))`;

const smoothstep = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

/** The side of the body on a row, leaning with it, `inset` further in than it is. */
function bodyAcross(leg: Leg, row: number, inset = 0): string {
  const side = outward(leg);
  const { across, slope } = bodySide(side, row);
  const [centre, centreRow] = onEdge(EDGE_AT, LEAN_CENTRE);
  return [
    r(across - side * inset),
    term(EDGE_X + slope * EDGE_Y, 'ldx', 3),
    term(EDGE_Y - slope * EDGE_X, 'ldy', 2),
    term(centreRow - row - slope * (across - centre), 'ls', 0),
  ].join('');
}

/** How far the body draws in at the desk's edge, to leave the outline there to the leg alone. */
function drawnIn(leg: Leg): string {
  const [body, own] = [bodyAcross(leg, 0), legAcross(leg, 0)];
  return `max(0, 8 + ${leg === 'p' ? `${own} - (${body})` : `${body} - (${own})`})`;
}

/** Whole steps: a row rounded in the expressions moves the outline of a leg square to the edge. */
const ROWS = 29;
const TOP_ROW = -15 * ROWS;
const ROUNDING = { p: 95, k: 45 } as const;

/** On each row the outline is whichever is further out, body or leg, rounded where they meet. */
function trunkPoint(leg: Leg, row: number): [string, number] {
  const side = outward(leg);
  const drawn = term(-side * smoothstep((row + 220) / 220), `${leg}In`, 2);
  // The leg's edge goes on above the shoulder: there it sinks into the body.
  const sunk = 40 * smoothstep((-100 - row) / 300);
  const inner = `${bodyAcross(leg, row, -sunk)}${drawn}`;
  const beyond =
    side > 0 ? `${legAcross(leg, row)} - (${inner})` : `${inner} - (${legAcross(leg, row)})`;
  const rounding = ROUNDING[leg] * Math.min(1, -row / 200) * smoothstep((row - TOP_ROW) / 170);
  const sign = side > 0 ? '+' : '-';
  const corner =
    rounding <= 0
      ? ''
      : ` ${sign} ${r(rounding / 4)} * (1 - ease(abs(${beyond}) / ${r(rounding)}, out-quad))`;
  return [`${bodyAcross(leg, row)}${drawn} ${sign} max(0, ${beyond})${corner}`, Number(r(row))];
}

const TRUNK: readonly [string, number][] = (() => {
  const rows = Array.from({ length: ROWS + 1 }, (_, i) => TOP_ROW * (1 - i / ROWS));
  return [
    ...rows.map((row) => trunkPoint('p', row)),
    ...rows.map((row) => trunkPoint('k', row)).reverse(),
  ];
})();

export const onDeskEdge = (id: string, children: StyleNode[]): StyleNode => ({
  type: 'group',
  id,
  x: EDGE_AT[0],
  y: EDGE_AT[1],
  rotate: EDGE_TURN,
  origin: [0, 0],
  children,
});

/** The body from the head down to the desk's back edge; behind the desk it goes on a little. */
export function trunk(id: string, behindDesk: boolean, look: Partial<StyleNode>): StyleNode {
  const lower = ([across]: Pair): Pair => [across, 30];
  const points = behindDesk
    ? [
        ...TRUNK.slice(0, ROWS + 1),
        lower(TRUNK[ROWS]!),
        lower(TRUNK[ROWS + 1]!),
        ...TRUNK.slice(ROWS + 1),
      ]
    : TRUNK;
  return onDeskEdge(id, [{ type: 'polygon', id: `${id}-shape`, points, ...look } as StyleNode]);
}

/** The middle of a leg where it crosses the desk's back edge, across that edge. */
export const legAtEdge = (leg: Leg): string =>
  `${legAcross(leg, 0)} - (${outward(leg) * (LEG_HALF - 6)})`;

/** A leg from its paw to just inside the body, or its shadow, along x from the paw's middle. */
export function legShape(
  leg: Leg,
  id: string,
  part: 'leg' | 'shadow',
  look: Partial<StyleNode>,
): StyleNode {
  const side = outward(leg);
  const end = v(`${leg}${part === 'leg' ? 'Top' : 'Dim'}`);
  const fixed = [0, 0.032, 0.064, 0.096, 0.128, 0.16, WRIST];
  const shares: [string, number][] = [
    ...fixed.map((t): [string, number] => [`${t}`, t]),
    ...[0.2, 0.4, 0.6, 0.8, 1].map((part): [string, number] => [
      `(${WRIST} + ${part} * (${end} - ${WRIST}))`,
      WRIST,
    ]),
  ];
  const point = (edge: 'outer' | 'inner', [t, narrowed]: [string, number]): Pair => {
    const half = LEG_HALF + SLANT + (PAW_HALF - LEG_HALF) * smoothstep(1 - narrowed / WRIST);
    const arch = edge === 'outer' ? v(`${leg}W`) : `(${v(`${leg}W`)} + ${r(side * 8 * SLANT)})`;
    return [
      `${t} * ${v(`${leg}L`)}`,
      `${r(edge === 'outer' ? side * half : -side * half)} + ${t} * (1 - ${t}) * ${arch}`,
    ];
  };
  const outer = [['-0.055', 0] as [string, number], ...shares].map((s) => point('outer', s));
  const inner = shares.slice(2).map((s) => point('inner', s));
  // Round the paw from the inner edge back to the outer one, away from the shoulder.
  const lean = Math.atan2(2 * 74, 372) * side;
  const cap = Array.from({ length: 23 }, (_, i): Pair => {
    const angle = lean + side * (-Math.PI / 2 - (Math.PI * (i + 1)) / 24);
    return [r(PAW_HALF * Math.cos(angle)), r(PAW_HALF * Math.sin(angle))].map(Number) as [
      number,
      number,
    ];
  });
  return {
    type: 'polygon',
    id,
    points: [...outer, ...inner.reverse(), ...cap],
    ...look,
  } as StyleNode;
}
