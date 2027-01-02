/** What a character plays with: a tablet and a pen, or a mouse on its pad. */

import type { StyleParam } from '../../types.ts';

export const DEVICE_ROW: StyleParam = {
  key: 'device',
  kind: 'enum',
  label: 'Device',
  default: 'tablet',
  choices: [
    { value: 'tablet', label: 'Tablet' },
    { value: 'mouse', label: 'Mouse' },
  ],
  group: 'Desk',
};

export const WITH_MOUSE = `var(--device) == 'mouse'`;
export const WITH_TABLET = `var(--device) != 'mouse'`;

/**
 * 0 while the other hand has the keys, 1 when the mouse's own buttons click, 2 while one is held.
 * Keys are named after the mouse's buttons only in a stable play in which nothing else clicked.
 */
export const CLICK_VARS = {
  click: `${WITH_MOUSE} and k1.label == 'M1' ? (k1.pressed == true or k2.pressed == true ? 2 : 1) : 0`,
} as const;
export const BY_MOUSE = 'var(--click) > 0';
/** How far the hand goes down with the button it holds, in drawing units. */
export const HAND_SINK = '(var(--click) == 2 ? 3 : 0)';
export const clickShown = (key: 1 | 2): string => `${BY_MOUSE} and k${key}.pressed == true`;
