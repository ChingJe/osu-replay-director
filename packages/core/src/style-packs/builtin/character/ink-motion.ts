/** How Ink moves, from the frame alone: each front leg is two bones of fixed length. */

import { keyTop } from './desk.ts';
import { INK_DESK } from './ink-desk.ts';
import { PAW_HALF, RIM, legEdgeVars } from './ink-outline.ts';
import { LEAN_CENTRE } from './ink-shapes.ts';
import { handOnMouse } from './mouse.ts';
import type { Point } from './projection.ts';
import { BLINK_VARS, STANCE_VARS, overKeys, playHand } from './stance.ts';

const BONE = 200;
const REACH = BONE * 2 * 0.93;
const LONGEST = BONE * 2 - 3;
const SHORTEST = 6;
export const PEN_HOLD = 124 * 0.44;
/** Its hand is the paw with the outline round it. */
export const MOUSE = { size: 1, hand: PAW_HALF + RIM } as const;
const HOLDS = { hold: PEN_HOLD, onMouse: handOnMouse(MOUSE.size, MOUSE.hand) };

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

const KEY_FIRST = keyTop(INK_DESK, 0, 4);
const KEY_SECOND = keyTop(INK_DESK, 1, 4);
const KEY_MIDDLE: Point = [(KEY_FIRST[0] + KEY_SECOND[0]) / 2, (KEY_FIRST[1] + KEY_SECOND[1]) / 2];
const KEY_REST: Point = [KEY_MIDDLE[0] + 44, KEY_MIDDLE[1] - 84];

export const INK_VARS: Record<string, string> = {
  ...STANCE_VARS,
  ldx: `(${v('hu')} - 0.45) * 56 - (${v('hv')} - 0.5) * 16 + (${v('side')} - 0.5) * 8`,
  ldy: `(${v('hu')} - 0.45) * 8 + (${v('hv')} - 0.5) * 10 + ${v('press')} * 6 + 2.5 * sin(time * 0.072)`,
  la: `(${v('hu')} - 0.45) * 3 - (${v('hv')} - 0.5)`,
  ls: `sin(${v('la')})`,
  pHx: playHand(INK_DESK, HOLDS, 0),
  pHy: playHand(INK_DESK, HOLDS, 1),
  ...legVars('p', SHOULDER_LINES[0]),
  kHx: `lerp(${overKeys(INK_DESK, 0)} + 14 + (${v('raw')} - ${v('side')}) * 14, ${n(KEY_REST[0])}, ${v('lift')})`,
  kHy: `lerp(${overKeys(INK_DESK, 1)} - 40 - (1 - ${v('press')}) * 5, ${n(KEY_REST[1])}, ${v('lift')}) - sin(180 * min(1, ${v('lift')})) * 16`,
  ...legVars('k', SHOULDER_LINES[1]),
  ...BLINK_VARS,
};
