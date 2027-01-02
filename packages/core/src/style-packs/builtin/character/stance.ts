/**
 * What a character at the desk does on a frame, from the keys and the cursor alone: where the pen
 * is, which key the other hand is at, how far it is down and how far lifted.
 */

import { devicePlane, keyTop } from './desk.ts';
import { BY_MOUSE, CLICK_VARS, HAND_SINK, WITH_MOUSE } from './device.ts';
import type { DeskLayout, Point } from './projection.ts';

/** The place on the tablet, 0 to 1 across and forward, the pen rests on with no cursor. */
const REST = { u: 0.42, v: 0.5 } as const;

const v = (name: string) => `var(--${name})`;
const n = (x: number) => `${Math.round(x * 1000) / 1000}`;

const smoothstep = (t: string) => `ease(${t}, ease-in-out)`;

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

/** A character faces us: the playfield lies on the tablet turned by 180°, as its hand would move. */
const turnedAbout = (value: string, rest: number) => `(1 - (${value} ?? ${n(1 - rest * 2)})) / 2`;

/**
 * Where the middle of the hand that plays is: `hold` left of the pen's tip and as far above, or
 * `onMouse` from the mouse's sensor.
 */
export function playHand(
  layout: DeskLayout,
  { hold, onMouse }: { readonly hold: number; readonly onMouse: Point },
  axis: 0 | 1,
): string {
  const place = (device: 'tablet' | 'mouse', from: number) => {
    const plane = devicePlane(layout, device);
    return `${n(plane.origin[axis] + from)} + ${turnedAbout('cursor.x', REST.u)} * ${n(plane.across[axis])} + ${turnedAbout('cursor.y', REST.v)} * ${n(plane.down[axis])}`;
  };
  const sink = axis === 1 ? ` + ${HAND_SINK}` : '';
  return `${WITH_MOUSE} ? ${place('mouse', onMouse[axis])}${sink} : ${place('tablet', -hold)}`;
}

/** The place between the tops of the keys the hand over them is at. */
export function overKeys(layout: DeskLayout, axis: 0 | 1): string {
  const [first, second]: Point[] = [keyTop(layout, 0, 4), keyTop(layout, 1, 4)];
  return `${n(second![axis])} + ${n(first![axis] - second![axis])} * (0.5 + (${v('side')} - 0.5) * 0.84)`;
}

/** The smoothed cursor for the body (`hu`, `hv`) and the gaze (`eu`, `ev`), and the key hand. */
export const STANCE_VARS: Record<string, string> = {
  ...CLICK_VARS,
  hu: turnedAbout(`cursorSmooth('x', 540)`, REST.u),
  hv: turnedAbout(`cursorSmooth('y', 540)`, REST.v),
  eu: turnedAbout(`cursorSmooth('x', 255)`, REST.u),
  ev: turnedAbout(`cursorSmooth('y', 255)`, REST.v),
  raw: `${BY_MOUSE} ? 0.5 : ${BOTH_HELD} ? 0.5 : ${AT_FIRST} ? 1 - ${stillAway(1)} : ${stillAway(2)}`,
  side: `${v('raw')} + (0.5 - ${v('raw')}) * (1 - ${smoothstep(`(max(${since(1, 'Down')}, ${since(2, 'Down')}) - 110) / 110`)})`,
  press: `${BY_MOUSE} ? 0 : k1.pressed == true or k2.pressed == true ? 1 : 1 - ${smoothstep(`(since(key.up) ?? 1000) / 140`)}`,
  lift: `${BY_MOUSE} ? 1 : k1.pressed == true or k2.pressed == true ? 0 : ${smoothstep(`(since(key.up) ?? 100000) / 90`)} * (0.18 + 0.82 * ${smoothstep(`((since(key.up) ?? 100000) - 80) / 420`)})`,
};

export const BLINK_VARS: Record<string, string> = {
  blinkAt: `500 + hash(fixed(floor(time / 2700), 0)) / 4294967296 * 1500`,
};
/** Whether the eyes are shut on a frame: once every 2.7 s, for 120 ms. */
export const EYES_SHUT = `mod(time, 2700) >= ${v('blinkAt')} and mod(time, 2700) < ${v('blinkAt')} + 120`;
