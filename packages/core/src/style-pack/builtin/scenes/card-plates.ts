/**
 * The plates and tiles of the cards: the card's own plate in the theme's look (filled with an
 * edge, only the edge, or nothing), the tiles inside it that hold a statistic or a chart, and the
 * pill of a country code.
 */

import type { StyleNode } from '../../types.ts';

/** How strongly a tile inside a card stands out from it. */
export const TILE_FILL = 'alpha(#ffffff, 0.05)';

/**
 * The plate behind a card's contents (a node the size of its group): the theme's surface with an
 * edge drawn inside it, the edge alone, or none. `extra` (the entrance) is on both nodes.
 * The corner radius is the theme's; a card's plates are never so low that a larger radius would
 * be held to a quarter of their height.
 */
export function cardPlate(id: string, extra: Readonly<Record<string, unknown>>): StyleNode[] {
  const common = {
    type: 'rect' as const,
    width: '100%',
    height: '100%',
    radius: 'theme.card.radius',
    ...extra,
  };
  const edge = { width: 1.5, colour: 'theme.border', align: 'inward' };
  return [
    {
      ...common,
      id: `${id}-fill`,
      visible: "theme.card.plate == 'solid'",
      fill: 'theme.surface',
      stroke: edge,
    },
    { ...common, id: `${id}-edge`, visible: "theme.card.plate == 'outline'", stroke: edge },
  ];
}

/** A tile of a statistic or a chart: a faint plate, its corners no rounder than the theme's cards'. */
export function tileNode(
  id: string,
  box: { x: number | string; y: number | string; width: number | string; height: number | string },
  radius: number,
): StyleNode {
  return {
    type: 'rect',
    id,
    ...box,
    radius: `min(${radius}, theme.card.radius)`,
    fill: TILE_FILL,
  };
}

/** The pill that holds a country code: `height` high, one and a half times as wide. */
export function pillNodes(
  key: string,
  height: number,
  x: number,
  code: string,
  size: number,
  weight: number,
): StyleNode[] {
  const width = height * 1.5;
  return [
    {
      type: 'rect',
      id: `${key}pill`,
      x,
      width,
      height,
      radius: height * 0.16,
      fill: '#2f5fa8',
      stroke: { width: 1.5, colour: 'alpha(#ffffff, 0.25)', align: 'inward' },
    },
    {
      type: 'text',
      id: `${key}code`,
      text: code,
      x: x + width / 2,
      y: height / 2,
      align: 'center',
      valign: 'middle',
      font: 'theme.body',
      size,
      weight,
      colour: 'theme.text',
    },
  ];
}
