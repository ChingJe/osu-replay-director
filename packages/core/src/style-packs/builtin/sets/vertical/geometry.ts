import type { StyleNode, StylePackManifest } from '../../../types.ts';
import type { SetBox } from '../geometry.ts';
import type { SetVariant } from '../tokens.ts';

/** The elements that have a style for vertical videos. */
type VerticalType = 'mapInfo' | 'playerInfo' | 'combo' | 'pp' | 'leaderboard';

/** Where the styles of a look stand, px of the 1080 × 1920 frame. */
export type VerticalBoxes = Readonly<Record<VerticalType, SetBox>>;

export const VERTICAL: SetVariant = { id: 'vertical', name: 'Vertical' };

export function verticalPlace(
  box: SetBox,
): Pick<StylePackManifest, 'orientation' | 'box' | 'place'> {
  const { x, y, width, height } = box;
  return { orientation: 'vertical', box: { width, height }, place: { x, y } };
}

/** A text of a set standing on the baseline `y` instead of centred on it. */
export function onBaseline(text: StyleNode): StyleNode {
  return { ...text, valign: 'baseline' };
}

/** A row of `children` in a box, drawn smaller as a whole when it is wider than `room`. */
export function fittedRow(spec: {
  readonly id: string;
  /** The id of the group that is drawn smaller. */
  readonly fitId: string;
  readonly x?: number;
  readonly y?: number;
  readonly width: number | string;
  readonly height: number;
  readonly room: number | string;
  readonly gap: number;
  readonly align?: 'center' | 'end';
  /** Down the row, the line that stays where it is when the row is drawn smaller. */
  readonly keeps: string;
  readonly children: readonly StyleNode[];
}): StyleNode {
  const { id, x, y, width, height, align } = spec;
  const side = align === undefined ? 0 : align === 'end' ? '100%' : '50%';
  return {
    type: 'group',
    id,
    ...(x === undefined ? {} : { x }),
    ...(y === undefined ? {} : { y }),
    width,
    height,
    ...(align === undefined ? {} : { layout: { direction: 'row', gap: 0, align } }),
    children: [
      {
        type: 'group',
        id: spec.fitId,
        hug: true,
        height,
        fitWidth: spec.room,
        origin: [side, spec.keeps],
        layout: { direction: 'row', gap: spec.gap },
        children: [...spec.children],
      },
    ],
  };
}
