/**
 * The two charts of the cards: the plays per month of a player (a grid with its ticks, the
 * years, the area and the month with the most plays marked) and the strain of a beatmap over its
 * time (the area, the times under it; one curve, or the skills stacked).
 */

import type { StyleNode } from '../../../types.ts';
import { ACCENT, RULE_COLOUR, num, tokenColour } from '../expr.ts';
import type { Timing } from '../motion.ts';
import { areaSeries, revealed, stepSeries } from './curve.ts';
import type { SeriesSpec } from './curve.ts';
import { cardText, placed } from './common.ts';
import type { PartContext } from './common.ts';

/** A series, with the second ink's copy before it in a look on paper. */
function inkedSeries(context: PartContext, spec: SeriesSpec): StyleNode[] {
  const { paper } = context.tokens;
  return paper.kind === 'none'
    ? [areaSeries(context, spec)]
    : [
        areaSeries(context, {
          ...spec,
          ink: { fill: paper.secondInk, off: paper.columns.off },
        }),
        areaSeries(context, spec),
      ];
}

/** A series alone. */
function plainSeries(context: PartContext, spec: SeriesSpec): StyleNode[] {
  return [areaSeries(context, spec)];
}

const TICK_SIZE = 20;
/** The distance between the dashes of a dashed line. */
const DASH = 8;
/** Where the labels of a chart stand: left of the ticks, below the baseline. */
const TICK_GAP = 14;
const AXIS_GAP = 10;

export interface ChartSpec {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  /** The chart is uncovered from the left over this. */
  readonly reveal: Timing;
}

export interface PlayCountSpec extends ChartSpec {
  /** The month with the most plays is marked from this timing. */
  readonly peak: Timing;
}

/** The nodes of the plays-per-month chart, at the origin of the chart's own group. */
export function playCountChart(context: PartContext, spec: PlayCountSpec): StyleNode[] {
  const { width, height, id } = spec;
  const y = (share: string): string => `${num(height)} - ${share} * ${num(height)}`;
  const peak = "indexOf(player.monthlyPlays, 'peak')";
  const marker = context.motions.progress(spec.peak);
  const dot = context.motions.progress(spec.peak, 'out-back(1.5)');
  const curveStyle = context.tokens.curve;
  const lineColour = curveStyle.peak === 'accent' ? `alpha(${ACCENT}, 0.8)` : 'alpha(#ffffff, 0.5)';
  const dotColour = curveStyle.peak === 'accent' ? ACCENT : '#ffffff';
  const series: SeriesSpec = {
    id: `${id}-area`,
    list: 'player.monthlyPlays',
    value: 'item.y',
    width,
    height,
    colour: tokenColour(curveStyle.colour),
    fill: curveStyle.fill,
  };
  const { plays } = curveStyle;
  const playsSeries =
    plays?.kind === 'steps'
      ? [stepSeries(context, series, plays.width)]
      : inkedSeries(context, series);
  return [
    {
      type: 'repeat',
      id: `${id}-grid`,
      each: 'player.monthlyPlays.ticks',
      max: 12,
      item: {
        type: 'rect',
        id: `${id}-gridline`,
        x: 0,
        y: y('item.y'),
        width,
        height: 1,
        fill: RULE_COLOUR,
      },
    },
    {
      type: 'repeat',
      id: `${id}-ticks`,
      each: 'player.monthlyPlays.ticks',
      max: 12,
      item: cardText(context, {
        id: `${id}-tick`,
        text: '{item.label}',
        x: -TICK_GAP,
        y: y('item.y'),
        align: 'right',
        valign: 'middle',
        size: TICK_SIZE,
        weight: 700,
        colour: 'theme.muted',
        flat: true,
      }),
    },
    {
      type: 'repeat',
      id: `${id}-years`,
      each: 'player.monthlyPlays.years',
      max: 12,
      item: cardText(context, {
        id: `${id}-year`,
        text: '{item.label}',
        x: `item.x * ${num(width)}`,
        y: num(height + AXIS_GAP),
        align: 'center',
        size: TICK_SIZE,
        weight: 700,
        colour: 'theme.muted',
        flat: true,
      }),
    },
    revealed(
      context,
      { id: `${id}-reveal`, x: 0, y: -20, width, height: height + 40 },
      spec.reveal,
      [
        {
          type: 'group',
          id: `${id}-series`,
          x: 0,
          y: 20,
          width,
          height,
          children: [...playsSeries],
        },
      ],
    ),
    { type: 'rect', id: `${id}-axis`, x: 0, y: height, width, height: 1, fill: RULE_COLOUR },
    {
      type: 'repeat',
      id: `${id}-peak`,
      each: `slice(player.monthlyPlays, ${peak}, ${peak} + 1)`,
      max: 1,
      item: {
        type: 'group',
        id: `${id}-marker`,
        width: 0,
        height: 0,
        opacity: marker,
        children: [
          curveStyle.kind === 'line'
            ? {
                // A dashed line: short strokes along the top of the chart's highest month, in
                // a group that stands at the height of the month.
                type: 'group',
                id: `${id}-peakline`,
                x: 0,
                y: y('item.y'),
                width: 0,
                height: 0,
                children: [
                  {
                    type: 'repeat',
                    id: `${id}-dashes`,
                    count: String(Math.floor(width / DASH)),
                    max: Math.floor(width / DASH),
                    x: 0,
                    y: 0,
                    width: 0,
                    height: 0,
                    item: {
                      type: 'rect',
                      id: `${id}-dash`,
                      x: `index * ${DASH}`,
                      width: 2,
                      height: 1.5,
                      fill: lineColour,
                    },
                  },
                ],
              }
            : {
                type: 'polygon',
                id: `${id}-peakline`,
                points: [
                  [0, y('item.y')],
                  [width, y('item.y')],
                ],
                close: 'none',
                stroke: { width: 1.5, colour: lineColour },
              },
          ...(curveStyle.dot
            ? [
                {
                  type: 'ellipse',
                  id: `${id}-dot`,
                  x: `item.x * ${num(width)} - 6`,
                  y: `${y('item.y')} - 6`,
                  width: 12,
                  height: 12,
                  fill: dotColour,
                  scale: `0.6 + 0.4 * ${dot}`,
                } satisfies StyleNode,
              ]
            : []),
        ],
      },
    },
  ];
}

