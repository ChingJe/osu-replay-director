/**
 * A row of the keys element of a bracket set (`KeysBracket`): a thin line with a tick at every
 * press, the key's speed, and a box in corner brackets with the key's name and count.
 */

import type { StyleNode } from '../../types.ts';
import { brackets } from '../bracket-draw.ts';
import { FIT_SHIFT, FIT_WIDTH } from './fit.ts';
import { setLabel, setText } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { KeysBracket } from './keys-token-types.ts';

/** A place `x` px from the box's left edge in the natural box, as it is in the box that is drawn. */
function fromLeft(x: number): string {
  return `${x} + ${FIT_SHIFT}`;
}

/** The ticks of the trail: one for each press, where it began, fainter the older it is. */
function ticks(tokens: SetTokens, shape: KeysBracket, index: number): StyleNode {
  const { row, trail } = tokens.keys;
  // Where a press began on the trail (the right edge is now) and where it ended.
  const start = '(var(--trailWidth) - (beatmapTime - item.beatmapStart) * var(--pxPerMs))';
  const end = '(var(--trailWidth) - (beatmapTime - item.beatmapEnd) * var(--pxPerMs))';
  const fade = `clamp(1 - ${trail.fade} * (var(--trailWidth) - ${start}) / var(--trailWidth), 0, 1)`;
  return {
    type: 'group',
    id: `ticks-${index}`,
    x: shape.track.x,
    width: 'var(--trailWidth)',
    height: row.height,
    children: [
      {
        type: 'repeat',
        id: `blocks-${index}`,
        visible: 'var(--trail)',
        each: 'var(--shown)',
        max: 200,
        item: {
          type: 'group',
          id: `stroke-${index}`,
          visible: `item.key == ${index} and ${end} > 0 and ${start} >= 0`,
          children: [
            {
              type: 'rect',
              id: `tick-${index}`,
              x: `${start} - ${shape.tick.width / 2}`,
              y: trail.inset,
              width: shape.tick.width,
              height: row.height - 2 * trail.inset,
              opacity: fade,
              fill: 'theme.accent',
            },
          ],
        },
      },
    ],
  };
}

/** The speed of the key: the number and its unit, side by side, ending at the speed's width. */
function speed(tokens: SetTokens, shape: KeysBracket, index: number): StyleNode {
  const { row, speedSize } = tokens.keys;
  const middle = row.height / 2;
  return {
    type: 'group',
    id: `speed-line-${index}`,
    visible: 'var(--bpm)',
    x: fromLeft(shape.speed.x),
    y: 0,
    width: shape.speed.width,
    height: row.height,
    layout: { direction: 'row', gap: shape.speed.gap, align: 'end' },
    children: [
      setText(tokens, {
        id: `speed-${index}`,
        text: `{round(k${index}.bpm / var(--divisor))}`,
        y: middle,
        size: speedSize,
        weight: tokens.keys.speedWeight,
        colour: 'theme.muted',
        tabular: true,
        maxWidth: shape.speed.room,
        shrink: 'both',
      }),
      setText(tokens, {
        id: `speed-unit-${index}`,
        text: 'bpm',
        y: shape.speed.unitY,
        font: 'theme.body',
        size: shape.speed.unitSize,
        weight: tokens.labelWeight,
        colour: 'theme.muted',
      }),
    ],
  };
}

/** The key's box in brackets: lit while the key is down, with its name and its count. */
function keyBox(tokens: SetTokens, shape: KeysBracket, index: number): StyleNode {
  const { count } = tokens.keys;
  const { key } = shape;
  const middle = key.height / 2;
  return {
    type: 'group',
    id: `key-${index}`,
    x: fromLeft(count.x),
    y: key.y,
    width: key.width,
    height: key.height,
    children: [
      {
        type: 'rect',
        id: `press-${index}`,
        visible: `k${index}.pressed`,
        width: key.width,
        height: key.height,
        fill: key.pressed,
      },
      brackets(`key-frame-${index}`, {
        width: key.width,
        height: key.height,
        arm: key.arm,
        stroke: 2,
      }),
      {
        ...setLabel(tokens, {
          id: `name-${index}`,
          text: `K${index}`,
          x: key.nameX,
          y: middle,
          align: 'center',
          size: key.nameSize,
          colour: 'theme.accent',
        }),
        letterSpacing: `theme.letterSpacing * ${key.nameSize} * ${key.nameSpacing}`,
      },
      setText(tokens, {
        id: `count-${index}`,
        text: `{k${index}.count}`,
        x: count.width - count.inset,
        y: middle,
        align: 'right',
        size: count.size,
        weight: tokens.numberWeight,
        tabular: true,
        maxWidth: key.countRoom,
        shrink: 'both',
        minShrink: key.countLeast,
      }),
    ],
  };
}

/** The row of key `index` (1 or 2). */
export function bracketRow(tokens: SetTokens, shape: KeysBracket, index: 1 | 2): StyleNode {
  const { row } = tokens.keys;
  return {
    type: 'group',
    id: `row-${index}`,
    y: (index - 1) * (row.height + row.gap),
    width: FIT_WIDTH,
    height: row.height,
    children: [
      {
        type: 'rect',
        id: `track-${index}`,
        x: shape.track.x,
        y: shape.track.y,
        width: 'var(--trailWidth)',
        height: 1,
        fill: shape.track.colour,
      },
      ticks(tokens, shape, index),
      speed(tokens, shape, index),
      keyBox(tokens, shape, index),
    ],
  };
}
