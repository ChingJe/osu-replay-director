/**
 * A grid of statistics: each statistic with a value is a tile with the value over its label, the
 * tiles filling the element's box in as many rows as fit tiles of the value's size.
 */

import { num, writtenText } from './card-expression.ts';
import { tileNode } from './card-plates.ts';
import type { CardElement } from './card-spec.ts';
import { textNode } from './card-text.ts';
import type { StyleNode } from '../../types.ts';

/** The space between tiles, and between a tile's edge and its text. */
const GAP = 14;
const INSET = 18;

/** A tile's height is this many sizes of its value at the least when the grid has room for rows. */
const ROW_SIZES = 2.4;

/** What a tile of a grid needs: the variables and the node. */
export interface GridParts {
  readonly vars: Record<string, string>;
  readonly nodes: StyleNode[];
}

/** The tiles of the `statGrid` element `element`; `key` makes the names of its variables. */
export function gridParts(element: CardElement, key: string): GridParts {
  const fields = element.fields ?? [];
  const { width, height } = element.rect;
  const { size } = element.style;
  const name = (part: string): string => `${key}${part}`;
  const has = (at: number): string => `${fields[at]!.field}.text != null`;
  const labelSize = Math.max(17, Math.round(size * 0.53));
  const contentHeight = size * 1.2 + labelSize * 1.3;
  const vars: Record<string, string> = {
    [name('n')]: fields.map((_, at) => `(${has(at)} ? 1 : 0)`).join(' + '),
    [name('rows')]:
      `max(1, min(var(--${name('n')}), round(${num(height)} / ${num(size * ROW_SIZES)})))`,
    [name('cols')]: `ceil(var(--${name('n')}) / var(--${name('rows')}))`,
    [name('tw')]:
      `(${num(width)} - ${GAP} * (var(--${name('cols')}) - 1)) / var(--${name('cols')})`,
    [name('th')]:
      `(${num(height)} - ${GAP} * (var(--${name('rows')}) - 1)) / var(--${name('rows')})`,
  };
  const nodes: StyleNode[] = fields.map(({ label, field }, at) => {
    // Where this tile is in the order of the tiles that are drawn.
    const before = fields.slice(0, at).map((_, earlier) => `(${has(earlier)} ? 1 : 0)`);
    const place = before.length === 0 ? '0' : before.join(' + ');
    vars[name(`i${at}`)] = place;
    const index = `var(--${name(`i${at}`)})`;
    const tileWidth = `var(--${name('tw')})`;
    const tileHeight = `var(--${name('th')})`;
    const top = `(${tileHeight} - ${num(contentHeight)}) / 2`;
    const inner = `${tileWidth} - ${INSET * 2}`;
    const align = element.style.align;
    return {
      type: 'group',
      id: `${key}tile${at}`,
      visible: has(at),
      x: `mod(${index}, var(--${name('cols')})) * (${tileWidth} + ${GAP})`,
      y: `floor(${index} / var(--${name('cols')})) * (${tileHeight} + ${GAP})`,
      width: tileWidth,
      height: tileHeight,
      children: [
        tileNode(`${key}back${at}`, { x: 0, y: 0, width: tileWidth, height: tileHeight }, 18),
        textNode({
          id: `${key}value${at}`,
          text: writtenText(`{${field}}`),
          x: INSET,
          y: top,
          width: inner,
          align,
          size,
          weight: element.style.weight,
          colour: element.style.colour,
          font: element.style.font,
          fit: inner,
        }),
        textNode({
          id: `${key}label${at}`,
          text: label,
          x: INSET,
          y: `${top} + ${num(size * 1.2)}`,
          width: inner,
          align,
          size: labelSize,
          weight: 400,
          colour: 'muted',
          caption: true,
        }),
      ],
    };
  });
  return { vars, nodes };
}
