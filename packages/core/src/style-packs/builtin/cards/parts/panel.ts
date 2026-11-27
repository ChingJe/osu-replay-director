/**
 * The panel under a banner: a solid surface that unfolds downward and holds rows one under the
 * other. A row that is not shown (a switch is off, its data is missing) leaves no gap and the
 * panel gets shorter; the card is centred on what is left. The panel hugs its rows, and the
 * clipped group around it unfolds to the height the shown rows add up to.
 */

import type { StyleNode } from '../../../types.ts';
import { RULE_COLOUR, anyOf, cornerRadius, num } from '../expr.ts';
import type { Timing } from '../motion.ts';
import { strut } from './common.ts';
import type { PartContext } from './common.ts';

/** One row of a panel: its group (as wide as the panel), its height and when it is shown. */
export interface PanelRow {
  readonly node: StyleNode;
  readonly height: number;
  /** An expression that is true while the row is shown; null: always. */
  readonly visible: string | null;
}

export interface PanelSpec {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  /** Space above the first row and below the last. */
  readonly padding: { readonly top: number; readonly bottom: number };
  readonly gap: number;
  readonly rows: readonly PanelRow[];
  readonly unfold: Timing;
}

/** The height of the panel: the padding, the rows that are shown and the gaps between them. */
function heightOf(context: PartContext, spec: PanelSpec): string {
  const { top, bottom } = spec.padding;
  const shown = spec.rows.map((row) => {
    const rowTest = row.visible === null ? null : context.tests.use(row.visible);
    const size = num(row.height + spec.gap);
    return rowTest === null ? size : `(${rowTest} ? ${size} : 0)`;
  });
  return `max(0, ${num(top + bottom - spec.gap)} + ${shown.join(' + ')})`;
}

/**
 * The row as the panel holds it: shown by its test, and as wide and high as it says. The row is
 * a group, which takes up what its children cover; a strut gives it the box it was made for, so
 * that the panel is as high as the rows add up to whatever they draw.
 */
function shownRow(context: PartContext, spec: PanelSpec, row: PanelRow): StyleNode {
  const children = (row.node.children ?? []) as StyleNode[];
  return {
    ...row.node,
    ...(row.visible === null ? {} : { visible: context.tests.use(row.visible) }),
    children: [strut(`${String(row.node.id)}-strut`, spec.width, row.height), ...children],
  };
}

/**
 * The plate of a panel with its lower right corner cut, drawn exactly: the plate is a rectangle
 * that stops short of the corner, a strip under it up to the corner and a triangle for the
 * corner's slant. The panel's height is the one the unfold works out from its rows.
 */
function cutPlate(context: PartContext, spec: PanelSpec, height: string): StyleNode[] {
  const cut = context.tokens.panel.cut;
  const fill = 'theme.surfaceSolid';
  const high = context.tests.use(height);
  return [
    { type: 'rect', id: `${spec.id}-plate`, width: spec.width, height: `${high} - ${cut}`, fill },
    {
      type: 'rect',
      id: `${spec.id}-strip`,
      y: `${high} - ${cut}`,
      width: spec.width - cut,
      height: cut,
      fill,
    },
    {
      type: 'polygon',
      id: `${spec.id}-corner`,
      x: spec.width - cut,
      y: `${high} - ${cut}`,
      points: [
        [0, 0],
        [cut, 0],
        [0, cut],
      ],
      fill,
    },
  ];
}

/** The panel of `spec`. */
export function panel(context: PartContext, spec: PanelSpec): StyleNode {
  const { tokens, motions } = context;
  const style = tokens.panel;
  const radius = cornerRadius(tokens);
  // A panel with no row to show is not drawn at all.
  const shown = spec.rows.some((row) => row.visible === null)
    ? {}
    : { visible: context.tests.use(anyOf(spec.rows.map((row) => row.visible!))) };
  const height = heightOf(context, spec);
  const backdrop: StyleNode[] =
    style.kind === 'lines'
      ? [
          // No plate: a line at the foot of the rows.
          {
            type: 'rect',
            id: `${spec.id}-line`,
            x: 0,
            y: '100%',
            width: '100%',
            height: 1,
            fill: RULE_COLOUR,
          },
        ]
      : style.kind === 'cut'
        ? []
        : [
            {
              type: 'rect',
              id: `${spec.id}-plate`,
              width: '100%',
              height: '100%',
              radius: [0, 0, radius, radius],
              fill: 'theme.surfaceSolid',
            },
          ];
  return {
    type: 'group',
    id: `${spec.id}-clip`,
    ...shown,
    x: spec.x,
    y: spec.y,
    width: spec.width,
    clip: true,
    ...motions.unfold(style.kind === 'lines' ? `${height} + 2` : height, spec.unfold),
    children: [
      // The cut plate is drawn at the panel's own size, under the group that holds the rows.
      ...(style.kind === 'cut' ? cutPlate(context, spec, height) : []),
      {
        type: 'group',
        id: spec.id,
        // The group's box starts at its padding's edge, above where the rows are.
        y: spec.padding.top,
        hug: true,
        padding: [spec.padding.top, 0, spec.padding.bottom, 0],
        minWidth: spec.width,
        layout: { direction: 'column', gap: spec.gap },
        children: [...backdrop, ...spec.rows.map((row) => shownRow(context, spec, row))],
      },
    ],
  };
}