export interface StrainSpec extends ChartSpec {
  /** The skills are stacked (aim, then speed, reading and flashlight on top); else one curve. */
  readonly stacked?: boolean;
  /**
   * The chart of a play that failed: the curve is drawn in the danger colour up to where the
   * play stopped (`play.failedFraction`), in the muted colour after it, with a line at that
   * place; a play that did not fail has none of this and is drawn as `stacked` says.
   */
  readonly failed?: boolean;
  /** The times under the chart (default: drawn). */
  readonly axis?: boolean;
}

export interface StrainLayer {
  value: string;
  base?: string;
  colour: string;
  fill: number;
  visible?: string;
}

/**
 * Layers of one colour that lie on each other (listed topmost first) are one layer: it is as
 * high as the highest and rests where the lowest does. It shows wherever either of the two would
 * show, whichever of them has the test: a layer without a `visible` test always shows, so the
 * merged one does too, and two tests are joined with `or`. (What a test hides is a skill the
 * play lacks, whose values are zero, so the merged layer has no height there.) Its fill is the
 * larger of the two, so that neither part is fainter than it was alone.
 *
 * @internal Exported for its test.
 */
export function mergedLayers(layers: readonly StrainLayer[]): StrainLayer[] {
  const merged: StrainLayer[] = [];
  for (const layer of layers) {
    const above = merged.at(-1);
    if (above === undefined || above.colour !== layer.colour) {
      merged.push(layer);
      continue;
    }
    const visible =
      above.visible === undefined || layer.visible === undefined
        ? undefined
        : `(${above.visible}) or (${layer.visible})`;
    merged[merged.length - 1] = {
      value: above.value,
      colour: above.colour,
      fill: Math.max(above.fill, layer.fill),
      ...(layer.base === undefined ? {} : { base: layer.base }),
      ...(visible === undefined ? {} : { visible }),
    };
  }
  return merged;
}

/** The layers of the strain curve, the topmost first: each is as high as the skills below it and itself. */
function strainLayers(context: PartContext, stacked: boolean): StrainLayer[] {
  const { skills, curve } = context.tokens;
  if (!stacked) {
    return [{ value: 'item.value', colour: tokenColour(curve.colour), fill: 0.18 }];
  }
  const colour = tokenColour;
  return mergedLayers([
    {
      value: 'item.aim + item.speed + item.reading + item.flashlight',
      base: 'item.aim + item.speed + item.reading',
      colour: colour(skills.flashlight),
      fill: 0.55,
      // Without flashlight this layer would only cover the one under it again.
      visible: 'beatmap.strainCurve.flashlight',
    },
    {
      value: 'item.aim + item.speed + item.reading',
      base: 'item.aim + item.speed',
      colour: colour(skills.reading),
      fill: 0.55,
    },
    { value: 'item.aim + item.speed', base: 'item.aim', colour: colour(skills.speed), fill: 0.55 },
    { value: 'item.aim', colour: colour(skills.aim), fill: Math.max(curve.fill, 0.55) },
  ]);
}

