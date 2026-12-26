/** How Ink moves, from the frame alone: each front leg is two bones of fixed length. */

import { PEN_PLANE, keyTop } from './desk.ts';
import { LEAN_CENTRE } from './ink-shapes.ts';
import type { Point } from './projection.ts';

const BONE = 200;
const REACH = BONE * 2 * 0.93;
const LONGEST = BONE * 2 - 3;
const SHORTEST = 6;
export const PEN_HOLD = 124 * 0.44;

const SHOULDER_LINES: readonly [readonly [Point, Point], readonly [Point, Point]] = [
  [
    [712, 720],
    [648, 960],
  ],
  [
    [1256, 760],
    [1282, 1000],
  ],
];

/** The playfield point the pen rests on when there is no cursor, 0 to 1 across and down. */
const REST = { u: 0.42, v: 0.5 } as const;

const v = (name: string) => `var(--${name})`;
const n = (x: number) => `${Math.round(x * 1000) / 1000}`;

function leaned(point: Point): [string, string] {
  const dx = point[0] - LEAN_CENTRE[0];
  const dy = point[1] - LEAN_CENTRE[1];
  return [
    `${LEAN_CENTRE[0]} + ${n(dx)} * ${v('lc')} - (${n(dy)}) * ${v('ls')} + ${v('ldx')}`,
    `${LEAN_CENTRE[1]} + ${n(dx)} * ${v('ls')} + (${n(dy)}) * ${v('lc')} + ${v('ldy')}`,
  ];
}

/**
 * The variables of one leg (`p` the pen's, `k` the key's), from its paw's middle (`Hx`, `Hy`): the
 * shoulder (`Sx`, `Sy`), how far it is from the paw (`L`), the angle from the paw to it (`A`) and
 * how far the elbow stands out (`E`, signed: the pen leg's elbow bends out to the left).
 */
function legVars(
  leg: 'p' | 'k',
  line: readonly [Point, Point],
  out: -1 | 1,
): Record<string, string> {
  const [start, end] = line;
  const along = [end[0] - start[0], end[1] - start[1]] as const;
  const squared = along[0] ** 2 + along[1] ** 2;
  const dirX = `(${n(along[0])} * ${v('lc')} - (${n(along[1])}) * ${v('ls')})`;
  const dirY = `(${n(along[0])} * ${v('ls')} + (${n(along[1])}) * ${v('lc')})`;
  const [px, py] = leaned(start);
  const name = (x: string) => `${leg}${x}`;
  return {
    [name('Px')]: px,
    [name('Py')]: py,
    [name('Fx')]: `${v(name('Px'))} - ${v(name('Hx'))}`,
    [name('Fy')]: `${v(name('Py'))} - ${v(name('Hy'))}`,
    [name('B')]: `${v(name('Fx'))} * ${dirX} + ${v(name('Fy'))} * ${dirY}`,
    [name('C')]:
      `${v(name('Fx'))} * ${v(name('Fx'))} + ${v(name('Fy'))} * ${v(name('Fy'))} - ${REACH * REACH}`,
    [name('T')]:
      `${v(name('B'))} * ${v(name('B'))} - ${squared} * ${v(name('C'))} > 0 ? clamp((0 - ${v(name('B'))} - sqrt(${v(name('B'))} * ${v(name('B'))} - ${squared} * ${v(name('C'))})) / ${squared}, 0, 1) : 1`,
    [name('Sx')]: `${v(name('Px'))} + ${v(name('T'))} * ${dirX}`,
    [name('Sy')]: `${v(name('Py'))} + ${v(name('T'))} * ${dirY}`,
    [name('L')]:
      `clamp(sqrt((${v(name('Sx'))} - ${v(name('Hx'))}) * (${v(name('Sx'))} - ${v(name('Hx'))}) + (${v(name('Sy'))} - ${v(name('Hy'))}) * (${v(name('Sy'))} - ${v(name('Hy'))})), ${SHORTEST}, ${LONGEST})`,
    [name('A')]:
      `atan2(${v(name('Sy'))} - ${v(name('Hy'))}, ${v(name('Sx'))} - ${v(name('Hx'))}) ?? 0`,
    [name('E')]:
      `${out < 0 ? '0 - ' : ''}sqrt(max(0, ${BONE * BONE} - ${v(name('L'))} * ${v(name('L'))} / 4))`,
  };
}

const smoothstep = (t: string) => `ease(${t}, ease-in-out)`;

const KEY_LEFT = keyTop(0, 4);
const KEY_RIGHT = keyTop(1, 4);
const KEY_MIDDLE: Point = [(KEY_LEFT[0] + KEY_RIGHT[0]) / 2, (KEY_LEFT[1] + KEY_RIGHT[1]) / 2];
const KEY_REST: Point = [KEY_MIDDLE[0] + 52, KEY_MIDDLE[1] - 96];

