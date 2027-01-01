/**
 * The panel under a banner: a solid surface that unfolds downward and holds rows one under the
 * other. A row that is not shown (a switch is off, its data is missing) leaves no gap and the
 * panel gets shorter; the card is centred on what is left. The panel hugs its rows, and the
 * clipped group around it unfolds to the height the shown rows add up to.
 */

import type { StyleNode } from '../../../types.ts';
import { cornerBrackets } from '../../bracket-draw.ts';
import { cutEdge, cutPlate } from '../../cut-draw.ts';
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
  /**
   * A plate of paper with the second ink along its right edge and under it, `off` px thick, in
   * `ink`: the plate is that much narrower and the panel that much higher.
   */
  readonly edge?: { readonly off: number; readonly ink: string };
  /** The colour of the line at the foot, in a look whose panels are a line. */
  readonly line?: string;
}

/** The height of the panel: the padding, the rows that are shown and the gaps between them. */
function heightOf(context: PartContext, spec: PanelSpec): string {
  const { top } = spec.padding;
  const bottom = spec.padding.bottom + (spec.edge?.off ?? 0);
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
function slantedPlate(context: PartContext, spec: PanelSpec, height: string): StyleNode[] {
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

/**
 * The plate of a panel with its upper left and lower right corners cut and a thin outline, and
 * the accent in the upper left cut: a polygon cannot take the height of the group the rows are
 * in, so it stands in the clipped group at the height the unfold works out.
 */
function outlinedPlate(context: PartContext, spec: PanelSpec, height: string): StyleNode[] {
  const cut = context.tokens.panel.cut;
  return [
    cutPlate(`${spec.id}-plate`, {
      width: spec.width,
      height: context.tests.use(height),
      cut,
      fill: 'theme.surfaceSolid',
    }),
    cutEdge(`${spec.id}-edge`, { cut }),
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
  const corners = style.kind === 'corners' ? style.corners : undefined;
  const backdrop: StyleNode[] =
    corners !== undefined
      ? // No plate: brackets at the two lower corners of the rows.
        cornerBrackets(`${spec.id}-frame`, { ...corners, bottomOnly: true })
      : style.kind === 'lines'
        ? [
            // No plate: a line at the foot of the rows.
            {
              type: 'rect',
              id: `${spec.id}-line`,
              x: 0,
              y: '100%',
              width: '100%',
              height: 1,
              fill: spec.line ?? RULE_COLOUR,
            },
          ]
        : style.kind === 'cut' || style.kind === 'outlined'
          ? []
          : [
              {
                type: 'rect',
                id: `${spec.id}-plate`,
                width: spec.edge === undefined ? '100%' : spec.width - spec.edge.off,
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
    ...motions.unfold(
      style.kind === 'lines' || style.kind === 'corners' ? `${height} + 2` : height,
      spec.unfold,
    ),
    children: [
      // The cut plate is drawn at the panel's own size, under the group that holds the rows.
      ...(style.kind === 'cut' ? slantedPlate(context, spec, height) : []),
      ...(style.kind === 'outlined' ? outlinedPlate(context, spec, height) : []),
      {
        type: 'group',
        id: spec.id,
        // The group's box starts at its padding's edge, above where the rows are.
        y: spec.padding.top,
        hug: true,
        padding: [spec.padding.top, 0, spec.edge === undefined ? spec.padding.bottom : 0, 0],
        minWidth: spec.width,
        layout: { direction: 'column', gap: spec.gap },
        children: [
          ...(spec.edge === undefined ? [] : [edgeInk(spec, spec.edge)]),
          ...backdrop,
          ...spec.rows.map((row) => shownRow(context, spec, row)),
          ...(spec.edge === undefined ? [] : [edgeInkBelow(spec, spec.edge)]),
        ],
      },
    ],
  };
}

/** The second ink along the right edge of a plate of paper. */
function edgeInk(spec: PanelSpec, edge: { readonly off: number; readonly ink: string }): StyleNode {
  return {
    type: 'rect',
    id: `${spec.id}-ink`,
    x: spec.width - edge.off,
    y: edge.off,
    width: edge.off,
    height: '100%',
    fill: edge.ink,
  };
}

/** The second ink under the rows of a plate of paper, in a box that takes the room the padding leaves. */
function edgeInkBelow(
  spec: PanelSpec,
  edge: { readonly off: number; readonly ink: string },
): StyleNode {
  const { bottom } = spec.padding;
  return {
    type: 'group',
    id: `${spec.id}-ink-bottom`,
    width: spec.width,
    height: bottom + edge.off,
    children: [
      {
        type: 'rect',
        id: `${spec.id}-ink-bottom-line`,
        x: 0,
        y: bottom,
        width: spec.width,
        height: edge.off,
        fill: edge.ink,
      },
    ],
  };
}

/**
 * The second ink's copy of a panel of the plate kind, `off` px right and down of it: a group as
 * high as the panel's clip (it unfolds with it) and as wide as the panel, drawn before it.
 */
export function panelShadow(
  context: PartContext,
  spec: PanelSpec,
  shadow: { readonly off: number; readonly ink: string },
): StyleNode {
  const { motions } = context;
  const shown = spec.rows.some((row) => row.visible === null)
    ? {}
    : { visible: context.tests.use(anyOf(spec.rows.map((row) => row.visible!))) };
  return {
    type: 'group',
    id: `${spec.id}-shadow`,
    x: spec.x + shadow.off,
    y: spec.y + shadow.off,
    width: spec.width,
    ...motions.unfold(heightOf(context, spec), spec.unfold),
    ...shown,
    children: [
      {
        type: 'rect',
        id: `${spec.id}-shadow-ink`,
        x: 0,
        y: 0,
        width: spec.width,
        height: '100%',
        fill: shadow.ink,
      },
    ],
  };
}
