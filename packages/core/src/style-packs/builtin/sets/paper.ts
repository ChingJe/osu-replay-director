/**
 * What the paper sets draw with: the plates of `paper-draw.ts` in the second ink of the part
 * they are drawn for, and the text and chips that go with them.
 */

import type { StyleNode } from '../../types.ts';
import { inkRect, plate, rect } from '../paper-draw.ts';
import type { PaperPlateSpec } from '../paper-draw.ts';
import { setLabel, setText } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { PaperInk } from './paper-token-types.ts';

/** A plate of paper in the part's second ink (see `plate`). */
export function paperPlate(paper: PaperInk, id: string, spec: PaperPlateSpec): StyleNode {
  return plate(paper.secondInk, id, spec);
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

/**
 * A chip of paper that fits what is written on it: a group that hugs its `children`, with the
 * second ink's rectangle `off` px right and below the paper's (both as large as the group) and a
 * strut that holds the chip `height` high.
 */
export function paperChip(
  paper: PaperInk,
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
  const { secondInk } = paper;
  return {
    type: 'group',
    id,
    hug: true,
    padding: [0, spec.padX, 0, spec.padX],
    ...(spec.visible === undefined ? {} : { visible: spec.visible }),
    ...(spec.y === undefined ? {} : { y: spec.y }),
    children: [
      inkRect(`${id}-ink`, { width: '100%', height: '100%' }, secondInk, spec.off),
      rect(`${id}-paper`, { width: '100%', height: '100%', fill: spec.fill ?? 'theme.surface' }),
      rect(`${id}-strut`, { width: 0, height: spec.height }),
      ...spec.children,
    ],
  };
}
