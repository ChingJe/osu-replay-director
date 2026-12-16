/** A row of the keys element on paper: the speed's plate with the trail on it, and the key's plate. */

import type { StyleNode } from '../../types.ts';
import { FIT_SHIFT, FIT_WIDTH } from './fit.ts';
import { paperLabel, paperNumber, paperPalette } from './paper.ts';
import { rect } from '../paper-tree.ts';
import type { SetTokens } from './token-types.ts';
import type { KeysPaper } from './paper-token-types.ts';

/** A place `x` px from the box's left edge in the natural box, as it is in the box that is drawn. */
function fromLeft(x: number): string {
  return `${x} + ${FIT_SHIFT}`;
}

/** A plate of the row: paper in `fill` with the second ink beside it. */
function plate(
  tokens: SetTokens,
  shape: KeysPaper,
  id: string,
  x: number | string,
  width: number | string,
  fill: string,
): StyleNode {
  return {
    type: 'group',
    id,
    x,
    y: shape.plate.y,
    children: [
      rect(`${id}-ink`, {
        x: shape.off,
        y: shape.off,
        width,
        height: shape.plate.height,
        fill: paperPalette(tokens).secondInk,
      }),
      rect(`${id}-paper`, { width, height: shape.plate.height, fill }),
    ],
  };
}

/** Where the speed's plate ends, in the natural box. */
function paperSpeedEnd(shape: KeysPaper): number {
  return shape.natural - shape.key.width - shape.key.gap;
}

/**
 * Row `index` on paper: the trail's blocks (`blocks`, drawn by the caller as for any shape; they
 * are moved onto the speed's plate here), the speed, and the key's name and count.
 */
export function paperRow(
  tokens: SetTokens,
  shape: KeysPaper,
  index: 1 | 2,
  blocks: StyleNode,
  y: number,
  height: number,
): StyleNode {
  const { speed, key, off } = shape;
  const item = blocks.item as StyleNode;
  item.x = `${shape.trail.inset} + (${item.x as string})`;
  item.y = shape.trail.y;
  item.height = shape.trail.height;
  delete item.radius;
  item.fill = 'theme.accent';
  const held = `k${index}.pressed`;
  const keyX = shape.natural - key.width;
  const { secondInk } = paperPalette(tokens);
  return {
    type: 'group',
    id: `row-${index}`,
    y,
    width: FIT_WIDTH,
    height,
    children: [
      plate(
        tokens,
        shape,
        `speed-plate-${index}`,
        0,
        `${FIT_WIDTH} - ${shape.natural - paperSpeedEnd(shape) + off}`,
        'theme.surface',
      ),
      blocks,
      {
        type: 'group',
        id: `speed-${index}`,
        visible: 'var(--bpm)',
        x: fromLeft(paperSpeedEnd(shape) - speed.inset - speed.width - off),
        y: speed.y,
        width: speed.width,
        layout: { direction: 'row', gap: speed.gap, align: 'end' },
        children: [
          paperNumber(tokens, {
            id: `speed-${index}-value`,
            text: `{round(k${index}.bpm / var(--divisor))}`,
            y: 0,
            size: speed.size,
            tabular: true,
          }),
          paperLabel(tokens, speed.unitSize, {
            id: `speed-${index}-unit`,
            text: tokens.units.bpm,
            y: speed.unitY,
            colour: secondInk,
            maxWidth: speed.unitRoom,
            shrink: 'both',
          }),
        ],
      },
      plate(
        tokens,
        shape,
        `key-plate-${index}`,
        fromLeft(keyX),
        key.width - off,
        `${held} ? theme.accent : theme.surface`,
      ),
      paperLabel(tokens, key.labelSize, {
        id: `label-${index}`,
        text: `{k${index}.label}`,
        x: fromLeft(keyX + key.labelX),
        y: speed.y,
        align: 'center',
        colour: `${held} ? theme.text : ${secondInk}`,
      }),
      paperNumber(tokens, {
        id: `count-${index}`,
        text: `{k${index}.count}`,
        x: fromLeft(shape.natural - key.countInset - off),
        y: speed.y,
        align: 'right',
        size: key.countSize,
        tabular: true,
        maxWidth: key.countRoom,
        shrink: 'both',
      }),
    ],
  };
}