/**
 * The test that shows a layer: not for a failed play's own chart, and when it has its data. The
 * layer's own test is put in parentheses next to the other, since a merged layer's test is an `or`,
 * which binds looser than `and`.
 *
 * @internal Exported for its test.
 */
export function layerVisible(failed: boolean, own: string | undefined): { visible?: string } {
  if (!failed) return own === undefined ? {} : { visible: own };
  return {
    visible: own === undefined ? 'play.failedAt == null' : `play.failedAt == null and (${own})`,
  };
}

/** The line at the place a failed play stopped. */
const FAIL_LINE = 4;

/** The curve of a failed play: danger up to where it stopped, muted after it, and the line. */
function failedSeries(context: PartContext, spec: StrainSpec): StyleNode[] {
  const { width, height, id } = spec;
  const stop = 'play.failedFraction';
  const curve = (name: string, colour: string): StyleNode =>
    areaSeries(context, {
      id: `${id}-${name}`,
      list: 'beatmap.strainCurve',
      value: 'item.value',
      width,
      height,
      colour,
      fill: 0.3,
    });
  const half = (name: string, from: string, wide: string, colour: string): StyleNode => ({
    type: 'group',
    id: `${id}-${name}-clip`,
    visible: 'play.failedAt != null',
    x: from,
    y: -20,
    width: wide,
    height: height + 40,
    clip: true,
    children: [placed(`${id}-${name}-at`, { x: `-(${from})`, y: 20 }, [curve(name, colour)])],
  });
  return [
    half('before', '0', `${num(width)} * ${stop}`, 'theme.judgement.miss'),
    half('after', `${num(width)} * ${stop}`, `${num(width)} * (1 - ${stop})`, 'theme.muted'),
    {
      type: 'rect',
      id: `${id}-stop`,
      visible: 'play.failedAt != null',
      x: `${num(width)} * ${stop} - ${FAIL_LINE / 2}`,
      y: -12,
      width: FAIL_LINE,
      height: height + 12,
      fill: 'theme.judgement.miss',
    },
  ];
}

/** The nodes of the strain chart, at the origin of the chart's own group. */
export function strainChart(context: PartContext, spec: StrainSpec): StyleNode[] {
  const { width, height, id } = spec;
  const layers = strainLayers(context, spec.stacked === true);
  const label = (name: string, align: 'left' | 'center', visible: string): StyleNode => ({
    type: 'repeat',
    id: `${id}-times-${name}`,
    each: 'beatmap.strainCurve.ticks',
    max: 12,
    item: cardText(context, {
      id: `${id}-time-${name}`,
      visible,
      text: '{item.label}',
      x: `item.x * ${num(width)}`,
      y: num(height + AXIS_GAP),
      align,
      size: TICK_SIZE,
      weight: 700,
      colour: 'theme.muted',
      flat: true,
    }),
  });
  return [
    revealed(
      context,
      { id: `${id}-reveal`, x: 0, y: -20, width, height: height + 40 },
      spec.reveal,
      [
        {
          type: 'group',
          id: `${id}-series`,
          x: 0,
          y: 20,
          width,
          height,
          children: [
            ...(spec.failed === true ? failedSeries(context, spec) : []),
            ...layers.flatMap((layer, at) =>
              (spec.stacked === true ? plainSeries : inkedSeries)(context, {
                id: `${id}-layer${at}`,
                ...layerVisible(spec.failed === true, layer.visible),
                list: 'beatmap.strainCurve',
                value: layer.value,
                ...(layer.base === undefined ? {} : { base: layer.base }),
                width,
                height,
                colour: layer.colour,
                fill: layer.fill,
              }),
            ),
          ],
        },
      ],
    ),
    { type: 'rect', id: `${id}-axis`, x: 0, y: height, width, height: 1, fill: RULE_COLOUR },
    ...(spec.axis === false
      ? []
      : [label('first', 'left', 'item.x < 0.01'), label('rest', 'center', 'item.x >= 0.01')]),
  ];
}
