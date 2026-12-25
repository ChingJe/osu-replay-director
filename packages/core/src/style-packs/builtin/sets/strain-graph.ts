import type { StyleNode, StylePackManifest, StyleParam } from '../../types.ts';
import { barMath, barsBox } from './bar-math.ts';
import { shardGraph } from './shard-strain.ts';
import { linesGraph } from './lines-strain.ts';
import { DIM_PLAYED, HAS_SECTIONS, curveNode, dimmedIf } from '../strain-shared.ts';
import { fitSpacingIn } from '../shared.ts';
import { edgeRoom } from '../line-edges.ts';
import { FIT_WIDTH } from './fit.ts';
import { STRAIN_GRAPH_HEIGHT as HEIGHT } from './geometry.ts';
import { sharedPlace } from './vertical/geometry.ts';
import { paperStrain } from './paper-strain.ts';
import { setLabel, setManifest, setText } from './tokens.ts';
import type { SetVariant } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { StrainBars } from './strain-token-types.ts';

/** The share of the graph's height the reading has to reach somewhere to be outlined (2 to 3 px). */
const READING_OUTLINE_MIN = 0.02;

/** A legend entry: a swatch in the skill's colour and its name, from `x`. */
function legendEntry(
  tokens: SetTokens,
  skill: 'aim' | 'speed' | 'reading',
  label: string,
  x: number,
): StyleNode[] {
  return [
    {
      type: 'rect',
      id: `${skill}-swatch`,
      x,
      y: 'var(--graphHeight) + 11',
      width: 20,
      height: 9,
      radius: 2,
      fill: `var(--${skill})`,
    },
    setText(tokens, {
      id: `${skill}-name`,
      text: label,
      x: x + 26,
      y: 'var(--graphHeight) + 15.5',
      size: 14,
      weight: 600,
      font: 'theme.body',
    }),
  ];
}

