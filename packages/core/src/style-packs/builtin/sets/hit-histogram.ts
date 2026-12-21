/**
 * The set's optional hit error style: the distribution of every hit so far as bars across the
 * 50 window (`hitError.bins`), under a title row with the unstable rate, over the hit windows,
 * with a line at the mean error and the counts below. The set's own backing is drawn first; the
 * bars, the lit top of the newest hit's bar, the windows and the mean line all stand below the
 * title row, which nothing here reaches up into.
 */

import { STYLE_PACK_LIMITS } from '../../../styles/style-pack-limits.ts';
import type { StyleNode, StylePackManifest } from '../../types.ts';
import { READY, hitWindowVars, windowShare } from '../shared.ts';
import { boxAndPlace } from './geometry.ts';
import { panelBacking } from './hit-error.ts';
import { inkMuted, setLabel, setManifest, setText } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { HistogramPlain } from './variant-token-types.ts';

/** The bar's colour, by the window the middle of its bin is in. */
const RESULT_COLOUR =
  '(item.result == 300 ? theme.judgement.great : (item.result == 100 ? theme.judgement.ok : theme.judgement.meh))';

/** The cells of the counts, left to right, by the id of their node. */
const COUNT_CELLS = [
  { id: 'ok', label: 'ok', text: '100', value: 'count.ok', labelEm: 2.3 },
  { id: 'meh', label: 'meh', text: '50', value: 'count.meh', labelEm: 1.6 },
  { id: 'miss', label: 'miss', text: 'Miss', value: 'count.miss', labelEm: 3.1 },
  { id: 'break', label: 'neutral', text: 'SB', value: 'count.sliderBreak', labelEm: 1.9 },
] as const;

/** The bars, each in a cell of the width's share: the bar, and the lit top of the newest hit's. */
function barNodes(tokens: SetTokens, shape: HistogramPlain): StyleNode {
  const { bars } = shape;
  const height = `max(${bars.minHeight}, item.height * ${bars.height})`;
  const cell = `${bars.width} / count`;
  return {
    type: 'repeat',
    id: 'bins',
    each: 'hitError.bins',
    max: STYLE_PACK_LIMITS.hitErrorBins,
    item: {
      type: 'group',
      id: 'bin',
      x: `${bars.x} + index * (${cell})`,
      children: [
        {
          type: 'rect',
          id: 'bar',
          visible: 'item.count > 0',
          x: bars.gap / 2,
          y: `${bars.base} - ${height}`,
          width: `${cell} - ${bars.gap}`,
          height,
          fill: RESULT_COLOUR,
        },
        {
          type: 'rect',
          id: 'lit',
          visible: 'item.count > 0 and item.lit > 0',
          x: bars.gap / 2,
          y: `${bars.base} - ${height}`,
          width: `${cell} - ${bars.gap}`,
          height: bars.lit,
          fill: tokens.palette.mean,
          opacity: 'item.lit',
        },
      ],
    },
  };
}

/** Half the length of a title arrow from base to tip, as a share of its `half` height. */
const ARROW_DEPTH = 0.7;

/** A triangle `half` px either side of its middle, pointing left or right. */
function arrow(
  tokens: SetTokens,
  shape: HistogramPlain,
  id: string,
  x: number,
  points: 'left' | 'right',
): StyleNode {
  const { half, y } = shape.title.arrow;
  const reach = half * ARROW_DEPTH;
  return {
    type: 'polygon',
    id,
    x,
    y,
    fill: inkMuted(tokens),
    points:
      points === 'left'
        ? [
            [reach, -half],
            [reach, half],
            [-reach, 0],
          ]
        : [
            [-reach, -half],
            [-reach, half],
            [reach, 0],
          ],
  };
}

