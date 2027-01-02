/** How Ink moves, from the frame alone: each front leg is two bones of fixed length. */

import { keyTop, penPlane } from './desk.ts';
import { INK_DESK } from './ink-desk.ts';
import { legEdgeVars } from './ink-outline.ts';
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

/** The place on the tablet, 0 to 1 across and forward, the pen rests on with no cursor. */
const REST = { u: 0.42, v: 0.5 } as const;

const v = (name: string) => `var(--${name})`;
const n = (x: number) => `${Math.round(x * 1000) / 1000}`;

/**
 * The variables of one leg (`p` the pen's, `k` the key's), from its paw's middle (`Hx`, `Hy`): from
 * the paw to the shoulder (`Dx`, `Dy`, `L` long; the shoulder slides along its line on the body's
 * side so that the leg stays nearly straight), and those of the leg's outer edge.
 */
function legVars(leg: 'p' | 'k', line: readonly [Point, Point]): Record<string, string> {
  const [start, end] = line;
  const along = [end[0] - start[0], end[1] - start[1]] as const;
  const squared = along[0] ** 2 + along[1] ** 2;
  const dirX = `(${n(along[0])} - (${n(along[1])}) * ${v('ls')})`;
  const dirY = `(${n(along[1])} + (${n(along[0])}) * ${v('ls')})`;
  const dx = n(start[0] - LEAN_CENTRE[0]);
  const dy = n(start[1] - LEAN_CENTRE[1]);
  const own = (x: string) => v(`${leg}${x}`);
  const root = `${own('B')} * ${own('B')} - ${squared} * (${own('Fx')} * ${own('Fx')} + ${own('Fy')} * ${own('Fy')} - ${REACH * REACH})`;
  const vars = {
    Fx: `${start[0]} - (${dy}) * ${v('ls')} + ${v('ldx')} - ${own('Hx')}`,
    Fy: `${start[1]} + (${dx}) * ${v('ls')} + ${v('ldy')} - ${own('Hy')}`,
    B: `${own('Fx')} * ${dirX} + ${own('Fy')} * ${dirY}`,
    T: `${root} > 0 ? clamp((0 - ${own('B')} - sqrt(${root})) / ${squared}, 0, 1) : 1`,
    Dx: `${own('Fx')} + ${own('T')} * ${dirX}`,
    Dy: `${own('Fy')} + ${own('T')} * ${dirY}`,
    L: `clamp(sqrt(${own('Dx')} * ${own('Dx')} + ${own('Dy')} * ${own('Dy')}), ${SHORTEST}, ${LONGEST})`,
    ...legEdgeVars(leg, `sqrt(max(0, ${BONE * BONE} - ${own('L')} * ${own('L')} / 4))`),
  };
  return Object.fromEntries(Object.entries(vars).map(([name, value]) => [`${leg}${name}`, value]));
}

const smoothstep = (t: string) => `ease(${t}, ease-in-out)`;

const KEY_FIRST = keyTop(INK_DESK, 0, 4);
const KEY_SECOND = keyTop(INK_DESK, 1, 4);
const KEY_MIDDLE: Point = [(KEY_FIRST[0] + KEY_SECOND[0]) / 2, (KEY_FIRST[1] + KEY_SECOND[1]) / 2];
const KEY_REST: Point = [KEY_MIDDLE[0] + 44, KEY_MIDDLE[1] - 84];

/** Longer ago than anything here looks back, ms. */
const LONG_AGO = 10_000_000;
const since = (k: 1 | 2, way: 'Down' | 'Up') => `(k${k}.since${way} ?? ${LONG_AGO})`;

/** How long the paw takes from between the keys to the one still held, ms. */
const GLIDE = 90;
/** How far the paw still is from key `k` towards the other one, let go of while `k` was held. */
const stillAway = (k: 1 | 2) => {
  const letGo = since(k === 1 ? 2 : 1, 'Up');
  return `(${letGo} < ${since(k, 'Down')} ? 0.5 * (1 - ${smoothstep(`${letGo} / ${GLIDE}`)}) : 0)`;
};

const BOTH_HELD = 'k1.pressed == true and k2.pressed == true';
/** The paw is at the key held, and with none held at the last one it let go of. */
const AT_FIRST = `k1.pressed == true or k2.pressed != true and ${since(1, 'Up')} <= ${since(2, 'Up')}`;

/** The cat faces us: the playfield lies on the tablet turned by 180°, as its paw would move. */
const turnedAbout = (value: string, rest: number) => `(1 - (${value} ?? ${n(1 - rest * 2)})) / 2`;

const PEN_PLANE = penPlane(INK_DESK);
const onTablet = (axis: 0 | 1) =>
  `${n(PEN_PLANE.origin[axis] - PEN_HOLD)} + ${turnedAbout('cursor.x', REST.u)} * ${n(PEN_PLANE.across[axis])} + ${turnedAbout('cursor.y', REST.v)} * ${n(PEN_PLANE.down[axis])}`;

const onKeys = (axis: 0 | 1) =>
  `${n(KEY_SECOND[axis])} + ${n(KEY_FIRST[axis] - KEY_SECOND[axis])} * (0.5 + (${v('side')} - 0.5) * 0.84)`;

export const INK_VARS: Record<string, string> = {
  hu: turnedAbout(`cursorSmooth('x', 540)`, REST.u),
  hv: turnedAbout(`cursorSmooth('y', 540)`, REST.v),
  eu: turnedAbout(`cursorSmooth('x', 255)`, REST.u),
  ev: turnedAbout(`cursorSmooth('y', 255)`, REST.v),
  raw: `${BOTH_HELD} ? 0.5 : ${AT_FIRST} ? 1 - ${stillAway(1)} : ${stillAway(2)}`,
  side: `${v('raw')} + (0.5 - ${v('raw')}) * (1 - ${smoothstep(`(max(${since(1, 'Down')}, ${since(2, 'Down')}) - 110) / 110`)})`,
  press: `k1.pressed == true or k2.pressed == true ? 1 : 1 - ${smoothstep(`(since(key.up) ?? 1000) / 140`)}`,
  lift: `k1.pressed == true or k2.pressed == true ? 0 : ${smoothstep(`(since(key.up) ?? 100000) / 90`)} * (0.18 + 0.82 * ${smoothstep(`((since(key.up) ?? 100000) - 80) / 420`)})`,
  ldx: `(${v('hu')} - 0.45) * 56 - (${v('hv')} - 0.5) * 16 + (${v('side')} - 0.5) * 8`,
  ldy: `(${v('hu')} - 0.45) * 8 + (${v('hv')} - 0.5) * 10 + ${v('press')} * 6 + 2.5 * sin(time * 0.072)`,
  la: `(${v('hu')} - 0.45) * 3 - (${v('hv')} - 0.5)`,
  ls: `sin(${v('la')})`,
  pHx: onTablet(0),
  pHy: onTablet(1),
  ...legVars('p', SHOULDER_LINES[0]),
  kHx: `lerp(${onKeys(0)} + 14 + (${v('raw')} - ${v('side')}) * 14, ${n(KEY_REST[0])}, ${v('lift')})`,
  kHy: `lerp(${onKeys(1)} - 40 - (1 - ${v('press')}) * 5, ${n(KEY_REST[1])}, ${v('lift')}) - sin(180 * min(1, ${v('lift')})) * 16`,
  ...legVars('k', SHOULDER_LINES[1]),
  blinkAt: `500 + hash(fixed(floor(time / 2700), 0)) / 4294967296 * 1500`,
};
