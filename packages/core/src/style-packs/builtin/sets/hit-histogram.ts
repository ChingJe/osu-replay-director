import type { StyleNode, StylePackManifest } from '../../types.ts';
import { READY, hitWindowVars } from '../shared.ts';
import { boxAndPlace } from './geometry.ts';
import { panelBacking } from './hit-error.ts';
import {
  JUDGED,
  barColour,
  countColours,
  countRow,
  filledBars,
  meanLine,
} from './hit-histogram-parts.ts';
import type { HistogramPlain, HistogramShape, HistogramTitle } from './histogram-token-types.ts';
import { inkMuted, setLabel, setManifest, setText } from './tokens.ts';
import type { SetTokens } from './token-types.ts';

/** Half the length of a title arrow from base to tip, as a share of its `half` height. */
const ARROW_DEPTH = 0.7;

function titleArrow(
  tokens: SetTokens,
  { half, y }: HistogramTitle['arrow'],
  spec: { readonly id: string; readonly x: number; readonly way: 1 | -1 },
): StyleNode {
  const reach = half * ARROW_DEPTH * spec.way;
  return {
    type: 'polygon',
    id: spec.id,
    x: spec.x,
    y,
    fill: inkMuted(tokens),
    points: [
      [-reach, -half],
      [-reach, half],
      [reach, 0],
    ],
  };
}

function titleNodes(tokens: SetTokens, title: HistogramTitle): StyleNode[] {
  const { arrow, edgeY: y, size } = title;
  return [
    titleArrow(tokens, arrow, { id: 'early-arrow', x: arrow.early, way: -1 }),
    setLabel(tokens, { id: 'early', text: 'EARLY', x: title.early, y, size }),
    titleArrow(tokens, arrow, { id: 'late-arrow', x: arrow.late, way: 1 }),
    setLabel(tokens, { id: 'late', text: 'LATE', x: title.late, y, align: 'right', size }),
    {
      type: 'group',
      id: 'ur',
      width: 'box.width',
      layout: { direction: 'row', gap: title.gap, align: 'center' },
      children: [
        setLabel(tokens, { id: 'ur-label', text: 'UR', y: title.urLabelY, size }),
        setText(tokens, {
          id: 'ur-value',
          text: "{hitError.unstableRate == null ? '—' : fixed(hitError.unstableRate, 0)}",
          y: title.urY,
          size: title.numberSize,
          weight: tokens.numberWeight,
          tabular: true,
          maxWidth: title.numberRoom,
          shrink: 'both',
        }),
      ],
    },
  ];
}

function plainHistogram(tokens: SetTokens, shape: HistogramPlain): StyleNode[] {
  const { bars, windows } = shape;
  const middle = bars.x + bars.width / 2;
  const band = (
    id: string,
    x: string | number,
    width: string | number,
    fill: string,
  ): StyleNode => ({
    type: 'rect',
    id,
    ...windows,
    x,
    width,
    fill,
  });
  return [
    filledBars(bars, {
      fill: barColour(JUDGED),
      lit: { height: shape.lit, fill: tokens.palette.mean },
    }),
    band('band-50', bars.x, bars.width, JUDGED.meh),
    band('band-100', `${middle} - var(--w100)`, '2 * var(--w100)', JUDGED.ok),
    band('band-300', `${middle} - var(--w300)`, '2 * var(--w300)', JUDGED.great),
    meanLine(bars, shape.mean, tokens.palette.mean),
    countRow(tokens, bars, shape.counts, countColours(tokens)),
  ];
}

function drawnHistogram(tokens: SetTokens, shape: HistogramShape): StyleNode[] {
  switch (shape.kind) {
    case 'plain':
      return plainHistogram(tokens, shape);
  }
}

export function hitHistogramSet(tokens: SetTokens, shape: HistogramShape): StylePackManifest {
  const { width, height } = boxAndPlace('hitError').box;
  return setManifest(
    tokens,
    'hitError',
    {
      description:
        'The hits of the play so far in bars from early to late, the unstable rate, the hit windows and the counts of 100s, 50s and misses.',
      ...boxAndPlace('hitError'),
      params: [
        { key: 'meanLine', kind: 'boolean', label: 'Mean line', default: true },
        { key: 'counts', kind: 'boolean', label: 'Counts', default: true },
      ],
      vars: hitWindowVars(`${shape.bars.width / 2}`),
      root: [
        {
          type: 'group',
          id: 'known',
          visible: READY,
          width: 'box.width',
          height: 'box.height',
          children: [
            ...panelBacking(tokens, width, height),
            ...titleNodes(tokens, shape.title),
            ...drawnHistogram(tokens, shape),
          ],
        },
      ],
    },
    { id: 'histogram', name: 'Histogram' },
  );
}
