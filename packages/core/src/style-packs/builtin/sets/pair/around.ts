/** What stands round the comparison: the manifests every look has alike, and the layouts they share. */

import type { StyleNode, StylePackManifest, StyleParam } from '../../../types.ts';
import { SIDE_KEY } from '../../../../styles/comparison-option.ts';
import { SHOW_MODS_PARAM } from '../../shared.ts';
import { setManifest } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { LineEdge } from '../../line-edges.ts';
import { fittedRow } from '../vertical/geometry.ts';
import { known, missKeyframes } from '../vertical/manifests.ts';
import { SIDES } from './compare-vars.ts';
import type { Side } from './compare-vars.ts';
import type { PairDrawing } from './drawing.ts';
import { FAILED, dimmed, failedLine, isPicture, isText } from './failed.ts';
import { pairPlace, pairVariant } from './geometry.ts';
import type { PairShape } from './geometry.ts';

/** The opacity of the accuracy, the combo and the misses of a play that failed. */
const FIGURES_FAILED = 0.6;

/** The side of the frame a style of one play stands on: it is drawn out from there. */
const SIDE_PARAM: StyleParam = {
  key: SIDE_KEY,
  kind: 'enum',
  label: 'Side',
  default: 'left',
  choices: [
    { value: 'left', label: 'Left' },
    { value: 'right', label: 'Right' },
  ],
};

export const onSide = (side: Side): string => `var(--side) == '${side}'`;

/** `node` and what is in it under ids of their own, for a pack that draws it once for each side. */
function named(node: StyleNode, side: Side): StyleNode {
  const item = node.item as StyleNode | undefined;
  const children = node.children as readonly StyleNode[] | undefined;
  return {
    ...node,
    ...(node.id === undefined ? {} : { id: `${side}-${node.id as string}` }),
    ...(children === undefined ? {} : { children: children.map((child) => named(child, side)) }),
    ...(item === undefined ? {} : { item: named(item, side) }),
  };
}

/** Where what is beside the picture of a player in a corner stands. */
export interface BesidePicture {
  readonly left: boolean;
  /** The x its texts are aligned at, and their alignment. */
  readonly anchor: number | string;
  readonly align?: 'right';
  /** The width of a row aligned as the texts are. */
  readonly width: number | string;
  /** The room beside the picture. */
  readonly room: number;
}

/** The player in a corner: the picture at the edge of the frame, the rest beside it. */
export function cornerPlayer(spec: {
  /** What a picture that shakes needs round it. */
  readonly inset: number;
  /** Of the box. */
  readonly width: number;
  readonly picture: { readonly side: number; readonly gap: number; readonly node: StyleNode };
  readonly texts: (at: BesidePicture) => StyleNode[];
}): StyleNode[] {
  const { inset, picture, texts } = spec;
  const width = spec.width - 2 * inset;
  const room = width - picture.side - picture.gap;
  const beside = `(var(--avatar) ? ${picture.side + picture.gap} : 0)`;
  const children: StyleNode[] = [
    {
      type: 'group',
      id: 'corner',
      x: `${onSide('left')} ? 0 : ${width - picture.side}`,
      children: [picture.node],
    },
    ...SIDES.map((side): StyleNode => {
      const left = side === 'left';
      const at: BesidePicture = left
        ? { left, anchor: 0, width: room, room }
        : {
            left,
            anchor: `${width} - ${beside}`,
            align: 'right',
            width: `${width} - ${beside}`,
            room,
          };
      const group: StyleNode = {
        type: 'group',
        id: 'texts',
        visible: onSide(side),
        x: left ? beside : 0,
        children: texts(at),
      };
      return named(group, side);
    }),
  ];
  return [{ type: 'group', id: 'player', x: inset, y: inset, children }];
}

/** What a style draws once for the left play and once for the right one, shown by its side. */
export const bySide = (draw: (side: Side) => StyleNode): StyleNode[] =>
  SIDES.map((side) => named({ ...draw(side), visible: onSide(side) }, side));

/** A row in the middle of a box, drawn smaller where it is wider than the box. */
export function centredLine(
  box: { readonly width: number; readonly height: number },
  gap: number,
  children: readonly StyleNode[],
): StyleNode {
  const { width, height } = box;
  return fittedRow({
    id: 'line',
    fitId: 'line-fit',
    width,
    height,
    room: width,
    gap,
    align: 'center',
    keeps: '50%',
    children,
  });
}

