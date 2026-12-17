/** The strain graph of a cut set: shards (bars with pointed tops) on a plate with cut corners. */

import type { StyleNode, StyleParam } from '../../types.ts';
import { cutEdge, cutPlate } from '../cut-draw.ts';
import { fitSpacingIn } from '../shared.ts';
import { FIT_WIDTH } from './fit.ts';
import { SET_BOXES } from './geometry.ts';
import { barMath } from './bar-math.ts';
import { setLabel, setText } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { StrainShard } from './strain-token-types.ts';

/** The graph's height in the pack's own pixels (see `fit.ts`). */
const HEIGHT = SET_BOXES.strainGraph.height;

/** The title: the name at the left and the skills at the right end. */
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
          text: 'Strain',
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
      setLabel(tokens, {
        id: 'title-skills',
        text: "{var(--showReading) ? 'Aim + speed + reading' : 'Aim + speed'}",
        x: `${FIT_WIDTH} - ${spec.x}`,
        y: spec.height / 2 + 0.5,
        align: 'right',
        size: spec.skillsSize,
        weight: spec.skillsWeight,
        maxWidth: `${FIT_WIDTH} - ${spec.skillsRoom}`,
        fitsSpacing: true,
      }),
    ],
  };
}

/** The chart of a cut set: its title, the plate, the shards and the playhead. */
export function shardGraph(
  tokens: SetTokens,
  shape: StrainShard,
): { params: StyleParam[]; vars: Record<string, string>; children: StyleNode[] } {
  const { inset, tip, cut, playhead } = shape;
  const { width, left, barWidth, top, readingBottom, bottom, played, position } = barMath(shape);
  const lifted = `(${played} and var(--showReading) and item.readingPart > 0) ? ${readingBottom} : ${top}`;
  const height = `${bottom} - (${lifted})`;
  const alternate = '(index - 2 * floor(index / 2)) < 1';
  const [playedA, playedB] = shape.played;
  const [unplayedA, unplayedB] = shape.unplayed;
  const rise = `min(${tip}, ${height})`;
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
      { key: 'reading', kind: 'colour', label: 'Reading colour', default: shape.reading },
      { key: 'showReading', kind: 'boolean', label: 'Show reading', default: true },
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
      {
        type: 'repeat',
        id: 'bars',
        each: 'var(--shown)',
        max: 200,
        item: {
          type: 'polygon',
          x: left,
          y: lifted,
          points: [
            [0, `(${height})`],
            [0, rise],
            [`(${barWidth}) / 2`, 0],
            [`(${barWidth})`, rise],
            [`(${barWidth})`, `(${height})`],
          ],
          fill: `${played} ? (${alternate} ? ${playedA} : ${playedB}) : (${alternate} ? ${unplayedA} : ${unplayedB})`,
        },
      },
      {
        // The top of each bar: the part of it that reading makes up.
        type: 'repeat',
        id: 'reading-bars',
        visible: 'var(--showReading)',
        each: 'var(--shown)',
        max: 200,
        item: {
          type: 'rect',
          visible: 'item.readingPart > 0',
          x: left,
          y: top,
          width: barWidth,
          height: `${readingBottom} - ${top}`,
          fill: `${played} ? var(--reading) : alpha(var(--reading), 0.4)`,
        },
      },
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
