/**
 * The edges a set puts under the thin lines of its styles, which the theme's Text outline governs
 * (`outlineEdge`). A style made for vertical videos draws them itself, round its letters too.
 */

import type { StyleNode } from '../types.ts';
import { edgeUnder, textEdge } from './edge-draw.ts';
import { less } from './shared.ts';

export interface LineEdge {
  readonly colour: string;
  /** How many px of the frame one of the style's own is where a vertical layout preset puts it. */
  readonly scale: number;
  /** How wide it is round a shape, px of the frame. */
  readonly shape: number;
  /** The same round a text; as the size of the text asks for when left out. */
  readonly text?: number;
  /** Its rects are plates and pictures, which need no edge. */
  readonly platedRects?: true;
  /** Its texts on a chip need no edge of the style's own. */
  readonly bareChips?: true;
  /** Its texts all stand on plates, and need no edge of the style's own. */
  readonly bareTexts?: true;
}

/** What a drawing of lines too fine for an edge of their own has behind it instead. */
export interface LinePlate {
  readonly plate: string;
}

export interface EdgeUse {
  /** The colour of the lines and letters the edges are under. */
  readonly ink: string;
  /** The style draws them itself, whether or not the user sets a width. */
  readonly own: boolean;
}

/** The ids of the shapes that are pictures and plates, not lines. */
const PLATES = /^(?:stand-in|cell|press)(?:-\d+)?$|badge-plate/;

const ownPx = (edge: LineEdge, px: number): number => Number((px / edge.scale).toFixed(3));

/** The paints that show the line `node` draws. */
function paintsOf(node: StyleNode): string[] {
  const stroke = (node.stroke as { colour: string } | undefined)?.colour;
  return [node.fill as string | undefined, stroke].filter((paint) => paint !== undefined);
}

/** The colour of the edge under `node`, as faint as the most solid paint of the line. */
function faintAs(node: StyleNode, colour: string): string {
  const shares = paintsOf(node).map((paint) => `opacity(${paint})`);
  if (shares.length === 0) return colour;
  return `alpha(${colour}, ${shares.reduce((most, share) => `max(${most}, ${share})`)})`;
}

/** The room a style that draws `edge` itself keeps for it round its shapes, px of its own. */
export function edgeRoom(edge: LineEdge | LinePlate | undefined): number {
  return edge === undefined || 'plate' in edge ? 0 : ownPx(edge, edge.shape);
}

const outlineEdge = ({ ink, own }: EdgeUse) => ({ ink, ...(own ? { auto: true } : {}) });

/** When the edge of `node` is drawn, besides what the theme says; undefined for always. */
function shownWith(node: StyleNode): string | undefined {
  const tests = [
    node.visible as string | undefined,
    typeof node.width === 'string' ? `(${node.width}) > 0` : undefined,
  ].filter((test) => test !== undefined);
  return tests.length < 2 ? tests[0] : tests.map((test) => `(${test})`).join(' and ');
}

function marked(node: StyleNode, from: StyleNode, use: EdgeUse): StyleNode {
  const visible = shownWith(from);
  return { ...node, ...(visible === undefined ? {} : { visible }), outlineEdge: outlineEdge(use) };
}

/** Whether `node` needs an edge: it is no plate, no edge and has no dark edge beside it. */
function isLine(node: StyleNode, siblings: readonly StyleNode[]): boolean {
  const id = String(node.id);
  if (node.outlineEdge !== undefined || PLATES.test(id) || id.endsWith('-edge')) return false;
  return !siblings.some((other) => other.id === `${id}-edge` && other.outlineEdge !== undefined);
}

/** The id of the edge of `node`; a rim the drawing has of its own may hold the usual one. */
function edgeId(node: StyleNode, siblings: readonly StyleNode[]): string {
  const id = `${String(node.id)}-edge`;
  return siblings.some((other) => other.id === id) ? `${String(node.id)}-rim` : id;
}

/** What goes under the shape `node`, or under the shapes it repeats; null for any other node. */
function under(
  node: StyleNode,
  siblings: readonly StyleNode[],
  edge: LineEdge,
  use: EdgeUse,
): StyleNode | null {
  const by = ownPx(edge, edge.shape);
  // A style for vertical videos keeps its edges solid: they are all that parts it from the picture.
  const colour = use.own ? edge.colour : faintAs(node, edge.colour);
  const named = node.id === undefined ? {} : { id: edgeId(node, siblings) };
  switch (node.type) {
    case 'rect': {
      if (edge.platedRects === true || node.fill === undefined || !isLine(node, siblings))
        return null;
      const larger = {
        ...node,
        ...named,
        x: less((node.x as number | string | undefined) ?? 0, by),
        y: less((node.y as number | string | undefined) ?? 0, by),
        width: less(node.width as number | string, -2 * by),
        height: less(node.height as number | string, -2 * by),
        fill: colour,
      };
      return marked(larger, node, use);
    }
    case 'ellipse':
    case 'polygon':
      return isLine(node, siblings)
        ? marked({ ...edgeUnder(node, colour, by), ...named }, node, use)
        : null;
    case 'repeat': {
      const inner = node.item as StyleNode;
      const item = node.layout === undefined ? under(inner, [], edge, use) : null;
      return item === null ? null : { ...node, ...named, item };
    }
    default:
      return null;
  }
}

/** `root`, a group, with the plate behind what is in it. */
function onPlate([root, ...rest]: readonly StyleNode[], fill: string, use: EdgeUse): StyleNode[] {
  const { width, height, children } = root!;
  const plate = {
    type: 'rect',
    id: 'edge-plate',
    width,
    height,
    fill,
    outlineEdge: outlineEdge(use),
  } as const;
  return [{ ...root!, children: [plate, ...(children as StyleNode[])] }, ...rest];
}

/**
 * `nodes` with the edge under all of their shapes, so that it does not cut one that crosses
 * another, and, in a style that draws it itself, round their texts. In a row, which the edge of a
 * shape would take a place in, only the texts have it.
 */
function edgedNodes(
  nodes: readonly StyleNode[],
  edge: LineEdge,
  use: EdgeUse,
  inRow = false,
): StyleNode[] {
  const edges = inRow ? [] : nodes.flatMap((node) => under(node, nodes, edge, use) ?? []);
  return [
    ...edges,
    ...nodes.map((node): StyleNode => {
      if (node.type === 'text') {
        const bare = edge.bareTexts === true || (edge.bareChips === true && node.onChip === true);
        if (!use.own || bare) return node;
        const px = edge.text ?? textEdge((node.size as number) * edge.scale);
        return { ...node, outline: { width: ownPx(edge, px), colour: edge.colour } };
      }
      const row = node.layout !== undefined;
      const item = node.item as StyleNode | undefined;
      if (item?.children !== undefined) {
        return { ...node, item: edgedNodes([item], edge, use, row).at(-1)! };
      }
      if (node.children === undefined) return node;
      return { ...node, children: edgedNodes(node.children as StyleNode[], edge, use, row) };
    }),
  ];
}

export function withEdges(
  root: readonly StyleNode[],
  edge: LineEdge | LinePlate,
  use: EdgeUse,
): StyleNode[] {
  return 'plate' in edge ? onPlate(root, edge.plate, use) : edgedNodes(root, edge, use);
}
