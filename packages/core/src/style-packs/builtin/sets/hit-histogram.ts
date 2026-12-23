import type { StyleNode, StylePackManifest } from '../../types.ts';
import { READY, hitWindowVars } from '../shared.ts';
import { boxAndPlace } from './geometry.ts';
import { panelBacking } from './hit-error.ts';
import {
  blocksHistogram,
  bracketHistogram,
  cutHistogram,
  linesHistogram,
  paperHistogram,
  slabsHistogram,
} from './hit-histogram-bars.ts';
import {
  JUDGED,
  barColour,
  countColours,
  countRow,
  filledBars,
  meanLine,
  windowBands,
  windowRect,
} from './hit-histogram-parts.ts';
import type { DrawnHistogram } from './hit-histogram-parts.ts';
import type { HistogramPlain, HistogramShape, HistogramTitle } from './histogram-token-types.ts';
import { paperPlate } from './paper.ts';
import { inkMuted, setLabel, setManifest, setText } from './tokens.ts';
import type { SetTokens } from './token-types.ts';

/** Half the length of a title arrow from base to tip, as a share of its `half` height. */
const ARROW_DEPTH = 0.7;

function titleArrow(
  tokens: SetTokens,
  { half, y }: NonNullable<HistogramTitle['arrow']>,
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

function titleNodes(tokens: SetTokens, title: HistogramTitle, width: number): StyleNode[] {
  const { arrow, edgeY: y, size } = title;
  const fitsSpacing = title.fitsSpacing === true;
  const pointing = (id: string, at: 'early' | 'late', way: 1 | -1): StyleNode[] =>
    arrow === null ? [] : [titleArrow(tokens, arrow, { id, x: arrow[at], way })];
  return [
    ...pointing('early-arrow', 'early', -1),
    setLabel(tokens, { id: 'early', text: 'EARLY', x: title.early, y, size, fitsSpacing }),
    ...pointing('late-arrow', 'late', 1),
    setLabel(tokens, {
      id: 'late',
      text: 'LATE',
      x: title.late,
      y,
      align: 'right',
      size,
      fitsSpacing,
    }),
    {
      type: 'group',
      id: 'ur',
      width,
      layout: { direction: 'row', gap: title.gap, align: 'center' },
      children: [
        setLabel(tokens, { id: 'ur-label', text: 'UR', y: title.urLabelY, size, fitsSpacing }),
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

function plainHistogram(tokens: SetTokens, shape: HistogramPlain): DrawnHistogram {
  const { mean } = tokens.palette;
  return {
    nodes: [
      filledBars(shape, { fill: barColour(JUDGED), light: mean }),
      ...windowBands(shape.bars, JUDGED, windowRect(shape.windows)),
      meanLine(shape.bars, shape.mean, mean),
      countRow(tokens, shape, { names: countColours(tokens) }),
    ],
  };
}

function drawnHistogram(tokens: SetTokens, shape: HistogramShape): DrawnHistogram {
  switch (shape.kind) {
    case 'plain':
      return plainHistogram(tokens, shape);
    case 'blocks':
      return blocksHistogram(tokens, shape);
    case 'lines':
      return linesHistogram(tokens, shape);
    case 'slabs':
      return slabsHistogram(tokens, shape);
    case 'paper':
      return paperHistogram(tokens, shape);
    case 'bracket':
      return bracketHistogram(tokens, shape);
    case 'cut':
      return cutHistogram(tokens, shape);
  }
}

export function hitHistogramSet(tokens: SetTokens, shape: HistogramShape): StylePackManifest {
  const { width, height } = boxAndPlace('hitError').box;
  const { backing } = tokens;
  const paper = backing.kind === 'paper' ? backing : null;
  const { nodes, vars } = drawnHistogram(tokens, shape);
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
      vars: { ...hitWindowVars(`${shape.bars.width / 2}`), ...vars },
      root: [
        {
          type: 'group',
          id: 'known',
          visible: READY,
          width: 'box.width',
          height: 'box.height',
          children: [
            ...(paper === null
              ? panelBacking(tokens, width, height)
              : [
                  paperPlate(paper, 'plate', {
                    width: width - paper.off,
                    height: height - paper.off,
                    off: paper.off,
                  }),
                ]),
            ...titleNodes(tokens, shape.title, width - (paper?.off ?? 0)),
            ...nodes,
          ],
        },
      ],
    },
    { id: 'histogram', name: 'Histogram' },
  );
}
