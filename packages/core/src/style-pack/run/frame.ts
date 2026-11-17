/**
 * Draws one frame of a style pack as data: evaluates every node's properties in the frame's
 * scope, applies the running animations, lays the nodes out (percentages, the `row` and `column`
 * layout, the text's alignment) and gives back the tree of resolved nodes (see
 * `frame-types.ts`) for the renderer to draw. It is a pure function of the scope and the play
 * data, so the same time gives the same tree.
 *
 * A node with a property that is `null` (data that is not there) or `visible` false is left
 * out with everything under it.
 */

import { STYLE_PACK_LIMITS } from '../limits.ts';
import { animationState, resolveShare, sampleProperty } from './animate.ts';
import type {
  BlendMode,
  FrameBase,
  FrameNode,
  FrameShadow,
  FrameStroke,
  ImageFit,
  Paint,
  Radii,
  TextAlign,
  TextVAlign,
} from './frame-types.ts';
import type { CompiledNode, Em, PackProgram, Raw } from './program.ts';
import type { EvalScope } from './scope.ts';
import { isColour, isGradient, isImage } from './values.ts';
import type { Colour, Item } from './values.ts';

/** What the renderer measures: a run of text in a font, in pixels. */
export interface TextRun {
  readonly text: string;
  /** A role of the theme, a shipped font or a font of the pack, by id. */
  readonly font: string;
  readonly size: number;
  readonly weight: number;
  readonly letterSpacing: number;
  readonly tabular: boolean;
}

export interface TextMetrics {
  readonly width: number;
  readonly ascent: number;
  readonly descent: number;
}

export interface TextMeasurer {
  measure(run: TextRun): TextMetrics;
}

/** The text properties a node passes to the nodes under it. */
interface Inherited {
  readonly colour: Colour;
  readonly font: string;
  readonly size: number;
  readonly weight: number;
  readonly letterSpacing: number;
}

interface Parent {
  readonly width: number;
  readonly height: number;
  readonly inherited: Inherited;
}

const BLENDS: readonly string[] = ['normal', 'add', 'multiply', 'screen'];
const FITS: readonly string[] = ['fill', 'contain', 'cover', 'none'];
const ALIGNS: readonly string[] = ['left', 'center', 'right'];
const VALIGNS: readonly string[] = ['top', 'middle', 'baseline', 'bottom'];

function hasNull(raw: Raw): boolean {
  if (raw === null || raw === undefined) return raw === null;
  if (Array.isArray(raw)) return raw.some(hasNull);
  if (typeof raw === 'object' && !isColour(raw) && !isImage(raw) && !isGradient(raw)) {
    return Object.values(raw as Record<string, Raw>).some(hasNull);
  }
  return false;
}

function number(raw: Raw, fallback: number): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
}

function keyword<T extends string>(raw: Raw, allowed: readonly string[], fallback: T): T {
  return typeof raw === 'string' && allowed.includes(raw) ? (raw as T) : fallback;
}

function colourOf(raw: Raw): Colour | null {
  return isColour(raw) ? raw : null;
}

function paintOf(raw: Raw): Paint | null {
  return isColour(raw) || isGradient(raw) ? raw : null;
}

function radiiOf(raw: Raw, width: number, height: number): Radii {
  const limit = Math.max(0, Math.min(width, height) / 2);
  const corner = (value: Raw): number => Math.min(limit, Math.max(0, number(value, 0)));
  if (Array.isArray(raw) && raw.length === 4) {
    return [corner(raw[0]), corner(raw[1]), corner(raw[2]), corner(raw[3])];
  }
  const all = corner(raw);
  return [all, all, all, all];
}

function strokeOf(raw: Raw): FrameStroke | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { width, colour } = raw as Record<string, Raw>;
  const paint = colourOf(colour);
  const w = number(width, 0);
  return paint === null || w <= 0 ? null : { width: w, colour: paint };
}

