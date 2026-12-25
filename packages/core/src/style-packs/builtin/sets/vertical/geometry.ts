import type { StyleNode, StylePackManifest } from '../../../types.ts';
import { boxAndPlace } from '../geometry.ts';
import type { SetBox } from '../geometry.ts';
import type { SetVariant } from '../tokens.ts';

type VerticalType = 'mapInfo' | 'playerInfo' | 'combo' | 'pp' | 'leaderboard';

/** Where the styles of a look stand, px of the 1080 × 1920 frame. */
export type VerticalBoxes = Readonly<Record<VerticalType, SetBox>>;

export const VERTICAL: SetVariant = { id: 'vertical', name: 'Vertical' };

/** Over the counters and as wide as the pair. */
export const VERTICAL_HIT_ERROR = { x: 200, y: 1183, width: 680 } as const;

/** Where a vertical style drawn as the horizontal one stands by default, at its natural size. */
const SHARED_PLACES = {
  health: { x: 40, y: 330 },
  accuracy: { x: 200, y: 1534 },
  strainGraph: { x: 72, y: 1650 },
} as const;

export type SharedType = keyof typeof SHARED_PLACES;

/**
 * The box and place of the pack of `type` that both shapes draw alike: the horizontal one's, or
 * those of its vertical style.
 */
export function sharedPlace(
  type: SharedType,
  variant: SetVariant | undefined,
): Pick<StylePackManifest, 'orientation' | 'box' | 'place'> {
  const { box, place } = boxAndPlace(type);
  return variant === undefined
    ? { box, place }
    : { orientation: 'vertical', box, place: SHARED_PLACES[type] };
}

export function verticalPlace(
  box: SetBox,
): Pick<StylePackManifest, 'orientation' | 'box' | 'place'> {
  const { x, y, width, height } = box;
  return { orientation: 'vertical', box: { width, height }, place: { x, y } };
}

export function onBaseline(text: StyleNode): StyleNode {
  return { ...text, valign: 'baseline' };
}

export function fittedRow(spec: {
  readonly id: string;
  /** The id of the group that is drawn smaller. */
  readonly fitId: string;
  readonly x?: number | string;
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