/** The edges of the style of `type`, none behind the letters of one whose texts stand on plates. */
const edgeFor = (
  drawing: PairDrawing,
  type: NonNullable<PairDrawing['platedTexts']>[number],
  edge: LineEdge | undefined,
): LineEdge | undefined =>
  edge !== undefined && drawing.platedTexts?.includes(type) === true
    ? { ...edge, bareTexts: true }
    : edge;

const PLAYER_PARAMS: readonly StyleParam[] = [
  { key: 'avatar', kind: 'boolean', label: 'Profile picture', default: true },
  { key: 'name', kind: 'boolean', label: 'Name', default: true },
  SHOW_MODS_PARAM,
  { key: 'shake', kind: 'boolean', label: 'Shake on a miss', default: true },
];

export function pairPlayer(
  tokens: SetTokens,
  drawing: PairDrawing,
  edge: LineEdge | undefined,
  shape: PairShape,
): StylePackManifest {
  const sided =
    shape === 'horizontal' || drawing.mirrored === true || drawing.sidedVertical === true;
  return setManifest(
    tokens,
    'playerInfo',
    {
      description: drawing.describes[shape].playerInfo,
      ...pairPlace(drawing.boxes[shape].playerInfo, shape),
      params: [...(sided ? [SIDE_PARAM] : []), ...PLAYER_PARAMS],
      // The time of the events of a failed play stands still: a miss would stay half shown.
      keyframes: missKeyframes(`var(--shake) and failed.time == null`),
      root: known(
        drawing
          .player(tokens, shape)
          .map((node) => dimmed(node, isPicture, FAILED, drawing.failed.picture)),
      ),
    },
    pairVariant(shape, edgeFor(drawing, 'playerInfo', edge)),
  );
}

export function pairFigures(
  tokens: SetTokens,
  drawing: PairDrawing,
  edge: LineEdge | undefined,
  shape: PairShape,
): StylePackManifest {
  const box = drawing.boxes[shape].accuracy;
  const { gap, children } = drawing.figures(tokens, shape);
  const figures = children.map((child) => dimmed(child, isText, FAILED, FIGURES_FAILED));
  const line = (align?: 'center' | 'end'): StyleNode =>
    fittedRow({
      id: 'line',
      fitId: 'line-fit',
      width: box.width,
      height: box.height,
      room: box.width,
      gap,
      ...(align === undefined ? {} : { align }),
      keeps: '50%',
      children: figures,
    });
  const vertical = shape === 'vertical';
  // In a horizontal video the box holds the line of a failed play too, above or below the figures.
  const { failed } = drawing;
  const size = failed.size[shape];
  const middle = failed.middle - box.y;
  const top = vertical ? 0 : Math.min(0, middle - size);
  const height = vertical ? box.height : Math.max(box.height, middle + size) - top;
  const inset = failed.margin - box.x;
  const sided = bySide((side) => {
    const left = side === 'left';
    const words = failed.line(tokens, {
      x: left ? inset : box.width - inset,
      y: middle,
      size,
    });
    return {
      type: 'group',
      id: 'told',
      y: -top,
      children: [
        line(left ? undefined : 'end'),
        { ...failedLine(words), ...(left ? {} : { align: 'right' }) },
      ],
    };
  });
  return setManifest(
    tokens,
    'accuracy',
    {
      description: drawing.describes[shape].accuracy,
      ...pairPlace({ ...box, y: box.y + top, height }, shape),
      ...(vertical && drawing.sidedVertical !== true ? {} : { params: [SIDE_PARAM] }),
      root: known(vertical ? [line('center')] : sided),
    },
    pairVariant(shape, edgeFor(drawing, 'accuracy', edge)),
  );
}

export function pairSong(
  tokens: SetTokens,
  drawing: PairDrawing,
  edge: LineEdge | undefined,
  shape: PairShape,
): StylePackManifest {
  const { id, name } = pairVariant(shape, edge);
  return setManifest(
    tokens,
    'mapInfo',
    {
      description: drawing.describes[shape].mapInfo,
      ...pairPlace(drawing.boxes[shape].mapInfo, shape),
      params: [
        { key: 'difficulty', kind: 'boolean', label: 'Difficulty name', default: true },
        { key: 'stars', kind: 'boolean', label: 'Star rating', default: true },
      ],
      root: known(drawing.song(tokens, shape)),
    },
    { id, name, ...(drawing.platedSong.includes(shape) ? {} : { edge }) },
  );
}
