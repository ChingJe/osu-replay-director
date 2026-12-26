import type { StyleNode, StylePackManifest } from '../../../types.ts';
import type { SetBox } from '../geometry.ts';
import type { SetVariant } from '../tokens.ts';
import type { PairTokens } from '../variant-token-types.ts';

export type PairShape = 'horizontal' | 'vertical';

/** Where the styles stand in a video of two plays, px of its frame: those of the left or top play. */
export const PAIR_BOXES = {
  horizontal: {
    comparison: { x: 38, y: 154, width: 1844, height: 892 },
    playerInfo: { x: 28, y: 18, width: 602, height: 116 },
    accuracy: { x: 36, y: 968, width: 476, height: 44 },
    mapInfo: { x: 680, y: 26, width: 560, height: 92 },
  },
  vertical: {
    comparison: { x: 198, y: 889.7, width: 684, height: 150 },
    playerInfo: { x: 200, y: 197, width: 680, height: 56 },
    accuracy: { x: 200, y: 249, width: 680, height: 44 },
    mapInfo: { x: 72, y: 131, width: 936, height: 44 },
  },
} as const satisfies Record<PairShape, Record<string, SetBox>>;

export type PairType = keyof (typeof PAIR_BOXES)['horizontal'];

export function pairPlace(
  type: PairType,
  shape: PairShape,
): Pick<StylePackManifest, 'orientation' | 'box' | 'place'> {
  const { x, y, width, height } = PAIR_BOXES[shape][type];
  return {
    ...(shape === 'vertical' ? { orientation: 'vertical' } : {}),
    box: { width, height },
    place: { x, y },
  };
}

export function pairVariant(shape: PairShape, { edge }: PairTokens): SetVariant {
  return shape === 'vertical'
    ? { id: 'pair-vertical', name: 'Two plays, vertical', edge }
    : { id: 'pair', name: 'Two plays', edge };
}

/** The baseline of a text of `size` px whose capitals and digits are centred on `middle`. */
export const centredOn = (middle: number, size: number): number =>
  Math.round((middle + size * 0.355) * 100) / 100;

/** A group in a row, `gap` px between what is in it, as wide as that is. */
export const rowOf = (
  id: string,
  height: number,
  gap: number,
  children: readonly StyleNode[],
  visible?: string,
): StyleNode => ({
  type: 'group',
  id,
  ...(visible === undefined ? {} : { visible }),
  hug: true,
  height,
  layout: { direction: 'row', gap },
  children: [...children],
});
