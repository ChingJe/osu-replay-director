import type { StyleNode, StyleParam } from '../types.ts';
import { edgeUnder, textEdge } from './edge-draw.ts';
import { less } from './shared.ts';

/** The edge a style draws round its texts and shapes while its `edge` option is on. */
export interface SwitchedEdge {
  readonly colour: string;
  /** How many px of the frame one of the style's own is where a vertical layout preset puts it. */
  readonly scale: number;
  /** How wide it is round a shape, px of the frame. */
  readonly shape: number;
  /** The same round a text; as the size of the text asks for when left out. */
  readonly text?: number;
  /** Its rects are plates and pictures, which need no edge. */
  readonly platedRects?: true;
}

/** What a drawing of lines too fine for an edge of their own has behind it instead. */
export interface SwitchedPlate {
  readonly plate: string;
}

export const EDGE_PARAM = {
  key: 'edge',
  kind: 'boolean',
  label: 'Dark edge',
  default: false,
  help: 'Keeps the letters and lines readable on a bright background.',
} satisfies StyleParam;

const own = (edge: SwitchedEdge, px: number): number => Number((px / edge.scale).toFixed(3));

/** The room the edge of a shape takes: an expression, 0 while the edge is off. */
export function edgeRoom(edge: SwitchedEdge | SwitchedPlate | undefined): string | 0 {
  return edge === undefined || 'plate' in edge ? 0 : `(var(--edge) ? ${own(edge, edge.shape)} : 0)`;
}

function visible(node: StyleNode): string {
  const also = [node.visible, typeof node.width === 'string' ? `(${node.width}) > 0` : undefined];
  return [
    'var(--edge)',
    ...also.filter((test) => test !== undefined).map((test) => `(${test})`),
  ].join(' and ');
}

/** What goes under the shape `node`, or under the shapes it repeats; null for any other node. */
function under(node: StyleNode, edge: SwitchedEdge): StyleNode | null {
  const by = own(edge, edge.shape);
  switch (node.type) {
    case 'rect':
      if (edge.platedRects === true || node.fill === edge.colour) return null;
      return {
        ...node,
        ...(node.id === undefined ? {} : { id: `${String(node.id)}-edge` }),
        visible: visible(node),
        x: less((node.x as number | string | undefined) ?? 0, by),
        y: less((node.y as number | string | undefined) ?? 0, by),
        width: less(node.width as number | string, -2 * by),
        height: less(node.height as number | string, -2 * by),
        fill: edge.colour,
      };
    case 'ellipse':
    case 'polygon':
      return { ...edgeUnder(node, edge.colour, by), visible: visible(node) };
    case 'repeat': {
      const item = under(node.item as StyleNode, edge);
      if (item === null) return null;
      return { ...node, id: `${String(node.id)}-edge`, visible: visible(node), item };
    }
    default:
      return null;
  }
}

/** `root`, a group, with the plate behind what is in it. */
function onSwitchedPlate([root, ...rest]: readonly StyleNode[], fill: string): StyleNode[] {
  const { width, height, children } = root!;
  const plate = { type: 'rect', id: 'edge-plate', visible: 'var(--edge)', width, height, fill };
  return [{ ...root!, children: [plate, ...(children as StyleNode[])] }, ...rest];
}

export function withEdgeOption(
  root: readonly StyleNode[],
  edge: SwitchedEdge | SwitchedPlate,
): StyleNode[] {
  return 'plate' in edge ? onSwitchedPlate(root, edge.plate) : withSwitchedEdge(root, edge);
}

/**
 * `nodes` with the edge under all of their shapes, so that it does not cut one that crosses
 * another, and round their texts. In a row, which the edge of a shape would take a place in, only
 * the texts have it.
 */
function withSwitchedEdge(
  nodes: readonly StyleNode[],
  edge: SwitchedEdge,
  inRow = false,
): StyleNode[] {
  const edges = inRow ? [] : nodes.flatMap((node) => under(node, edge) ?? []);
  return [
    ...edges,
    ...nodes.map((node): StyleNode => {
      if (node.type === 'text') {
        const { width = 0 } = (node.outline ?? {}) as { width?: number };
        const px = edge.text ?? textEdge((node.size as number) * edge.scale);
        return {
          ...node,
          outline: { width: `var(--edge) ? ${own(edge, px)} : ${width}`, colour: edge.colour },
        };
      }
      const item = node.item as StyleNode | undefined;
      if (item?.children !== undefined)
        return { ...node, item: withSwitchedEdge([item], edge, node.layout !== undefined).at(-1)! };
      if (node.children === undefined) return node;
      const children = node.children as StyleNode[];
      return { ...node, children: withSwitchedEdge(children, edge, node.layout !== undefined) };
    }),
  ];
}
