import { STYLE_PACK_LIMITS } from '../../../styles/style-pack-limits.ts';
import type { StyleNode } from '../../types.ts';
import { MEAN_SHOWN, meanLine, meanX } from './hit-histogram-parts.ts';
import type { WindowColours } from './hit-histogram-parts.ts';
import type { HistogramBars, HistogramMean, MeanTip } from './histogram-token-types.ts';
import { contrastOf, readableOn } from './tokens.ts';

const SURFACE = 'theme.surfaceSolid';

const MEAN_LEAST = 2;
/** At this contrast with the line one of the two is at 2:1 or more from any colour under them. */
const EDGE_LEAST = 4;
/** The least contrast of the newest hit: the looks' own themes go down to 1.47. */
const LIT_LEAST = 1.4;

interface Marks {
  readonly mean: { readonly fill: string; readonly bars: WindowColours };
  /** `other` is what the newest hit is drawn in where `fill` is lost. */
  readonly lit: {
    readonly fill: string;
    readonly bars: WindowColours;
    readonly other: WindowColours;
  };
}

export function markVars({ mean, lit }: Marks): Readonly<Record<string, string>> {
  // A bin has the colour of its middle, up to half a bin from the mean.
  const barAt = (side: '-' | '+'): string => {
    const at = `abs(hitError.average ?? 0) ${side} hitWindow.meh / ${STYLE_PACK_LIMITS.hitErrorBins}`;
    const { great, ok, meh } = mean.bars;
    return `(${at} <= hitWindow.great ? ${great} : (${at} <= hitWindow.ok ? ${ok} : ${meh}))`;
  };
  const lostOn = (ground: string): string =>
    `${contrastOf('var(--meanFill)', ground)} < ${MEAN_LEAST}`;
  const standsOut = (colour: string, bar: string): string =>
    [bar, SURFACE].map((ground) => `${contrastOf(colour, ground)} >= ${LIT_LEAST}`).join(' and ');
  const instead = (window: keyof WindowColours): string => {
    const [bar, other] = [lit.bars[window], lit.other[window]];
    const between = `mix(${bar}, ${SURFACE}, 0.5)`;
    return `(${standsOut(other, bar)} ? ${other} : mix(${other}, ${between}, 0.5))`;
  };
  const litOn = (window: keyof WindowColours, other: string): string =>
    `(${standsOut('var(--litFill)', lit.bars[window])} ? var(--litFill) : ${other})`;
  return {
    meanFill: mean.fill,
    meanEdge: readableOn('var(--meanFill)', SURFACE, { least: EDGE_LEAST }),
    barInside: barAt('-'),
    barOutside: barAt('+'),
    lostOnBar: `${lostOn('var(--barInside)')} or ${lostOn('var(--barOutside)')}`,
    meanLost: `var(--lostOnBar) or ${lostOn(SURFACE)}`,
    litFill: lit.fill,
    otherGreat: instead('great'),
    otherOk: instead('ok'),
    otherMeh: instead('meh'),
    litGreat: litOn('great', 'var(--otherGreat)'),
    litOk: litOn('ok', 'var(--otherOk)'),
    litMeh: litOn('meh', 'var(--otherMeh)'),
  };
}

export const LIT: WindowColours = {
  great: 'var(--litGreat)',
  ok: 'var(--litOk)',
  meh: 'var(--litMeh)',
};

export const inAllWindows = (colour: string): WindowColours => ({
  great: colour,
  ok: colour,
  meh: colour,
});

function tipNode(bars: HistogramBars, { y, half, depth }: MeanTip, fill: string): StyleNode {
  return {
    type: 'polygon',
    id: 'mean-tip',
    visible: MEAN_SHOWN,
    x: meanX(bars),
    y,
    points: [
      [-half, 0],
      [half, 0],
      [0, depth],
    ],
    fill,
  };
}

/** How far the edge of the tip goes above it, px: Riso has 0.67 px to the number of the title. */
const TIP_EDGE_ABOVE = 0.6;

export function edgedMean(bars: HistogramBars, mean: HistogramMean, tip?: MeanTip): StyleNode[] {
  const edge = 'var(--meanEdge)';
  const edges = [
    { ...meanLine(bars, { ...mean, width: mean.width + 2 }, edge), id: 'mean-edge' },
    ...(tip === undefined
      ? []
      : [
          {
            ...tipNode(
              bars,
              { y: tip.y - TIP_EDGE_ABOVE, half: tip.half + 2, depth: tip.depth + 2 },
              edge,
            ),
            id: 'mean-tip-edge',
          },
        ]),
  ];
  return [
    ...edges.map((node) => ({ ...node, visible: `${MEAN_SHOWN} and var(--meanLost)` })),
    meanLine(bars, mean, 'var(--meanFill)'),
    ...(tip === undefined ? [] : [tipNode(bars, tip, 'var(--meanFill)')]),
  ];
}
