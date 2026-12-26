import type { StyleNode, StylePackManifest } from '../../../types.ts';
import type { SetBox } from '../geometry.ts';
import type { SetVariant } from '../tokens.ts';
import type { LineEdge } from '../../line-edges.ts';

export type PairShape = 'horizontal' | 'vertical';

export type PairType = 'comparison' | 'playerInfo' | 'accuracy' | 'mapInfo';

/** Where the styles of a look stand in a video of two plays, px of its frame: those of the left or top play. */
export type PairBoxes = Readonly<Record<PairShape, Readonly<Record<PairType, SetBox>>>>;

export function pairPlace(
  { x, y, width, height }: SetBox,
  shape: PairShape,
): Pick<StylePackManifest, 'orientation' | 'box' | 'place'> {
  return {
    ...(shape === 'vertical' ? { orientation: 'vertical' } : {}),
    box: { width, height },
    place: { x, y },
  };
}

export function pairVariant(shape: PairShape, edge: LineEdge | undefined): SetVariant {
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