/** The title row: `EARLY` and `LATE` at the ends of the bars, the unstable rate between them. */
function titleNodes(tokens: SetTokens, shape: HistogramPlain): StyleNode[] {
  const { title, bars } = shape;
  const end = bars.x + bars.width;
  return [
    arrow(tokens, shape, 'early-arrow', bars.x + title.arrow.inset, 'left'),
    setLabel(tokens, {
      id: 'early',
      text: 'EARLY',
      x: bars.x + title.textInset,
      y: title.edgeY,
      size: title.size,
    }),
    arrow(tokens, shape, 'late-arrow', end - title.arrow.inset, 'right'),
    setLabel(tokens, {
      id: 'late',
      text: 'LATE',
      x: end - title.textInset,
      y: title.edgeY,
      align: 'right',
      size: title.size,
    }),
    {
      type: 'group',
      id: 'ur',
      width: 'box.width',
      layout: { direction: 'row', gap: title.gap, align: 'center' },
      children: [
        setLabel(tokens, {
          id: 'ur-label',
          text: 'UR',
          y: title.urLabelY,
          size: title.size,
        }),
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

/** The three windows as bands under the bars, the 50's under the 100's under the 300's. */
function windowNodes(shape: HistogramPlain): StyleNode[] {
  const { bars, windows } = shape;
  const middle = bars.x + bars.width / 2;
  const band = (id: string, x: string | number, width: string | number, fill: string) =>
    ({ type: 'rect', id, x, y: windows.y, width, height: windows.height, fill }) as const;
  return [
    band('band-50', bars.x, bars.width, 'theme.judgement.meh'),
    band('band-100', `${middle} - var(--w100)`, '2 * var(--w100)', 'theme.judgement.ok'),
    band('band-300', `${middle} - var(--w300)`, '2 * var(--w300)', 'theme.judgement.great'),
  ];
}

/** The mean error as a line across the bars and the windows, where `hitError.average` is. */
function meanLine(tokens: SetTokens, shape: HistogramPlain): StyleNode {
  const { bars, mean } = shape;
  const middle = bars.x + bars.width / 2;
  return {
    type: 'rect',
    id: 'mean',
    visible: 'var(--meanLine) and hitError.average != null',
    x: `${middle} + ${bars.width / 2} * ${windowShare('(hitError.average ?? 0)')} - ${mean.width / 2}`,
    y: mean.y,
    width: mean.width,
    height: mean.height,
    fill: tokens.palette.mean,
  };
}

/** The counts of 100s, 50s, misses and slider breaks in four cells, a line between cells. */
function countNodes(tokens: SetTokens, shape: HistogramPlain): StyleNode {
  const { counts, bars } = shape;
  const cellWidth = bars.width / COUNT_CELLS.length;
  const colours = {
    ok: 'theme.judgement.ok',
    meh: 'theme.judgement.meh',
    miss: 'theme.judgement.miss',
    neutral: tokens.palette.neutral,
  } as const;
  return {
    type: 'group',
    id: 'counts',
    visible: 'var(--counts)',
    children: [
      ...[1, 2, 3].map((index): StyleNode => ({
        type: 'rect',
        id: `divider-${index}`,
        x: bars.x + index * cellWidth - 0.5,
        y: counts.ruleY,
        width: 1,
        height: counts.rule,
        fill: tokens.palette.divider,
      })),
      ...COUNT_CELLS.map((cell, index): StyleNode => {
        // The name keeps what it needs and the number the rest of the cell, so that a count
        // with more digits than the cell has room for shrinks the two evenly.
        const labelRoom = Math.ceil(counts.labelSize * cell.labelEm);
        return {
          type: 'group',
          id: cell.id,
          x: bars.x + index * cellWidth,
          width: cellWidth,
          layout: { direction: 'row', gap: counts.gap, align: 'center' },
          children: [
            setLabel(tokens, {
              id: `${cell.id}-label`,
              text: cell.text,
              y: counts.labelY,
              size: counts.labelSize,
              colour: colours[cell.label],
              maxWidth: labelRoom,
              shrink: 'both',
            }),
            setText(tokens, {
              id: `${cell.id}-value`,
              text: `{${cell.value}}`,
              y: counts.valueY,
              size: counts.valueSize,
              weight: tokens.numberWeight,
              tabular: true,
              maxWidth: cellWidth - counts.gap - labelRoom,
              shrink: 'both',
            }),
          ],
        };
      }),
    ],
  };
}

/**
 * The hit error as a histogram of every hit of the play so far: a bar for each bin of
 * `hitError.bins`, coloured by the window the middle of its bin is in, with the newest hit's bar
 * lit at its top for a moment. The mean line and the counts are options.
 */
export function hitHistogramSet(tokens: SetTokens, shape: HistogramPlain): StylePackManifest {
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
            ...titleNodes(tokens, shape),
            barNodes(tokens, shape),
            ...windowNodes(shape),
            meanLine(tokens, shape),
            countNodes(tokens, shape),
          ],
        },
      ],
    },
    { id: 'histogram', name: 'Histogram' },
  );
}
