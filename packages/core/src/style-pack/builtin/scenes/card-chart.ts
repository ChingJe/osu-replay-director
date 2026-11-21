/**
 * The chart of the player's plays per month: a tile with a heading and the span of years, a
 * grid with its ticks, the years under it, the area and line of the months drawn left to right
 * as the card's time goes by, and the month with the most plays marked with a label.
 */

import { num } from './card-expression.ts';
import { tileNode } from './card-plates.ts';
import type { CardElement } from './card-spec.ts';
import { textNode } from './card-text.ts';
import type { StyleNode } from '../../types.ts';

/** The chart's parts that are not text, as the pack names them. */
export interface ChartParts {
  readonly vars: Record<string, string>;
  readonly nodes: StyleNode[];
}

/** The months are drawn from this long after the chart enters, over this long. */
const DRAW = { after: 150, over: 1100 } as const;
/** The label of the highest month is shown from this long after the chart enters, over this long. */
const LABEL = { after: 850, over: 300 } as const;

/** The nodes of the plays-per-month chart `element`; `key` makes the names of its variables. */
export function chartParts(element: CardElement, key: string): ChartParts {
  const { width, height } = element.rect;
  const font = element.style.size;
  const left = 72;
  const right = width - 24;
  const top = 16 + font * 1.6 + 14;
  const bottom = height - font * 1.6 - 8;
  const spanX = right - left;
  const spanY = bottom - top;
  const reveal = `${key}reveal`;
  const delay = element.enter.delay;
  const xOf = (share: string): string => `${left} + ${share} * ${num(spanX)}`;
  const yOf = (share: string): string => `${num(bottom)} - ${share} * ${num(spanY)}`;
  // Where the line has been drawn to, along the months.
  const lastX = left + spanX;
  const until = `${left} + ${num(lastX - left)} * var(--${reveal})`;
  const small = font * 0.8;
  const vars = {
    [reveal]: `clamp((scene.time - ${delay} - ${DRAW.after}) / ${DRAW.over}, 0, 1)`,
  };
  const months = {
    each: 'player.monthlyPlays',
    pointX: xOf('item.x'),
    pointY: yOf('item.y'),
    untilX: until,
    visible: `var(--${reveal}) > 0`,
  };
  const peak = "indexOf(player.monthlyPlays, 'peak')";
  const peakX = xOf('item.x');
  const peakY = yOf('item.y');
  const heading = { size: font, weight: 400, colour: 'muted' } as const;
  // The label stands to the left of the highest month when it is far enough from the left edge.
  const onLeft = `${peakX} > ${left + 180}`;
  const labelBox = (side: 'left' | 'right'): StyleNode => ({
    type: 'group',
    id: `${key}label${side}`,
    visible: side === 'left' ? onLeft : `not (${onLeft})`,
    x: `${peakX} ${side === 'left' ? '- 30' : '+ 30'}`,
    width: 0,
    height: 0,
    layout: { direction: 'row', gap: 0, align: side === 'left' ? 'end' : 'start' },
    children: [
      {
        type: 'group',
        id: `${key}labelbox${side}`,
        y: `max(${num(top - 10)}, ${peakY} - 20)`,
        hug: true,
        padding: [0, 10, 0, 0],
        children: [
          {
            type: 'rect',
            id: `${key}labelback${side}`,
            width: '100%',
            height: '100%',
            radius: 'min(8, theme.card.radius)',
            fill: 'alpha(#0e1016, 0.88)',
            stroke: { width: 1, colour: 'alpha(#ffffff, 0.15)', align: 'center' },
          },
          textNode({
            id: `${key}peak${side}`,
            text: 'Peak {thousands(item.count)}',
            x: 10,
            y: 4,
            size: 18,
            weight: 700,
            colour: '#ffffff',
            flat: true,
          }),
          textNode({
            id: `${key}month${side}`,
            text: '{item.month}',
            x: 10,
            y: 26,
            size: 15,
            weight: 400,
            colour: 'theme.muted',
            flat: true,
          }),
          // The box is 48 high whatever the texts are.
          { type: 'rect', id: `${key}labelsize${side}`, x: 0, y: 0, width: 0, height: 48 },
        ],
      },
    ],
  });
  const nodes: StyleNode[] = [
    tileNode(`${key}tile`, { x: 0, y: 0, width, height }, 20),
    {
      type: 'repeat',
      id: `${key}grid`,
      each: 'player.monthlyPlays.ticks',
      max: 12,
      item: {
        type: 'polygon',
        id: `${key}line`,
        points: [
          [left, yOf('item.y')],
          [right, yOf('item.y')],
        ],
        close: 'none',
        stroke: { width: 1, colour: 'alpha(#ffffff, 0.08)' },
      },
    },
    textNode({
      id: `${key}heading`,
      text: 'Play count per month',
      x: 20,
      y: 16,
      ...heading,
      caption: true,
    }),
    textNode({
      id: `${key}span`,
      text: '{player.monthlyPlays.span}',
      x: width - 20,
      y: 16,
      align: 'right',
      ...heading,
    }),
    {
      type: 'repeat',
      id: `${key}ticks`,
      each: 'player.monthlyPlays.ticks',
      max: 12,
      item: textNode({
        id: `${key}tick`,
        text: '{item.label}',
        x: left - 10,
        y: yOf('item.y'),
        align: 'right',
        valign: 'middle',
        size: small,
        weight: 400,
        colour: 'theme.faint',
        flat: true,
      }),
    },
    {
      type: 'repeat',
      id: `${key}years`,
      each: 'player.monthlyPlays.years',
      max: 12,
      item: textNode({
        id: `${key}year`,
        text: '{item.label}',
        x: xOf('item.x'),
        y: bottom + 8,
        align: 'center',
        size: small,
        weight: 400,
        colour: 'theme.faint',
        flat: true,
      }),
    },
    {
      // The area under the line and the line itself are one shape: filled to the baseline, with
      // the stroke along the months alone (as the drawing this replaces drew them).
      type: 'polygon',
      id: `${key}area`,
      ...months,
      before: [['first.x', num(bottom)]],
      after: [['last.x', num(bottom)]],
      strokePoints: true,
      fill: 'alpha(var(--accent), 0.22)',
      stroke: { width: 3, colour: 'var(--accent)', cap: 'round', join: 'round' },
    },
    {
      type: 'repeat',
      id: `${key}peakmark`,
      each: `slice(player.monthlyPlays, ${peak}, ${peak} + 1)`,
      max: 1,
      item: {
        type: 'group',
        id: `${key}marker`,
        width: 0,
        height: 0,
        opacity: `clamp((scene.time - ${delay} - ${LABEL.after}) / ${LABEL.over}, 0, 1)`,
        children: [
          {
            type: 'ellipse',
            id: `${key}dot`,
            x: `${peakX} - 7`,
            y: `${peakY} - 7`,
            width: 14,
            height: 14,
            fill: '#ffffff',
            stroke: { width: 3, colour: 'var(--accent)', align: 'center' },
          },
          labelBox('left'),
          labelBox('right'),
        ],
      },
    },
  ];
  return { vars, nodes };
}
