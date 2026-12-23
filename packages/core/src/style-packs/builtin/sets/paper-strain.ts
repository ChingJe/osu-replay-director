/** The strain graph on a plate of paper: aim and speed printed over each other, reading as a line. */

import type { StyleNode, StyleParam } from '../../types.ts';
import { DIM_PLAYED, HAS_SECTIONS, curveNode } from '../strain-shared.ts';
import { FIT_WIDTH } from './fit.ts';
import { STRAIN_GRAPH_HEIGHT as HEIGHT } from './geometry.ts';
import { paperLabel, paperPlate } from './paper.ts';
import { rect } from '../paper-draw.ts';
import type { SetTokens } from './token-types.ts';
import type { StrainPaper } from './paper-token-types.ts';

/** The share of the graph's height the reading has to reach somewhere to be outlined. */
const READING_OUTLINE_MIN = 0.02;

type Skill = 'aim' | 'speed' | 'reading';

/** A legend entry: a swatch in the skill's colour and its name. */
function key(tokens: SetTokens, shape: StrainPaper, skill: Skill): StyleNode {
  const { swatch, size } = shape.legend;
  return {
    type: 'group',
    id: `${skill}-key`,
    hug: true,
    layout: { direction: 'row', gap: 5 },
    children: [
      {
        type: 'group',
        id: `${skill}-slot`,
        width: swatch.width,
        height: 18,
        children: [
          rect(`${skill}-swatch`, {
            y: swatch.y,
            width: swatch.width,
            height: swatch.height,
            fill: `var(--${skill})`,
          }),
        ],
      },
      paperLabel(tokens, size, {
        id: `${skill}-name`,
        text: skill,
        y: 9.5,
        maxWidth: shape.legend.room[skill],
        shrink: 'both',
        fitsSpacing: true,
      }),
    ],
  };
}

/** The strain graph's parameters, variables and root for a set that prints on paper. */
export function paperStrain(
  tokens: SetTokens,
  shape: StrainPaper,
): { params: StyleParam[]; vars: Record<string, string>; root: StyleNode[] } {
  const { off, chart, legend } = shape;
  const area = (skill: 'aim' | 'speed', extra: Partial<StyleNode>): StyleNode => ({
    ...curveNode({
      id: `${skill}-area`,
      width: 'var(--graphWidth)',
      y: `1 + (1 - item.${skill}) * (var(--graphHeight) - 2)`,
      bottom: 'var(--graphHeight)',
      paint: { fill: `var(--${skill})` },
    }),
    blend: 'multiply',
    ...extra,
  });
  const plateWidth = `${FIT_WIDTH} - ${off}`;
  return {
    params: [
      { key: 'aim', kind: 'colour', label: 'Aim colour', default: shape.aim },
      { key: 'speed', kind: 'colour', label: 'Speed colour', default: shape.speed },
      { key: 'reading', kind: 'colour', label: 'Reading colour', default: shape.reading },
      { key: 'title', kind: 'boolean', label: 'Title', default: true },
      { key: 'legend', kind: 'boolean', label: 'Legend', default: true },
      { key: 'dim', kind: 'boolean', label: 'Dim the part not played', default: true },
      // On dark paper the whole graph is dimmed already.
      { ...DIM_PLAYED, enabledIf: 'not var(--darkPaper)' },
      { key: 'darkPaper', kind: 'boolean', label: 'Dark paper', default: false },
      { key: 'showReading', kind: 'boolean', label: 'Show reading', default: true },
    ],
    vars: {
      graphWidth: `${FIT_WIDTH} - ${2 * chart.x + off}`,
      graphHeight: String(chart.height),
      // How far over the chart the part played is dimmed: up to the texts, or the whole plate.
      above: `(var(--title) or var(--legend)) ? 2 : ${chart.y}`,
      right: 'round((strains.position ?? 0) * var(--graphWidth) * 2) / 2',
    },
    root: [
      {
        type: 'group',
        id: 'known',
        visible: HAS_SECTIONS,
        width: FIT_WIDTH,
        height: HEIGHT,
        children: [
          paperPlate(shape, 'plate', { width: plateWidth, height: HEIGHT - off, off }),
          paperLabel(tokens, shape.title.size, {
            id: 'title',
            visible: 'var(--title)',
            text: 'Difficulty',
            x: shape.title.x,
            y: shape.title.y,
            colour: 'theme.text',
            maxWidth: shape.title.maxWidth,
            shrink: 'both',
            fitsSpacing: true,
          }),
          {
            type: 'group',
            id: 'legend',
            visible: 'var(--legend)',
            x: legend.x,
            y: legend.y,
            width: `${FIT_WIDTH} - ${off} - ${legend.x} - 10`,
            height: 18,
            layout: { direction: 'row', gap: legend.gap, align: 'end' },
            children: [
              key(tokens, shape, 'aim'),
              key(tokens, shape, 'speed'),
              { ...key(tokens, shape, 'reading'), visible: 'var(--showReading)' },
            ],
          },
          {
            type: 'group',
            id: 'chart',
            x: chart.x,
            y: chart.y,
            width: 'var(--graphWidth)',
            height: 'var(--graphHeight)',
            children: [
              area('aim', {}),
              area('speed', { opacity: shape.speedStrength }),
              curveNode({
                id: 'reading-line',
                visible: `var(--showReading) and (strains.readingPeak ?? 0) >= ${READING_OUTLINE_MIN}`,
                width: 'var(--graphWidth)',
                y: '1 + (1 - item.reading) * (var(--graphHeight) - 2)',
                paint: { stroke: { width: shape.line, colour: 'var(--reading)' } },
              }),
              rect('dim', {
                visible: 'var(--dim)',
                x: 'var(--right)',
                y: -2,
                width: 'max(0, var(--graphWidth) - var(--right) + 1)',
                height: 'var(--graphHeight) + 3',
                fill: `alpha(theme.surface, ${shape.cover})`,
              }),
              rect('dim-played', {
                visible: 'var(--dimPlayed) or var(--darkPaper)',
                x: -chart.x,
                y: `-var(--above)`,
                width: `var(--darkPaper) ? ${plateWidth} : var(--right) + ${chart.x}`,
                height: `${HEIGHT - off - chart.y} + var(--above)`,
                fill: 'alpha(theme.text, 0.6)',
              }),
              rect('marker', {
                visible: 'var(--right) > 0 and var(--right) < var(--graphWidth)',
                x: 'var(--right) - 1',
                y: -4,
                width: 2,
                height: 'var(--graphHeight) + 6',
                fill: 'theme.text',
              }),
            ],
          },
        ],
      },
    ],
  };
}
