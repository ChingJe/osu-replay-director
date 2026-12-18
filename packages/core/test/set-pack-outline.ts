/**
 * A frame as text, one line for each node, for the snapshot files of the sets of styles: where
 * each node is, how large, and what it is drawn with, in numbers rounded to a hundredth. The
 * frame does not depend on the platform or on the graphics card, so the text is the same on
 * every computer; a picture of it would not be.
 */
import { createHash } from 'node:crypto';
import type {
  FrameNode,
  FrameShadow,
  FrameStroke,
  Paint,
  TextFrame,
} from '../src/style-packs/run/frame-types.ts';
import type { Colour } from '../src/style-packs/run/values.ts';

function num(value: number): string {
  return String(Math.round(value * 100) / 100);
}

function hex(colour: Colour): string {
  const part = (channel: number): string => Math.round(channel).toString(16).padStart(2, '0');
  const base = `#${part(colour.r)}${part(colour.g)}${part(colour.b)}`;
  return colour.a >= 1 ? base : `${base}@${num(colour.a)}`;
}

function paint(value: Paint | null): string {
  if (value === null) return 'none';
  return value.kind === 'colour' ? hex(value) : `gradient(${value.stops.length})`;
}

function stroke(value: FrameStroke | null): string {
  if (value === null) return '';
  const line = value as FrameStroke & { cap?: string; join?: string };
  return ` stroke ${num(value.width)} ${hex(value.colour)}${line.cap === undefined ? '' : ` cap ${line.cap}`}${line.join === undefined ? '' : ` join ${line.join}`}`;
}

function shadow(value: FrameShadow | null): string {
  return value === null
    ? ''
    : ` shadow ${num(value.x)},${num(value.y)} blur ${num(value.blur)} ${hex(value.colour)}`;
}

/** The cap edge of a text: the height of its box and how far its glyphs are moved. */
function cap(node: TextFrame): string {
  const { capEdge } = node;
  return capEdge === undefined
    ? ''
    : ` cap ${num(capEdge.height)} shift ${num(capEdge.shiftX)},${num(capEdge.shiftY)}`;
}

/** The plate of a text that leans (a parallelogram); the plates with square or round corners are left out. */
function slanted(node: TextFrame): string {
  const { plate } = node;
  if (plate?.slant === undefined) return '';
  return ` plate ${num(plate.x)},${num(plate.y)} ${num(plate.width)}x${num(plate.height)} slant ${num(plate.slant)} fill ${paint(plate.fill)}${stroke(plate.stroke)}`;
}

/** What a node has besides its box, when it is not the default. */
function transform(node: FrameNode): string {
  let text = '';
  if (node.rotation !== 0) text += ` rotate ${num(node.rotation)}`;
  if (node.scaleX !== 1 || node.scaleY !== 1)
    text += ` scale ${num(node.scaleX)},${num(node.scaleY)}`;
  if (node.translate !== undefined && (node.translate[0] !== 0 || node.translate[1] !== 0)) {
    text += ` translate ${num(node.translate[0])},${num(node.translate[1])}`;
  }
  if (node.opacity !== 1) text += ` opacity ${num(node.opacity)}`;
  if (node.rotation !== 0 || node.scaleX !== 1 || node.scaleY !== 1) {
    text += ` origin ${num(node.originX)},${num(node.originY)}`;
  }
  return text;
}

function line(node: FrameNode): string {
  const head = `${node.type}${node.id === null ? '' : `#${node.id}`} ${num(node.x)},${num(node.y)} ${num(node.width)}x${num(node.height)}`;
  switch (node.type) {
    case 'group':
      return `${head}${node.clip ? ' clip' : ''}${transform(node)}`;
    case 'rect':
      return `${head} fill ${paint(node.fill)}${stroke(node.stroke)}${shadow(node.shadow)}${transform(node)}`;
    case 'ellipse':
      return `${head} fill ${paint(node.fill)}${stroke(node.stroke)}${transform(node)}`;
    case 'polygon': {
      const points = node.points;
      const count = points.length / 2;
      const first = `${num(points[0]!)},${num(points[1]!)}`;
      const last = `${num(points[points.length - 2]!)},${num(points[points.length - 1]!)}`;
      // Every point goes into the digest, so a moved point of a curve changes the line.
      const digest = createHash('sha1')
        .update(points.map(num).join(' '))
        .digest('hex')
        .slice(0, 10);
      return `${head} ${count} points ${first}..${last} #${digest}${node.closed ? ' closed' : ' open'} fill ${paint(node.fill)}${stroke(node.stroke)}${transform(node)}`;
    }
    case 'image':
      return `${head} ${node.src.source}:${node.src.id} ${node.fit}${stroke(node.stroke)}${transform(node)}`;
    case 'text':
      return `${head} "${node.text}" ${node.font} ${num(node.size)} w${node.weight}${node.italic === true ? ' italic' : ''} ${node.align}/${node.valign} ${hex(node.colour)}${node.tint === null ? '' : ` tint ${hex(node.tint)}`}${shadow(node.shadow)}${cap(node)}${slanted(node)}${transform(node)}`;
  }
}

/** The text of `nodes` and what is under them, indented by depth. */
export function outline(nodes: readonly FrameNode[], depth = 0): string {
  return nodes
    .map(
      (node) =>
        `${'  '.repeat(depth)}${line(node)}\n${node.type === 'group' ? outline(node.children, depth + 1) : ''}`,
    )
    .join('');
}
