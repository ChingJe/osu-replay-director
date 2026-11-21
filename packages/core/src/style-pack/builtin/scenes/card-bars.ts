/**
 * The difficulty bars of the beatmap card: AR, OD, CS and HP each with its name, its value, what
 * the value means (the approach time, the hit window, the circle size) and a bar that fills from
 * the left, one after another, once the card's element has appeared.
 */

import { num } from './card-expression.ts';
import type { CardElement } from './card-spec.ts';
import { textNode } from './card-text.ts';
import type { StyleNode } from '../../types.ts';

/** What the bars of a card add to the pack: its nodes, and the variables they read. */
export interface BarsParts {
  readonly nodes: StyleNode[];
  readonly vars: Record<string, string>;
}

/** The bars in the order the card shows them: the value, what it means, and the most a bar shows. */
const ROWS = [
  { name: 'AR', value: 'beatmap.ar', extra: 'beatmap.arMs', max: 11 },
  { name: 'OD', value: 'beatmap.od', extra: 'beatmap.odMs', max: 11 },
  { name: 'CS', value: 'beatmap.cs', extra: 'beatmap.csPx', max: 10 },
  { name: 'HP', value: 'beatmap.hp', extra: null, max: 10 },
] as const;

/** A bar is this high and starts this long after the element, each one this much after the one above. */
const BAR_HEIGHT = 12;
const FILL = { after: 100, over: 700, stagger: 70 } as const;

/** The nodes of the bars `element`; `key` makes the names of its variables. */
export function barsParts(element: CardElement, key: string): BarsParts {
  const { width, height } = element.rect;
  const { size, weight, font } = element.style;
  const rowHeight = height / ROWS.length;
  const vars: Record<string, string> = {};
  const nodes: StyleNode[] = [{ type: 'rect', id: `${key}box`, x: 0, y: 0, width, height }];
  ROWS.forEach((row, at) => {
    const top = at * rowHeight + (rowHeight - size * 1.2 - 22) / 2;
    // The texts stand on this line, the bar 10 px under it.
    const line = top + size * 1.1;
    const barY = top + size * 1.1 + 10;
    const name = (part: string): string => `${key}${row.name.toLowerCase()}${part}`;
    const filled = `var(--${name('fill')})`;
    vars[name('fill')] =
      `${num(width)} * clamp(${row.value} / ${row.max}, 0, 1)` +
      ` * ease((scene.time - ${num(element.enter.delay)} - ${at * FILL.stagger} - ${FILL.after}) / ${FILL.over}, out-cubic)`;
    nodes.push(
      textNode({
        id: name('name'),
        text: row.name,
        x: 0,
        y: line,
        align: 'left',
        valign: 'bottom',
        size: 24,
        weight: 600,
        colour: 'muted',
        caption: true,
        extra: { letterSpacing: '(0.04 + theme.letterSpacing) * 24' },
      }),
      {
        type: 'group',
        id: name('values'),
        x: 0,
        y: 0,
        width,
        layout: { direction: 'row', gap: 10, align: 'end' },
        children: [
          textNode({
            id: name('value'),
            text: `{${row.value}.text}`,
            x: 0,
            y: line,
            align: 'right',
            valign: 'bottom',
            size,
            weight,
            colour: 'text',
            font,
          }),
          ...(row.extra === null
            ? []
            : [
                textNode({
                  id: name('extra'),
                  text: `{${row.extra}.text}`,
                  x: 0,
                  y: line,
                  align: 'right',
                  valign: 'bottom',
                  size: 21,
                  weight: 400,
                  colour: 'muted',
                }),
              ]),
        ],
      },
      {
        type: 'rect',
        id: name('track'),
        x: 0,
        y: barY,
        width,
        height: BAR_HEIGHT,
        radius: 'min(6, theme.card.radius)',
        fill: 'alpha(#ffffff, 0.1)',
      },
      {
        type: 'rect',
        id: name('bar'),
        visible: `${filled} > 0.5`,
        x: 0,
        y: barY,
        width: filled,
        height: BAR_HEIGHT,
        radius: `min(6, ${filled} / 2, theme.card.radius)`,
        fill: 'var(--accent)',
      },
    );
  });
  return { vars, nodes };
}