/** The chart of a set with bars: the strain of the beatmap as bars, and its title. */
function barsGraph(
  tokens: SetTokens,
  bars: StrainBars,
  room: number,
  titled: boolean,
): { params: StyleParam[]; vars: Record<string, string>; children: StyleNode[] } {
  const { inset, title, playhead, plates } = bars;
  const chart = barsBox(inset, room);
  const { side } = chart;
  const { width, left, barWidth, top, readingBottom, bottom, played, passed, position } = barMath({
    ...chart,
    gap: bars.gap,
  });
  const inPlay = (colour: string): string => dimmedIf(passed, colour, 0.58);
  return {
    params: [
      {
        key: 'bars',
        kind: 'number',
        label: 'Bars',
        default: bars.count,
        min: 20,
        max: 200,
        step: 1,
      },
      { key: 'legend', kind: 'boolean', label: 'Title', default: titled },
      { key: 'dim', kind: 'boolean', label: 'Dim the part not played', default: true },
      DIM_PLAYED,
      { key: 'reading', kind: 'colour', label: 'Reading colour', default: bars.reading },
      { key: 'showReading', kind: 'boolean', label: 'Show reading', default: true },
    ],
    vars: {
      shown: 'bins(strains, var(--bars))',
      // The chart starts under the title, when there is one.
      top: `var(--legend) ? ${title.height} : 0`,
      ...chart.vars,
      slot: `floor(${width}) / length(var(--shown))`,
    },
    children: [
      {
        type: 'group',
        id: 'title',
        visible: 'var(--legend)',
        children: [
          ...(plates
            ? [
                {
                  type: 'rect',
                  id: 'title-block',
                  width: FIT_WIDTH,
                  height: title.height,
                  fill: 'theme.surface',
                } satisfies StyleNode,
                {
                  type: 'rect',
                  id: 'title-mark',
                  width: 5,
                  height: title.height,
                  fill: 'theme.accent',
                } satisfies StyleNode,
              ]
            : []),
          {
            type: 'group',
            id: 'title-words',
            x: title.x,
            width: `${FIT_WIDTH} - ${title.x}`,
            // The words are as wide as they are; a title that comes out wider than the graph
            // (a wider font than the set was made for, capitals) is drawn smaller as a whole.
            hug: true,
            fitWidth: `${FIT_WIDTH} - ${title.x}`,
            origin: [0, '50%'],
            layout: { direction: 'row', gap: 14, align: 'start' },
            children: [
              {
                ...setText(tokens, {
                  id: 'title-name',
                  text: 'Strain',
                  y: title.height / 2,
                  size: title.size,
                  weight: tokens.labelWeight,
                  font: 'theme.body',
                  uppercase: true,
                  letterSpacing: `theme.letterSpacing * ${title.size}`,
                }),
                fitSpacing: fitSpacingIn(tokens.fitSpacing),
              },
              ...(title.swatch === null
                ? []
                : [
                    {
                      type: 'rect',
                      id: 'title-swatch',
                      y: (title.height - title.swatch) / 2,
                      width: title.swatch,
                      height: title.swatch,
                      fill: 'theme.accent',
                    } satisfies StyleNode,
                  ]),
              {
                ...setLabel(tokens, {
                  id: 'title-skills',
                  text: "{var(--showReading) ? 'Aim + speed + reading' : 'Aim + speed'}",
                  size: title.skillsSize,
                  fitsSpacing: true,
                  y: title.height / 2 + 0.5,
                }),
                // The skills follow the theme's letter case, or are in capitals like the name.
                ...(title.capitalSkills ? { uppercase: true as const } : {}),
              },
            ],
          },
        ],
      },
      ...(plates
        ? [
            {
              type: 'rect',
              id: 'chart',
              y: 'var(--top)',
              width: FIT_WIDTH,
              height: `${HEIGHT} - var(--top)`,
              fill: 'theme.surface',
            } satisfies StyleNode,
          ]
        : []),
      {
        type: 'repeat',
        id: 'bars',
        each: 'var(--shown)',
        max: 200,
        item: {
          type: 'rect',
          x: left,
          // A played bar under a reading segment starts where the segment ends: on a pixel both
          // half covered, the colour under it would show through. A bar not played yet stays
          // whole under its translucent segment, as before.
          y: `(${played} and var(--showReading) and item.readingPart > 0) ? ${readingBottom} : ${top}`,
          width: barWidth,
          height: `${bottom} - ((${played} and var(--showReading) and item.readingPart > 0) ? ${readingBottom} : ${top})`,
          fill: `${played} ? ${inPlay(bars.fill)} : ${bars.unplayed}`,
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
          fill: `${played} ? ${inPlay('var(--reading)')} : alpha(var(--reading), 0.4)`,
        },
      },
      {
        type: 'rect',
        id: 'playhead',
        visible: 'strains.position != null',
        x: `${side} + ${position} * (${width}) - ${playhead.width / 2}`,
        y: `var(--top) + ${playhead.inset} + ${room}`,
        width: playhead.width,
        height: `${HEIGHT} - var(--top) - ${2 * playhead.inset} - 2 * ${room}`,
        fill: bars.playheadFill,
      },
    ],
  };
}

/**
 * The aim, speed and reading strain of the beatmap as three filled areas with the aim's outline,
 * the part not played yet dimmed, a line where the play is and a legend under it.
 */
