import { builtinManifest } from './shared.ts';
import { HAS_SECTIONS, curveNode, leadNode } from './strain-shared.ts';

/** Room left above the highest peak and below the curve's baseline, in pixels. */
const MARGIN = { top: 6, bottom: 2 } as const;

/**
 * The beatmap's strain peaks as one filled curve (the skills added up, smoothed), the part
 * already played filled again in the theme's accent with a line where the play is.
 */
export const STRAIN_GRAPH_CLASSIC = builtinManifest({
  styleId: 'strainGraph.classic',
  type: 'strainGraph',
  name: 'Classic',
  description: 'The strain of the beatmap as a curve, the played part in the accent colour.',
  box: { width: 800, height: 60 },
  place: { x: 560, y: 1000 },
  vars: {
    baseline: `box.height - ${MARGIN.bottom}`,
    range: `var(--baseline) - ${MARGIN.top}`,
    // The played part and the line move by the half pixel.
    right: 'round(strains.position * box.width * 2) / 2',
  },
  root: [
    {
      type: 'group',
      id: 'known',
      visible: `strains.position != null and ${HAS_SECTIONS}`,
      width: 'box.width',
      height: 'box.height',
      children: [
        curveNode({
          id: 'all',
          width: 'box.width',
          y: 'var(--baseline) - item.total * var(--range)',
          bottom: 'box.height',
          paint: {
            fill: 'alpha(#ffffff, 0.22)',
            stroke: { width: 1.5, colour: 'alpha(#ffffff, 0.55)' },
          },
        }),
        curveNode({
          id: 'played',
          width: 'box.width',
          y: 'var(--baseline) - item.total * var(--range)',
          until: 'var(--right)',
          bottom: 'box.height',
          paint: { fill: 'alpha(theme.accent, 0.45)' },
        }),
        leadNode({
          id: 'played-lead',
          width: 'box.width',
          y: 'var(--baseline) - item.total * var(--range)',
          until: 'var(--right)',
          bottom: 'box.height',
          fill: 'alpha(theme.accent, 0.45)',
        }),
        {
          type: 'rect',
          id: 'marker',
          visible: 'var(--right) > 0 and var(--right) < box.width',
          x: 'var(--right) - 1',
          width: 2,
          height: 'box.height',
          fill: 'theme.accent',
        },
      ],
    },
  ],
});
