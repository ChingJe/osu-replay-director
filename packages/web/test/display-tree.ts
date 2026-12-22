/**
 * A plain copy of what a tree of Pixi display objects shows, for comparing two trees: what each
 * node is, where, how it is blended and filtered, and down to what a text says and a shape draws.
 * Two trees with equal copies draw the same pixels.
 */
import { BlurFilter, Container, Graphics, NineSliceSprite, Sprite, Text, Texture } from 'pixi.js';
import type { Filter } from 'pixi.js';
import { cutOf } from './cut-of.ts';
import { RecordedCanvas } from './recording-canvas.ts';

/** The properties of a text's style that change the pixels it draws. */
const TEXT_STYLE_FIELDS = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'fontVariant',
  'letterSpacing',
  'lineHeight',
  'leading',
  'wordWrap',
  'wordWrapWidth',
  'breakWords',
  'align',
  'whiteSpace',
  'padding',
  'textBaseline',
  'fill',
  'stroke',
  'dropShadow',
  'trim',
] as const;

/** A limit on what one copy walks, so that a structure that is not what it seems fails the test. */
const WALK_LIMIT = 400_000;

/** What a texture shows: the part of its image and the size it is drawn at, by name. */
function textureOf(texture: Texture): unknown[] {
  const { frame, orig } = texture;
  return [texture.label, frame.x, frame.y, frame.width, frame.height, orig.width, orig.height];
}

/**
 * A plain copy of a value: numbers, texts, lists and the fields of objects, all the way down (a
 * shape's polygon points are deep in its instructions). An object met twice on one path is a
 * cycle and is cut there; ids and functions say nothing of what is drawn and are left out.
 */
function plain(value: unknown): unknown {
  const budget = { left: WALK_LIMIT };
  const walk = (item: unknown, path: WeakSet<object>): unknown => {
    if (item === null || typeof item !== 'object') return item;
    if (budget.left-- <= 0) throw new Error('the copy of a value is larger than it should be');
    if (item instanceof Texture) return textureOf(item);
    if (item instanceof Container) return '[display object]';
    if (ArrayBuffer.isView(item)) return Array.from(item as unknown as ArrayLike<number>);
    if (path.has(item)) return '[cycle]';
    path.add(item);
    let copy: unknown;
    if (Array.isArray(item)) {
      copy = item.map((entry) => walk(entry, path));
    } else {
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(item)) {
        const field = (item as Record<string, unknown>)[key];
        if (typeof field !== 'function' && key !== 'uid') out[key] = walk(field, path);
      }
      copy = out;
    }
    path.delete(item);
    return copy;
  };
  return walk(value, new WeakSet());
}

/** A blur's settings; the rest of Pixi's object is the numbers and hashes it is bound by. */
function filterOf(filter: Filter): unknown {
  if (!(filter instanceof BlurFilter)) return plain(filter);
  const { strengthX, strengthY, quality, padding, enabled } = filter;
  const { repeatEdgePixels, blendMode, resolution } = filter;
  const strength = [strengthX, strengthY, quality];
  return { strength, padding, enabled, repeatEdgePixels, blendMode, resolution };
}

/**
 * The display tree of `node` as the screen shows it. A hidden node is not shown, so its parts are
 * left out (a node that is shown later is compared then).
 */
export function treeOf(node: Container): unknown {
  const own: Record<string, unknown> = {
    kind: node.constructor.name,
    visible: node.visible,
    renderable: node.renderable,
    alpha: node.alpha,
    blendMode: node.blendMode,
    position: [node.x, node.y],
    scale: [node.scale.x, node.scale.y],
    pivot: [node.pivot.x, node.pivot.y],
    rotation: node.rotation,
    tint: node.tint,
    filters: (Array.isArray(node.filters) ? node.filters : node.filters ? [node.filters] : []).map(
      (filter) => [filter.constructor.name, filterOf(filter)],
    ),
  };
  if (!node.visible) return own;
  const cut = cutOf(node);
  if (cut) own.mask = treeOf(cut);
  if (node instanceof Sprite) {
    own.texture = [...textureOf(node.texture), node.width, node.height];
    own.anchor = [node.anchor.x, node.anchor.y];
  }
  if (node instanceof NineSliceSprite) {
    own.texture = [...textureOf(node.texture), node.width, node.height];
    own.slices = [node.topHeight, node.rightWidth, node.bottomHeight, node.leftWidth];
  }
  if (node instanceof Text) {
    own.text = node.text;
    own.resolution = node.resolution;
    own.anchor = [node.anchor.x, node.anchor.y];
    // Where a text breaks is only drawn when it wraps: what a text that does not wrap keeps of the
    // width it wrapped at is not on the screen.
    const fields = node.style.wordWrap
      ? TEXT_STYLE_FIELDS
      : TEXT_STYLE_FIELDS.filter((field) => field !== 'wordWrapWidth' && field !== 'breakWords');
    own.style = Object.fromEntries(fields.map((field) => [field, plain(node.style[field])]));
  }
  if (node instanceof Graphics) own.shape = plain(node.context.instructions);
  own.children = node.children
    .filter((child) => child.visible)
    .map((child) => treeOf(child as Container));
  return own;
}

function inkOfItsOwn(node: Container): boolean {
  if (node instanceof Text) return node.text.trim() !== '';
  if (node instanceof Graphics) return node.context.instructions.length > 0;
  if (!(node instanceof Sprite || node instanceof NineSliceSprite)) return false;
  const { resource } = node.texture.source;
  if (resource instanceof RecordedCanvas && resource.painted.length === 0) return false;
  return node.texture !== Texture.EMPTY && node.width > 0 && node.height > 0;
}

/** The parts of `node`, itself too, that put something on the screen (a mask does not). */
function inked(node: Container): Container[] {
  if (!node.visible || !node.renderable || !node.includeInBuild || !(node.alpha > 0)) return [];
  const parts = node.children.flatMap((child) => inked(child as Container));
  return inkOfItsOwn(node) ? [node, ...parts] : parts;
}

export function drawsInk(node: Container): boolean {
  return inked(node).length > 0;
}

export function textsIn(node: Container): string[] {
  return inked(node).flatMap((part) => (part instanceof Text ? [part.text] : []));
}