/**
 * The longest a key's last press is counted back, ms. A glide of the count over this window gives
 * the time since its last press exactly while one press is in the window, and less with more.
 */
const PRESS_MEMORY = 240;

const sinceDown = (k: 1 | 2) =>
  `k${k}.count == null ? ${PRESS_MEMORY} : clamp((transition(k${k}.count, ${PRESS_MEMORY}, linear) - k${k}.count + 1) * ${PRESS_MEMORY}, 0, ${PRESS_MEMORY})`;

export const INK_VARS: Record<string, string> = {
  u: `cursor.x == null ? ${REST.u} : clamp((cursor.x + 1) / 2, -0.03, 1.03)`,
  v: `cursor.y == null ? ${REST.v} : clamp((cursor.y + 1) / 2, -0.04, 1.04)`,
  hu: `clamp(((cursorSmooth('x', 540) ?? ${REST.u * 2 - 1}) + 1) / 2, 0, 1)`,
  hv: `clamp(((cursorSmooth('y', 540) ?? ${REST.v * 2 - 1}) + 1) / 2, 0, 1)`,
  eu: `clamp(((cursorSmooth('x', 255) ?? ${REST.u * 2 - 1}) + 1) / 2, 0, 1)`,
  ev: `clamp(((cursorSmooth('y', 255) ?? ${REST.v * 2 - 1}) + 1) / 2, 0, 1)`,
  s1: sinceDown(1),
  s2: sinceDown(2),
  raw: `k1.pressed == true and k2.pressed == true ? (${v('s1')} > ${v('s2')} ? 0.5 * ${smoothstep(`min(${v('s1')}, ${v('s2')}) / 45`)} : 1 - 0.5 * ${smoothstep(`min(${v('s1')}, ${v('s2')}) / 45`)}) : k1.pressed == true ? 0 : k2.pressed == true ? 1 : ${v('s1')} <= ${v('s2')} ? 0 : 1`,
  side: `${v('raw')} + (0.5 - ${v('raw')}) * (1 - ${smoothstep(`(max(${v('s1')}, ${v('s2')}) - 110) / 110`)})`,
  press: `k1.pressed == true or k2.pressed == true ? 1 : 1 - ${smoothstep(`(since(key.up) ?? 1000) / 140`)}`,
  lift: `k1.pressed == true or k2.pressed == true ? 0 : ${smoothstep(`(since(key.up) ?? 100000) / 90`)} * (0.18 + 0.82 * ${smoothstep(`((since(key.up) ?? 100000) - 80) / 420`)})`,
  ldx: `(${v('hu')} - 0.45) * 56 - (${v('hv')} - 0.5) * 16 + (${v('side')} - 0.5) * 8`,
  ldy: `(${v('hu')} - 0.45) * 8 + (${v('hv')} - 0.5) * 10 + ${v('press')} * 6 + 2.5 * sin(time * 0.072)`,
  la: `(${v('hu')} - 0.45) * 3 - (${v('hv')} - 0.5)`,
  lc: `cos(${v('la')})`,
  ls: `sin(${v('la')})`,
  pHx: `${n(PEN_PLANE.origin[0] - PEN_HOLD)} + ${v('u')} * ${n(PEN_PLANE.across[0])} + ${v('v')} * ${n(PEN_PLANE.down[0])}`,
  pHy: `${n(PEN_PLANE.origin[1] - PEN_HOLD)} + ${v('u')} * ${n(PEN_PLANE.across[1])} + ${v('v')} * ${n(PEN_PLANE.down[1])}`,
  ...legVars('p', SHOULDER_LINES[0], -1),
  onX: `${n(KEY_LEFT[0])} + ${n(KEY_RIGHT[0] - KEY_LEFT[0])} * (0.5 + (${v('side')} - 0.5) * 0.84) + 14 + (${v('raw')} - ${v('side')}) * 14`,
  onY: `${n(KEY_LEFT[1])} + ${n(KEY_RIGHT[1] - KEY_LEFT[1])} * (0.5 + (${v('side')} - 0.5) * 0.84) - 40 - (1 - ${v('press')}) * 5`,
  kHx: `${v('onX')} + (${n(KEY_REST[0])} - ${v('onX')}) * ${v('lift')}`,
  kHy: `${v('onY')} + (${n(KEY_REST[1])} - ${v('onY')}) * ${v('lift')} - sin(180 * min(1, ${v('lift')})) * 16`,
  ...legVars('k', SHOULDER_LINES[1], 1),
  blinkAt: `500 + hash(fixed(floor(time / 2700), 0)) / 4294967296 * 1500`,
};
