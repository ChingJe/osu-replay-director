import type { StyleNode } from '../types.ts';
import { builtinManifest, widgetText } from './shared.ts';

const ROWS = [
  { name: '300', colour: 'great', count: 'great' },
  { name: '100', colour: 'ok', count: 'ok' },
  { name: '50', colour: 'meh', count: 'meh' },
  { name: 'Miss', colour: 'miss', count: 'miss' },
] as const;

/** The size of the rows and the space between them, the dots' radius, and where the names start. */
const ROW = { width: 200, height: 32, gap: 4, dot: 6, nameX: 18 } as const;

/** A dot in the judgement's colour, its name, and its count so far, right-aligned. */
function rowNodes(row: (typeof ROWS)[number], index: number): StyleNode[] {
  const y = index * (ROW.height + ROW.gap) + ROW.height / 2;
  return [
    {
      type: 'ellipse',
      id: `dot-${row.count}`,
      x: 0,
      y: y - ROW.dot,
      width: ROW.dot * 2,
      height: ROW.dot * 2,
      fill: `theme.judgement.${row.colour}`,
    },
    widgetText({
      id: `name-${row.count}`,
      text: row.name,
      x: ROW.nameX,
      y,
      size: 18,
      weight: 600,
      colour: '#cfd4de',
    }),
    widgetText({
      id: `count-${row.count}`,
      text: `{count.${row.count}}`,
      x: ROW.width,
      y,
      align: 'right',
      size: 22,
      weight: 600,
    }),
  ];
}

/** One row each for the 300s, 100s, 50s and misses, with their counts so far. */
export const JUDGEMENTS_CLASSIC = builtinManifest({
  styleId: 'judgements.classic',
  type: 'judgements',
  name: 'Classic',
  description: 'The count of each judgement so far, in its colour.',
  box: { width: 200, height: 132 },
  place: { x: 1590, y: 394 },
  root: ROWS.flatMap(rowNodes),
});