function shadowOf(raw: Raw): FrameShadow | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { x, y, blur, colour } = raw as Record<string, Raw>;
  const paint = colourOf(colour);
  return paint === null
    ? null
    : {
        x: number(x, 0),
        y: number(y, 0),
        blur: Math.min(STYLE_PACK_LIMITS.shadowBlur, Math.max(0, number(blur, 0))),
        colour: paint,
      };
}

/** A number written in a template, as a viewer reads it. */
function numberText(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)));
}

class FrameBuilder {
  readonly #program: PackProgram;
  readonly #scope: EvalScope & {
    item: Item | null;
    index: number;
    count: number;
    event: Item | null;
  };
  readonly #measurer: TextMeasurer;

  constructor(
    program: PackProgram,
    scope: EvalScope & { item: Item | null; index: number; count: number; event: Item | null },
    measurer: TextMeasurer,
  ) {
    this.#program = program;
    this.#scope = scope;
    this.#measurer = measurer;
  }

  nodes(nodes: readonly CompiledNode[], parent: Parent): FrameNode[] {
    const result: FrameNode[] = [];
    for (const node of nodes) {
      const resolved = this.node(node, parent);
      if (resolved !== null) result.push(resolved);
    }
    return result;
  }

  /** The values the node's running animations give its properties, by property name. */
  #animated(
    node: CompiledNode,
    parent: Parent,
    own: (name: string) => Raw,
  ): Map<string, Raw> | null {
    if (node.animations.length === 0) return null;
    const scope = this.#scope;
    let overrides: Map<string, Raw> | null = null;
    for (const animation of node.animations) {
      const stops = this.#program.keyframes.get(animation.keyframes);
      const state = stops === undefined ? null : animationState(animation, scope);
      if (stops === undefined || state === null) continue;
      const before = scope.event;
      scope.event = state.event;
      const easing = animation.easing(scope);
      overrides ??= new Map();
      for (const property of stops) {
        const dimension =
          property.property === 'x' || property.property === 'width' ? parent.width : parent.height;
        const base = resolveShare(own(property.property), dimension);
        overrides.set(
          property.property,
          sampleProperty(property, state.progress, easing, base, dimension, scope),
        );
      }
      scope.event = before;
    }
    return overrides;
  }

  node(node: CompiledNode, parent: Parent): FrameNode | null {
    const scope = this.#scope;
    const written = (name: string): Raw => node.props.get(name)?.(scope);
    const overrides = this.#animated(node, parent, (name) => {
      const own = written(name);
      return own === undefined ? DEFAULTS[name] : own;
    });
    const read = (name: string): Raw =>
      overrides?.has(name) ? overrides.get(name) : written(name);
    // A property with no value leaves the node out; so does `visible: false`.
    for (const name of node.props.keys()) if (hasNull(read(name))) return null;
    if (overrides !== null) for (const value of overrides.values()) if (hasNull(value)) return null;
    if (read('visible') === false) return null;

    const x = number(resolveShare(read('x'), parent.width), 0);
    const y = number(resolveShare(read('y'), parent.height), 0);
    const width = number(resolveShare(read('width'), parent.width), 0);
    const height = number(resolveShare(read('height'), parent.height), 0);
    const origin = read('origin');
    const originRaw = Array.isArray(origin) ? origin : [];
    const originX = number(resolveShare(originRaw[0], width), width / 2);
    const originY = number(resolveShare(originRaw[1], height), height / 2);
    const scaleRaw = read('scale');
    const scaleX = Array.isArray(scaleRaw) ? number(scaleRaw[0], 1) : number(scaleRaw, 1);
    const scaleY = Array.isArray(scaleRaw) ? number(scaleRaw[1], 1) : number(scaleRaw, 1);
    const base = {
      id: node.id,
      x,
      y,
      width,
      height,
      originX,
      originY,
      rotation: number(read('rotate'), 0),
      scaleX,
      scaleY,
      opacity: Math.min(1, Math.max(0, number(read('opacity'), 1))),
      blend: keyword<BlendMode>(read('blend'), BLENDS, 'normal'),
    };

    const size = number(read('size'), parent.inherited.size);
    const spacing = read('letterSpacing');
    const font = read('font');
    const inherited: Inherited = {
      colour: colourOf(read('colour')) ?? parent.inherited.colour,
      font: typeof font === 'string' ? font : parent.inherited.font,
      size,
      weight: number(read('weight'), parent.inherited.weight),
      letterSpacing:
        spacing === undefined
          ? parent.inherited.letterSpacing
          : typeof spacing === 'object' && spacing !== null
            ? (spacing as Em).em * size
            : number(spacing, 0),
    };

    switch (node.type) {
      case 'group':
      case 'repeat': {
        const here: Parent = { width, height, inherited };
        const children =
          node.type === 'repeat' ? this.#repeated(node, here) : this.nodes(node.children, here);
        return {
          ...base,
          type: 'group',
          clip: read('clip') === true,
          radius: radiiOf(read('radius'), width, height),
          children: node.layout === null ? children : this.#laidOut(node.layout, children),
        };
      }
      case 'rect':
        return {
          ...base,
          type: 'rect',
          radius: radiiOf(read('radius'), width, height),
          fill: paintOf(read('fill')),
          stroke: strokeOf(read('stroke')),
          shadow: shadowOf(read('shadow')),
        };
      case 'ellipse':
        return {
          ...base,
          type: 'ellipse',
          fill: paintOf(read('fill')),
          stroke: strokeOf(read('stroke')),
        };
      case 'polygon': {
        const points = this.#points(node);
        if (points === null) return null;
        return {
          ...base,
          type: 'polygon',
          points,
          closed: read('close') !== 'none',
          fill: paintOf(read('fill')),
          stroke: strokeOf(read('stroke')),
        };
      }
      case 'image': {
        const src = read('src');
        if (!isImage(src)) return null;
        return {
          ...base,
          type: 'image',
          src,
          fit: keyword<ImageFit>(read('fit'), FITS, 'fill'),
          tint: colourOf(read('tint')),
          radius: radiiOf(read('radius'), width, height),
          stroke: strokeOf(read('stroke')),
        };
      }
      case 'text':
        return this.#text(node, base, read, inherited);
    }
  }

  #text(
    node: CompiledNode,
    base: FrameBase,
    read: (name: string) => Raw,
    inherited: Inherited,
  ): FrameNode | null {
    let text = '';
    for (const part of node.template ?? []) {
      if (typeof part === 'string') {
        text += part;
        continue;
      }
      const value = part(this.#scope);
      if (value === null) return null;
      text += typeof value === 'number' ? numberText(value) : String(value);
    }
    if (read('uppercase') === true) text = text.toUpperCase();
    text = text.slice(0, STYLE_PACK_LIMITS.textChars);
    const tabular = read('tabular') === true;
    const metrics = this.#measurer.measure({
      text,
      font: inherited.font,
      size: inherited.size,
      weight: inherited.weight,
      letterSpacing: inherited.letterSpacing,
      tabular,
    });
    const maxWidth = read('maxWidth');
    const shrink =
      typeof maxWidth === 'number' && maxWidth > 0 && metrics.width > maxWidth
        ? maxWidth / metrics.width
        : 1;
    return {
      ...base,
      type: 'text',
      text,
      font: inherited.font,
      size: inherited.size,
      weight: inherited.weight,
      letterSpacing: inherited.letterSpacing,
      colour: inherited.colour,
      align: keyword<TextAlign>(read('align'), ALIGNS, 'left'),
      valign: keyword<TextVAlign>(read('valign'), VALIGNS, 'top'),
      uppercase: read('uppercase') === true,
      tabular,
      shadow: shadowOf(read('shadow')),
      textWidth: metrics.width * shrink,
      ascent: metrics.ascent,
      descent: metrics.descent,
      shrink,
    };
  }

  #repeated(node: CompiledNode, parent: Parent): FrameNode[] {
    const { repeat } = node;
    if (repeat === null) return [];
    const scope = this.#scope;
    const list = repeat.each === null ? null : scope.values.get(repeat.each);
    const items = Array.isArray(list) ? (list as readonly Item[]) : [];
    const counted = repeat.count?.(scope);
    const total = Math.min(
      repeat.max,
      repeat.each === null ? Math.max(0, Math.floor(number(counted, 0))) : items.length,
    );
    const { item, index, count } = scope;
    const children: FrameNode[] = [];
    for (let at = 0; at < total; at++) {
      scope.item = repeat.each === null ? null : items[at]!;
      scope.index = at;
      scope.count = total;
      const resolved = this.node(repeat.item, parent);
      if (resolved !== null) children.push(resolved);
    }
    scope.item = item;
    scope.index = index;
    scope.count = count;
    return children;
  }

  #points(node: CompiledNode): number[] | null {
    const { points } = node;
    if (points === null) return null;
    const scope = this.#scope;
    const flat: number[] = [];
    const push = (x: unknown, y: unknown): boolean => {
      if (typeof x !== 'number' || typeof y !== 'number') return false;
      flat.push(x, y);
      return true;
    };
    if (points.fixed !== null) {
      for (const [px, py] of points.fixed) if (!push(px(scope), py(scope))) return null;
      return flat;
    }
    const list = scope.values.get(points.each!);
    const items = Array.isArray(list) ? (list as readonly Item[]) : [];
    const { item, index, count } = scope;
    let ok = true;
    for (let at = 0; at < items.length && ok; at++) {
      scope.item = items[at]!;
      scope.index = at;
      scope.count = items.length;
      ok = push(points.pointX!(scope), points.pointY!(scope));
    }
    scope.item = item;
    scope.index = index;
    scope.count = count;
    return ok ? flat : null;
  }

  /** Puts the children one after another along the layout's axis, `gap` apart. */
  #laidOut(
    layout: { readonly direction: 'row' | 'column'; readonly gap: number },
    children: readonly FrameNode[],
  ): FrameNode[] {
    let cursor = 0;
    return children.map((child) => {
      const row = layout.direction === 'row';
      const text = child.type === 'text';
      const size = row
        ? text
          ? child.textWidth
          : child.width
        : text
          ? child.ascent + child.descent
          : child.height;
      const placed = row ? { ...child, x: cursor } : { ...child, y: cursor };
      cursor += size + layout.gap;
      return placed;
    });
  }
}

/** What an animated property starts and ends at when the node does not write it. */
const DEFAULTS: Readonly<Record<string, Raw>> = Object.freeze(
  Object.assign(Object.create(null) as Record<string, Raw>, {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    opacity: 1,
    rotate: 0,
    scale: 1,
    radius: 0,
    letterSpacing: 0,
  }),
);

/** The classic text defaults a pack's root starts from. */
export interface RootStyle {
  readonly colour: Colour;
  readonly font: string;
  readonly size: number;
  readonly weight: number;
}

/**
 * The frame of `program` in `scope`: the resolved nodes of its `root`, in the order they are
 * drawn. `scope.box` is the size of the pack's box; `root` supplies the text defaults.
 */
export function evaluateFrame(
  program: PackProgram,
  scope: EvalScope & { item: Item | null; index: number; count: number; event: Item | null },
  measurer: TextMeasurer,
  root: RootStyle,
): FrameNode[] {
  const builder = new FrameBuilder(program, scope, measurer);
  return builder.nodes(program.root, {
    width: scope.box.width,
    height: scope.box.height,
    inherited: { ...root, letterSpacing: 0 },
  });
}
