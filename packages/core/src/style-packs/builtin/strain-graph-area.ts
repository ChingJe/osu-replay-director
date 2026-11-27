import { builtinManifest, plateNodes, themeLabel } from './shared.ts';
import { HAS_SECTIONS, curveNode, leadNode } from './strain-shared.ts';
import type { StyleNode } from '../types.ts';

/** The layout in pixels: the margins, the graph's top below the legend, the bottom margin. */
const GRAPH = { margin: 12, top: 32, bottom: 14 } as const;

/** The aim area and both lines, up to `until` (the whole graph when left out). */
function curves(spec: {
  readonly id: string;
  readonly until?: string;
  readonly areaAlpha: string;
  readonly lineWidth: number;
}): StyleNode[] {
  const common = {
    width: 'var(--graphWidth)',
    ...(spec.until === undefined ? {} : { until: spec.until }),
  };
  const line = (skill: 'aim' | 'speed') =>
    curveNode({
      ...common,
      id: `${spec.id}-${skill}`,
      y: `var(--graphHeight) - item.${skill} * var(--graphHeight)`,
      paint: { stroke: { width: spec.lineWidth, colour: `var(--${skill})` } },
    });
  return [
    curveNode({
      ...common,
      id: `${spec.id}-area`,
      y: 'var(--graphHeight) - item.aim * var(--graphHeight)',
      bottom: 'var(--graphHeight)',
      paint: { fill: `alpha(var(--aim), ${spec.areaAlpha})` },
    }),
    ...(spec.until === undefined
      ? []
      : [
          leadNode({
            id: `${spec.id}-lead`,
            width: 'var(--graphWidth)',
            y: 'var(--graphHeight) - item.aim * var(--graphHeight)',
            until: spec.until,
            bottom: 'var(--graphHeight)',
            fill: `alpha(var(--aim), ${spec.areaAlpha})`,
          }),
        ]),
    line('aim'),
    line('speed'),
  ];
}

/**
 * The aim and speed strain of the beatmap as two lines over a filled aim area, on the theme's
 * plate with a small legend. With the option `progress` the part not played yet is dimmed and a
 * line marks where the play is.
 */
export const STRAIN_GRAPH_AREA = builtinManifest({
  styleId: 'strainGraph.area',
  type: 'strainGraph',
  name: 'Area',
  description: 'Aim and speed strain as two lines over a filled area, with a legend.',
  box: { width: 320, height: 200 },
  place: { x: 14, y: 180 },
  params: [
    { key: 'aim', kind: 'colour', label: 'Aim colour', default: 'accent' },
    { key: 'speed', kind: 'colour', label: 'Speed colour', default: 'muted' },
    { key: 'progress', kind: 'boolean', label: 'Played portion', default: true },
  ],
  vars: {
    graphWidth: `box.width - 2 * ${GRAPH.margin}`,
    graphHeight: `box.height - ${GRAPH.top} - ${GRAPH.bottom}`,
    // The played part and the line move by the half pixel.
    right: 'round((strains.position ?? 0) * var(--graphWidth) * 2) / 2',
  },
  root: [
    {
      type: 'group',
      id: 'known',
      visible: HAS_SECTIONS,
      width: 'box.width',
      height: 'box.height',
      children: [
        ...plateNodes(),
        { ...themeLabel({ id: 'title', text: 'Strain', y: 16, size: 11 }), x: GRAPH.margin },
        {
          type: 'rect',
          id: 'aim-key',
          x: 'box.width - 120',
          y: 15,
          width: 12,
          height: 3,
          fill: 'var(--aim)',
        },
        { ...themeLabel({ id: 'aim-label', text: 'Aim', y: 16, size: 11 }), x: 'box.width - 104' },
        {
          type: 'rect',
          id: 'speed-key',
          x: 'box.width - 64',
          y: 15,
          width: 12,
          height: 3,
          fill: 'var(--speed)',
        },
        { ...themeLabel({ id: 'speed-label', text: 'Spd', y: 16, size: 11 }), x: 'box.width - 48' },
        {
          type: 'group',
          id: 'graph',
          x: GRAPH.margin,
          y: GRAPH.top,
          width: 'var(--graphWidth)',
          height: 'var(--graphHeight)',
          children: [
            {
              type: 'group',
              id: 'ahead',
              opacity: 'var(--progress) ? 0.35 : 1',
              children: curves({
                id: 'ahead',
                areaAlpha: 'var(--progress) ? 0.18 : 0.28',
                lineWidth: 1.5,
              }),
            },
            {
              type: 'group',
              id: 'played',
              visible: 'var(--progress)',
              children: curves({
                id: 'played',
                until: 'var(--right)',
                areaAlpha: '0.28',
                lineWidth: 2,
              }),
            },
            {
              type: 'rect',
              id: 'baseline',
              y: 'var(--graphHeight)',
              width: 'var(--graphWidth)',
              height: 1,
              fill: 'theme.border',
            },
            {
              type: 'rect',
              id: 'marker',
              visible: 'var(--progress) and var(--right) > 0 and var(--right) < var(--graphWidth)',
              x: 'var(--right) - 1',
              y: -4,
              width: 2,
              height: 'var(--graphHeight) + 8',
              fill: '#ffffff',
            },
          ],
        },
      ],
    },
  ],
});
