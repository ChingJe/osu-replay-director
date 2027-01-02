/**
 * What Horns is coloured with. Every colour the user picks has a channel, and each of its darker
 * and lighter tones is a share of that and of a second channel the style tints by a rule of its own.
 */

import { solid } from '../drawing/tree.ts';
import type { Tone } from '../drawing/tree.ts';

/** The tones of a strand of hair. */
export interface HairTones {
  readonly base: Tone;
  readonly shade: Tone;
  readonly deep: Tone;
  readonly line: Tone;
}

export const HAIR: HairTones & { readonly light: Tone } = {
  base: { hair: 1 },
  shade: { hair: 0.6, hairShade: 0.4 },
  deep: { hair: 0.32, hairShade: 0.68 },
  line: { hairLine: 1 },
  light: { hairLight: 1 },
};

/** The hair on the inside of the bob. */
export const INSIDE: HairTones = {
  base: { inside: 1 },
  shade: { inside: 0.64, insideShade: 0.36 },
  deep: { inside: 0.4, insideDeep: 0.6 },
  line: { insideLine: 1 },
};

export const HORN = {
  base: { horns: 1 },
  tip: { horns: 0.94, hornShade: 0.06 },
  shade: { horns: 0.8, hornShade: 0.2 },
  line: { hornLine: 1 },
} as const;

export const JACKET = {
  base: { jacket: 1 },
  shade: { jacket: 0.58, jacketShade: 0.42 },
  line: { jacketLine: 1 },
} as const;

const iris = (share: number, other: string): Tone => ({ eyes: 1 - share, [other]: share });
const darkIris = (share: number): Tone => iris(share, '#1c0620');

export const IRIS = {
  rim: darkIris(0.72),
  top: darkIris(0.8),
  pupil: darkIris(0.84),
  upper: darkIris(0.74),
  middle: darkIris(0.4),
  light: darkIris(0.14),
  base: { eyes: 1 },
  foot: iris(0.5, '#ffd9a8'),
  glow: iris(0.68, '#ffe3a0'),
  ring: iris(0.45, '#ffffff'),
  crescent: solid('#fff0d2'),
} as const;

export const SKIN = {
  base: solid('#fdf0ea'),
  shade: solid('#f0bdb6'),
  deep: solid('#cf8391'),
  line: solid('#7b3d4d'),
} as const;

export const SHIRT = {
  base: solid('#f7f5f8'),
  shade: solid('#c3c1d6'),
  line: solid('#4a4663'),
  choker: solid('#373545'),
  buckle: solid('#e8d9a8'),
} as const;
