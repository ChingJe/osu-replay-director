/** The strain graph of a cut set: shards (bars with pointed tops) on a plate with cut corners. */

import type { StyleNode, StyleParam } from '../../types.ts';
import { cutEdge, cutPlate } from '../cut-draw.ts';
import { fitSpacingIn } from '../shared.ts';
import { DIM_PLAYED, dimmedIf } from '../strain-shared.ts';
import { FIT_WIDTH } from './fit.ts';
import { STRAIN_GRAPH_HEIGHT as HEIGHT } from './geometry.ts';
import { barMath, barsBox } from './bar-math.ts';
import { setLabel, setText } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { StrainShard } from './strain-token-types.ts';

/** One entry of the legend: a diamond in the skill's colour and its name. */
function key(
  tokens: SetTokens,
  shape: StrainShard,
  id: string,
  text: string,
  fill: string,
): StyleNode {
  const spec = shape.title;
  const side = spec.keySize;
  return {
    type: 'group',
    id: `${id}-key`,
    hug: true,
    layout: { direction: 'row', gap: 5 },
    children: [
      {
        type: 'group',
        id: `${id}-slot`,
        width: side,
        height: spec.height,
        children: [
          {
            type: 'polygon',
            id: `${id}-swatch`,
            y: spec.height / 2,
            points: [
              [side / 2, -side / 2],
              [side, 0],
              [side / 2, side / 2],
              [0, 0],
            ],
            fill,
          },
        ],
      },
      setLabel(tokens, {
        id: `${id}-name`,
        text,
        y: spec.height / 2 + 0.5,
        size: spec.skillsSize,
        weight: spec.skillsWeight,
        maxWidth: spec.skillsRoom,
        fitsSpacing: true,
      }),
    ],
  };
}

/** The title: the name at the left and the legend of the two layers after it. */
function title(tokens: SetTokens, shape: StrainShard): StyleNode {
  const spec = shape.title;
  return {
    type: 'group',
    id: 'title',
    visible: 'var(--legend)',
    children: [
      {
        ...setText(tokens, {
          id: 'title-name',
          text: 'Difficulty',
          x: spec.x,
          y: spec.height / 2,
          size: spec.size,
          weight: spec.weight,
          font: 'theme.body',
          uppercase: true,
          letterSpacing: `theme.letterSpacing * ${spec.size}`,
        }),
        fitSpacing: fitSpacingIn(tokens.fitSpacing),
      },
      {
        type: 'group',
        id: 'legend',
        x: spec.legendX,
        width: `${FIT_WIDTH} - ${spec.legendX} - ${spec.x}`,
        height: spec.height,
        layout: { direction: 'row', gap: 10, align: 'end' },
        children: [
          key(tokens, shape, 'aim', 'Aim', shape.front.played),
          key(tokens, shape, 'rest', 'Speed + reading', shape.back.played),
        ],
      },
    ],
  };
}

/** The bars of one layer: `height` is the expression of a bar's height, the bars stand on the chart's floor. */
function layer(
  id: string,
  shape: StrainShard,
  math: ReturnType<typeof barMath>,
  height: string,
  fills: readonly [string, string],
): StyleNode {
  const { left, barWidth, bottom, played, passed } = math;
  const rise = `min(${shape.tip}, ${height})`;
  return {
    type: 'repeat',
    id,
    each: 'var(--shown)',
    max: 200,
    item: {
      type: 'polygon',
      x: left,
      y: `${bottom} - (${height})`,
      points: [
        [0, `(${height})`],
        [0, rise],
        [`(${barWidth}) / 2`, 0],
        [`(${barWidth})`, rise],
        [`(${barWidth})`, `(${height})`],
      ],
      fill: `${played} ? ${dimmedIf(passed, fills[0], 0.4)} : ${fills[1]}`,
    },
  };
}

/** The chart of a cut set: its title, the plate, the shards and the playhead. */
export function shardGraph(
  tokens: SetTokens,
  shape: StrainShard,
): { params: StyleParam[]; vars: Record<string, string>; children: StyleNode[] } {
  const { inset, cut, playhead } = shape;
  const math = barMath({ ...barsBox(inset, 0), gap: shape.gap });
  const { width, top, bottom, position } = math;
  const total = `(${bottom} - (${top}))`;
  // The aim's share of the bar: the part of its height the aim strain makes up of the three skills.
  const aim = `min(${total}, max(1, round(${total} * item.aim / max(item.aim + item.speed + item.reading, 0.0001))))`;
  const playheadX = `${inset.x} + ${position} * (${width}) - ${playhead.width / 2}`;
  return {
    params: [
      {
        key: 'bars',
        kind: 'number',
        label: 'Bars',
        default: shape.count,
        min: 20,
        max: 200,
        step: 1,
      },
      { key: 'legend', kind: 'boolean', label: 'Title', default: true },
      { key: 'dim', kind: 'boolean', label: 'Dim the part not played', default: true },
      DIM_PLAYED,
    ],
    vars: {
      shown: 'bins(strains, var(--bars))',
      top: `var(--legend) ? ${shape.title.height} : 0`,
      slot: `floor(${width}) / length(var(--shown))`,
    },
    children: [
      title(tokens, shape),
      cutPlate('chart', {
        y: 'var(--top)',
        width: FIT_WIDTH,
        height: `${HEIGHT} - var(--top)`,
        cut,
        fill: 'theme.surface',
      }),
      cutEdge('chart-edge', { y: 'var(--top)', cut }),
      layer('bars', shape, math, total, [shape.back.played, shape.back.unplayed]),
      layer('aim-bars', shape, math, aim, [shape.front.played, shape.front.unplayed]),
      {
        type: 'rect',
        id: 'playhead',
        visible: 'strains.position != null',
        x: playheadX,
        y: `var(--top) + ${playhead.inset}`,
        width: playhead.width,
        height: `${HEIGHT} - var(--top) - ${2 * playhead.inset}`,
        fill: shape.playheadFill,
      },
      {
        type: 'polygon',
        id: 'playhead-diamond',
        visible: 'strains.position != null',
        x: `${playheadX} + ${playhead.width / 2}`,
        y: `var(--top) + ${Math.max(playhead.inset, playhead.diamond)}`,
        points: [
          [0, -playhead.diamond],
          [playhead.diamond, 0],
          [0, playhead.diamond],
          [-playhead.diamond, 0],
        ],
        fill: shape.diamondFill,
      },
    ],
  };
}
