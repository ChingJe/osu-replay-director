/**
 * The strain graph of a set that draws it as lines (`StrainLines`): three lines over the sections
 * of the beatmap on a faint grid and a scale of ticks, in brackets. `strain-graph.ts` places it.
 */

import type { StyleNode, StyleParam } from '../../types.ts';
import { brackets } from '../bracket-draw.ts';
import { DIM_PLAYED, dimmedIf } from '../strain-shared.ts';
import { tickRow } from '../tick-scale.ts';
import { FIT_WIDTH } from './fit.ts';
import { STRAIN_GRAPH_HEIGHT as HEIGHT } from './geometry.ts';
import { setLabel } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { StrainLines } from './strain-token-types.ts';

type Skill = 'aim' | 'speed' | 'reading';

/** One skill as a line over the sections; the ends sit on the first and last section. */
function skillLine(shape: StrainLines, skill: Skill, suffix: string): StyleNode {
  const width = { aim: shape.aimWidth, speed: shape.speedWidth, reading: shape.readingWidth }[
    skill
  ];
  return {
    type: 'polygon',
    id: `${skill}-${suffix}`,
    each: 'strains',
    ...(skill === 'reading'
      ? { visible: 'var(--showReading) and (strains.readingPeak ?? 0) >= 0.02' }
      : {}),
    pointX: '(index + 0.5) * var(--graphWidth) / count',
    pointY: `1 + (1 - item.${skill}) * (var(--graphHeight) - 2)`,
    stroke: {
      width,
      colour: suffix === 'played' ? dimmedIf('true', `var(--${skill})`, 0.4) : `var(--${skill})`,
      join: 'round',
    },
    close: 'none',
  };
}

/** The three lines, the reading first so that the aim lies on top. */
function lines(shape: StrainLines, suffix: string): StyleNode[] {
  return (['reading', 'speed', 'aim'] as const).map((skill) => skillLine(shape, skill, suffix));
}

/** A legend entry: a swatch in the skill's colour and its short name. */
function legendEntry(tokens: SetTokens, shape: StrainLines, skill: Skill, name: string): StyleNode {
  const { swatch, nameGap, nameSize, nameY } = shape.legend;
  return {
    type: 'group',
    id: `${skill}-key`,
    ...(skill === 'reading' ? { visible: 'var(--showReading)' } : {}),
    hug: true,
    layout: { direction: 'row', gap: nameGap },
    children: [
      {
        type: 'group',
        id: `${skill}-slot`,
        width: swatch.width,
        height: swatch.width,
        children: [
          {
            type: 'rect',
            id: `${skill}-swatch`,
            y: swatch.drop,
            width: swatch.width,
            height: swatch.height,
            fill: `var(--${skill})`,
          },
        ],
      },
      setLabel(tokens, { id: `${skill}-name`, text: name, y: nameY, size: nameSize }),
    ],
  };
}

/** The params, variables and nodes of the strain graph drawn as lines. */
export function linesGraph(
  tokens: SetTokens,
  shape: StrainLines,
  titled: boolean,
): { params: StyleParam[]; vars: Record<string, string>; children: StyleNode[] } {
  const { inset, height, scaleTicks, scaleEvery, playhead } = shape;
  const visible = 'var(--right) > 0 and var(--right) < var(--graphWidth)';
  const [aim, speed, reading] = shape.legend.names;
  return {
    params: [
      { key: 'aim', kind: 'colour', label: 'Aim colour', default: shape.aim },
      { key: 'speed', kind: 'colour', label: 'Speed colour', default: shape.speed },
      { key: 'reading', kind: 'colour', label: 'Reading colour', default: shape.reading },
      { key: 'title', kind: 'boolean', label: 'Title', default: titled },
      { key: 'legend', kind: 'boolean', label: 'Legend', default: titled },
      { key: 'dim', kind: 'boolean', label: 'Dim the part not played', default: true },
      DIM_PLAYED,
      { key: 'showReading', kind: 'boolean', label: 'Show reading', default: true },
    ],
    vars: {
      graphWidth: `${FIT_WIDTH} - ${2 * inset.x}`,
      graphHeight: String(height),
      // The played part and the playhead move by the half pixel.
      right: 'round((strains.position ?? 0) * var(--graphWidth) * 2) / 2',
    },
    children: [
      brackets('frame', {
        width: FIT_WIDTH,
        height: HEIGHT,
        arm: shape.arm,
      }),
      {
        ...setLabel(tokens, {
          id: 'title',
          visible: 'var(--title)',
          text: 'Difficulty',
          x: inset.x,
          y: shape.title.y,
          size: shape.title.size,
        }),
      },
      {
        type: 'group',
        id: 'legend',
        visible: 'var(--legend)',
        x: inset.x,
        y: shape.legend.y,
        width: `${FIT_WIDTH} - ${2 * inset.x}`,
        height: shape.legend.height,
        layout: { direction: 'row', gap: shape.legend.gap, align: 'end' },
        children: [
          legendEntry(tokens, shape, 'aim', aim),
          legendEntry(tokens, shape, 'speed', speed),
          legendEntry(tokens, shape, 'reading', reading),
        ],
      },
      {
        type: 'group',
        id: 'chart',
        x: inset.x,
        y: inset.y,
        width: 'var(--graphWidth)',
        height: 'var(--graphHeight)',
        children: [
          ...[1, 2, 3].map((i): StyleNode => ({
            type: 'rect',
            id: `grid-${i}`,
            y: `var(--graphHeight) * ${i} / 4`,
            width: 'var(--graphWidth)',
            height: 1,
            fill: shape.grid,
          })),
          tickRow({
            id: 'scale',
            itemId: 'scale-tick',
            count: scaleTicks,
            every: scaleEvery,
            long: 6,
            short: 3,
            x: `index * var(--graphWidth) / ${scaleTicks - 1} - 0.5`,
            y: 'var(--graphHeight) + 2',
            fill: 'theme.muted',
          }),
          {
            type: 'group',
            id: 'unplayed',
            opacity: shape.unplayedOpacity,
            visible: 'var(--dim)',
            children: lines(shape, 'unplayed'),
          },
          {
            type: 'group',
            id: 'played',
            clip: true,
            width: '(var(--dim) or var(--dimPlayed)) ? var(--right) : var(--graphWidth)',
            height: 'var(--graphHeight) + 4',
            children: lines(shape, 'played'),
          },
          {
            type: 'group',
            id: 'ahead',
            visible: 'var(--dimPlayed) and not var(--dim)',
            clip: true,
            x: 'var(--right)',
            width: 'max(0, var(--graphWidth) - var(--right))',
            height: 'var(--graphHeight) + 4',
            children: [
              {
                type: 'group',
                id: 'ahead-lines',
                x: '-var(--right)',
                children: lines(shape, 'ahead'),
              },
            ],
          },
          {
            type: 'rect',
            id: 'playhead',
            visible,
            x: `var(--right) - ${playhead.width / 2}`,
            y: -playhead.overhang,
            width: playhead.width,
            height: `var(--graphHeight) + ${2 * playhead.overhang}`,
            fill: 'theme.accent',
          },
          {
            type: 'polygon',
            id: 'playhead-tip',
            visible,
            points: [
              [`var(--right) - ${playhead.tip}`, -9],
              [`var(--right) + ${playhead.tip}`, -9],
              ['var(--right)', -3],
            ],
            fill: 'theme.accent',
          },
        ],
      },
    ],
  };
}
