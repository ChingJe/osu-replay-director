/** The colours of Horns that are worked out from those the user picks. */

import { line } from './tones.ts';

export const HAIR = 'var(--hair)';
export const LINING = 'var(--inside)';
const EYES = 'var(--eyes)';
export const JACKET = 'var(--jacket)';
const HORNS = 'var(--horns)';

/** `dark` on a colour too dark to be shaded further, else `plain`. */
const onDark = (colour: string, limit: number, dark: string, plain: string): string =>
  `luma(${colour}) < ${limit} ? ${dark} : ${plain}`;

export const COAT_LINE = onDark(
  JACKET,
  0.05,
  `mix(${JACKET}, #ffffff, 0.34)`,
  `mix(${JACKET}, #2a2444, 0.74)`,
);
export const COAT_SHADE = onDark(
  JACKET,
  0.03,
  `mix(${JACKET}, #ffffff, 0.126)`,
  `mix(${JACKET}, #1e1a4a, 0.42)`,
);
export const LINING_SHADE = onDark(
  LINING,
  0.03,
  `mix(${LINING}, #ffffff, 0.12)`,
  `mix(${LINING}, #7a1f62, 0.36)`,
);

/** How a white picture is coloured; `opacity` is for a shade that has to be light on a dark colour. */
export interface Dye {
  readonly tint: string;
  readonly opacity?: string;
}

const shadeOf = (colour: string, limit: number, light: number, tint: string): Dye => ({
  tint: onDark(colour, limit, '#ffffff', tint),
  opacity: onDark(colour, limit, `${light}`, '1'),
});

/** The colour of each picture that has one; the others are drawn as they are. */
export const DYES: Readonly<Record<string, Dye>> = {
  rim: { tint: `mix(${HAIR}, #e3e9f6, 0.62)` },
  inside: { tint: LINING },
  'inside-shade': shadeOf(LINING, 0.03, 0.333, '#7a1f62'),
  'inside-deep': shadeOf(LINING, 0.03, 0.333, '#401a55'),
  'inside-line': { tint: line(LINING) },
  hair: { tint: HAIR },
  'hair-shade': shadeOf(HAIR, 0.03, 0.3, '#1e1a4a'),
  'hair-line': {
    tint: onDark(HAIR, 0.02, `mix(${HAIR}, #ffffff, 0.24)`, `mix(${HAIR}, #14121c, 0.82)`),
  },
  'hair-light': { tint: `luma(${HAIR}) > 0.7 ? #ffffff : mix(${HAIR}, #eaf0ff, 0.78)` },
  eyes: { tint: EYES },
  jacket: { tint: JACKET },
  'jacket-shade': shadeOf(JACKET, 0.03, 0.3, '#1e1a4a'),
  'jacket-line': { tint: COAT_LINE },
  horns: { tint: HORNS },
  'horn-shade': shadeOf(HORNS, 0.012, 0.45, '#000000'),
  'horn-line': { tint: line(HORNS) },
};
