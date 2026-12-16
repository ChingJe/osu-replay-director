/**
 * What the paper sets draw with: the plates of `paper-draw.ts` in the set's second ink, and the
 * text and chips that go with them. A set that has no paper palette cannot draw these.
 */

import type { StyleNode } from '../../types.ts';
import { plate, rect } from '../paper-draw.ts';
import type { PlateSpec } from '../paper-draw.ts';
import { setLabel, setText } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { PaperPalette } from './paper-token-types.ts';

/** The paper palette of the set; a set that has none cannot draw a paper plate. */
export function paperPalette(tokens: SetTokens): PaperPalette {
  const { paper } = tokens.palette;
  if (paper === undefined) throw new Error(`The ${tokens.id} set has no paper to draw on`);
  return paper;
}

/** A plate of paper in the set's second ink (see `plate`). */
export function paperPlate(tokens: SetTokens, id: string, spec: PlateSpec): StyleNode {
  return plate(paperPalette(tokens).secondInk, id, spec);
}

/** A number of a paper set: its numbers' font and weight, in the text colour unless `colour`. */
export function paperNumber(
  tokens: SetTokens,
  spec: Omit<Parameters<typeof setText>[1], 'weight' | 'shadow'> & { readonly weight?: number },
): StyleNode {
  return setText(tokens, { ...spec, weight: spec.weight ?? tokens.numberWeight, shadow: false });
}

/** A small label of a paper set, `size` px high, in the muted colour unless `colour`. */
export function paperLabel(
  tokens: SetTokens,
  size: number,
  spec: Omit<Parameters<typeof setLabel>[1], 'size'>,
): StyleNode {
  return setLabel(tokens, { ...spec, size });
}

/** A point list with each coordinate to 3 decimals, as the stars of the paper sets are written. */
export function rounded(points: readonly (readonly [number, number])[]): [number, number][] {
  return points.map(([x, y]) => [Number(x.toFixed(3)), Number(y.toFixed(3))]);
}

/**
 * A chip of paper that fits what is written on it: a group that hugs its `children`, with the
 * second ink's rectangle `off` px right and below the paper's (both as large as the group) and a
 * strut that holds the chip `height` high.
 */
export function paperChip(
  tokens: SetTokens,
  id: string,
  spec: {
    readonly height: number;
    readonly padX: number;
    readonly off: number;
    readonly children: readonly StyleNode[];
    readonly fill?: string;
    readonly visible?: string;
    readonly y?: number;
  },
): StyleNode {
  const { secondInk } = paperPalette(tokens);
  return {
    type: 'group',
    id,
    hug: true,
    padding: [0, spec.padX, 0, spec.padX],
    ...(spec.visible === undefined ? {} : { visible: spec.visible }),
    ...(spec.y === undefined ? {} : { y: spec.y }),
    children: [
      rect(`${id}-ink`, {
        x: spec.off,
        y: spec.off,
        width: '100%',
        height: '100%',
        fill: secondInk,
      }),
      rect(`${id}-paper`, { width: '100%', height: '100%', fill: spec.fill ?? 'theme.surface' }),
      rect(`${id}-strut`, { width: 0, height: spec.height }),
      ...spec.children,
    ],
  };
}