export function strainGraphSet(tokens: SetTokens, variant?: SetVariant): StylePackManifest {
  const { shape } = tokens.strainGraph;
  if (shape.kind === 'paper') {
    const { params, vars, root } = paperStrain(tokens, shape);
    return setManifest(
      tokens,
      'strainGraph',
      {
        description:
          'Aim and speed strain as overprinted areas and reading as a line on paper, the unplayed part covered with paper.',
        ...sharedPlace('strainGraph', variant),
        params,
        vars,
        root,
      },
      variant,
    );
  }
  // In a vertical video a phone writes over the bottom of the picture, where the words would be.
  const titled = variant?.id !== 'vertical';
  if (shape.kind === 'lines') {
    const { params, vars, children } = linesGraph(tokens, shape, titled);
    return setManifest(
      tokens,
      'strainGraph',
      {
        description:
          'The strain of the beatmap as three lines on a scale, the part not played dimmed.',
        ...sharedPlace('strainGraph', variant),
        params,
        vars,
        root: [
          {
            type: 'group',
            id: 'known',
            visible: HAS_SECTIONS,
            width: FIT_WIDTH,
            height: HEIGHT,
            children,
          },
        ],
      },
      variant,
    );
  }
  if (shape.kind === 'bars' || shape.kind === 'shard') {
    const { params, vars, children } =
      shape.kind === 'bars'
        ? barsGraph(tokens, shape, edgeRoom(variant?.edge), titled)
        : shardGraph(tokens, shape);
    return setManifest(
      tokens,
      'strainGraph',
      {
        description:
          shape.kind === 'bars'
            ? 'The strain of the beatmap as bars, the part not played dimmed.'
            : 'The strain of the beatmap as shards on a plate with cut corners, the part not played dimmed.',
        ...sharedPlace('strainGraph', variant),
        params,
        vars,
        root: [
          {
            type: 'group',
            id: 'known',
            visible: HAS_SECTIONS,
            width: FIT_WIDTH,
            height: HEIGHT,
            children,
          },
        ],
      },
      variant,
    );
  }
  // A strain of 1 is a pixel below the graph's top, so that the aim's outline stays in the box.
  const heightOf = (skill: 'aim' | 'speed' | 'reading'): string =>
    `1 + (1 - item.${skill}) * (var(--graphHeight) - 2)`;
  const area = (skill: 'aim' | 'speed' | 'reading'): StyleNode =>
    curveNode({
      id: `${skill}-area`,
      width: 'var(--graphWidth)',
      y: heightOf(skill),
      bottom: 'var(--graphHeight)',
      paint: { fill: `alpha(mix(var(--${skill}), #000000, 0.45), 0.85)` },
    });
  return setManifest(
    tokens,
    'strainGraph',
    {
      description: 'Aim, speed and reading strain as filled areas, the unplayed part dimmed.',
      ...sharedPlace('strainGraph', variant),
      params: [
        { key: 'aim', kind: 'colour', label: 'Aim colour', default: shape.aim },
        { key: 'speed', kind: 'colour', label: 'Speed colour', default: shape.speed },
        { key: 'reading', kind: 'colour', label: 'Reading colour', default: shape.reading },
        { key: 'legend', kind: 'boolean', label: 'Legend', default: true },
        { key: 'dim', kind: 'boolean', label: 'Dim the part not played', default: true },
        DIM_PLAYED,
        { key: 'showReading', kind: 'boolean', label: 'Show reading', default: true },
      ],
      vars: {
        graphWidth: FIT_WIDTH,
        graphHeight: `${HEIGHT} - ${shape.legendHeight}`,
        // The played part and the line move by the half pixel.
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
            area('aim'),
            curveNode({
              id: 'aim-line',
              width: 'var(--graphWidth)',
              y: heightOf('aim'),
              paint: { stroke: { width: 1.5, colour: 'var(--aim)' } },
            }),
            area('speed'),
            {
              type: 'group',
              id: 'reading',
              visible: 'var(--showReading)',
              // Filled like the other skills and outlined in the colour of its legend swatch, so that
              // it stands out from the speed area it lies over. A beatmap whose reading is
              // negligible (a Flashlight play, say) has no outline at all: its area is only a sliver
              // along the baseline, and the outline would show as a thin line of the reading colour
              // there. The outline goes when the highest reading of the whole graph is below
              // READING_OUTLINE_MIN of its height; the area is always drawn.
              children: [
                area('reading'),
                curveNode({
                  id: 'reading-line',
                  visible: `(strains.readingPeak ?? 0) >= ${READING_OUTLINE_MIN}`,
                  width: 'var(--graphWidth)',
                  y: heightOf('reading'),
                  paint: { stroke: { width: 1.5, colour: 'var(--reading)' } },
                }),
              ],
            },
            {
              type: 'rect',
              id: 'dim',
              visible: 'var(--dim)',
              x: 'var(--right)',
              width: 'max(0, var(--graphWidth) - var(--right))',
              height: 'var(--graphHeight)',
              fill: shape.dim,
            },
            {
              type: 'rect',
              id: 'dim-played',
              visible: 'var(--dimPlayed)',
              width: 'min(var(--right), var(--graphWidth))',
              height: 'var(--graphHeight)',
              fill: 'alpha(#000000, 0.35)',
            },
            {
              type: 'rect',
              id: 'marker',
              visible: 'var(--right) > 0 and var(--right) < var(--graphWidth)',
              x: 'var(--right) - 1',
              width: 2,
              height: 'var(--graphHeight)',
              fill: shape.playhead,
            },
            {
              type: 'group',
              id: 'legend',
              visible: 'var(--legend)',
              children: [
                ...legendEntry(tokens, 'aim', 'aim', 12),
                ...legendEntry(tokens, 'speed', 'speed', 96),
                {
                  type: 'group',
                  id: 'reading-legend',
                  visible: 'var(--showReading)',
                  children: legendEntry(tokens, 'reading', 'reading', 184),
                },
              ],
            },
          ],
        },
      ],
    },
    variant,
  );
}
