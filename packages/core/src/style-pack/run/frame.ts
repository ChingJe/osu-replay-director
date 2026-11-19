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
import { FrameScope } from './frame-scope.ts';
import { MoveTable, itemKey } from './moves.ts';
import { cutAfter, pushPoint } from './polygon-points.ts';
import { cutText } from './text-functions.ts';
import { wrappedLines } from './text-lines.ts';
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
  /**
   * How far the text's shadow is from it (0: no shadow). PixiJS counts that distance in the width
   * of a text it draws with a shadow, so the width measured is the one drawn.
   */
  readonly shadowDistance: number;
  /**
   * The width to break the text at, if it wraps: at spaces, and inside a word that is longer
   * than the width, between characters.
   */
  readonly wrapWidth?: number;
}

export interface TextMetrics {
  /** The width the text is drawn with: its glyphs, and the distance of its shadow. */
  readonly width: number;
  readonly ascent: number;
  readonly descent: number;
  /** The width of each line of the text as drawn (one for a text that does not wrap). */
  readonly lines: readonly number[];
  /** The distance from one line to the next. */
  readonly lineHeight: number;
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

  /**
   * Replaces in `values` (the node's written properties, evaluated) the properties its running
   * animations give; a keyframe set that does not write the start or end uses the node's own value.
   */
  #animate(node: CompiledNode, parent: Parent, values: Map<string, Raw>): void {
    if (node.animations.length === 0) return;
    const scope = this.#scope;
    const animated = new Map<string, Raw>();
    for (const animation of node.animations) {
      const stops = this.#program.keyframes.get(animation.keyframes);
      const state = stops === undefined ? null : animationState(animation, scope);
      if (stops === undefined || state === null) continue;
      const before = scope.event;
      try {
        scope.event = state.event;
        const easing = animation.easing(scope);
        for (const property of stops) {
          const dimension =
            property.property === 'x' || property.property === 'width'
              ? parent.width
              : parent.height;
          const own = values.get(property.property);
          const base = resolveShare(
            own === undefined ? DEFAULTS[property.property] : own,
            dimension,
          );
          animated.set(
            property.property,
            sampleProperty(property, state.progress, easing, base, dimension, scope),
          );
        }
      } finally {
        scope.event = before;
      }
    }
    for (const [name, value] of animated) values.set(name, value);
  }

  node(node: CompiledNode, parent: Parent): FrameNode | null {
    const scope = this.#scope;
    // Each written property is evaluated once; the running animations then replace some.
    const values = new Map<string, Raw>();
    for (const [name, evaluate] of node.props) values.set(name, evaluate(scope));
    this.#animate(node, parent, values);
    // A property with no value leaves the node out; so does `visible: false`.
    for (const value of values.values()) if (hasNull(value)) return null;
    if (values.get('visible') === false) return null;

    const x = number(resolveShare(values.get('x'), parent.width), 0);
    const y = number(resolveShare(values.get('y'), parent.height), 0);
    const width = number(resolveShare(values.get('width'), parent.width), 0);
    const height = number(resolveShare(values.get('height'), parent.height), 0);
    const origin = values.get('origin');
    const originRaw = Array.isArray(origin) ? origin : [];
    const originX = number(resolveShare(originRaw[0], width), width / 2);
    const originY = number(resolveShare(originRaw[1], height), height / 2);
    const scaleRaw = values.get('scale');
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
      rotation: number(values.get('rotate'), 0),
      scaleX,
      scaleY,
      opacity: Math.min(1, Math.max(0, number(values.get('opacity'), 1))),
      blend: keyword<BlendMode>(values.get('blend'), BLENDS, 'normal'),
    };

    const size = number(values.get('size'), parent.inherited.size);
    const spacing = values.get('letterSpacing');
    const font = values.get('font');
    const inherited: Inherited = {
      colour: colourOf(values.get('colour')) ?? parent.inherited.colour,
      font: typeof font === 'string' ? font : parent.inherited.font,
      size,
      weight: number(values.get('weight'), parent.inherited.weight),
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
          clip: values.get('clip') === true,
          radius: radiiOf(values.get('radius'), width, height),
          children:
            node.layout === null
              ? children
              : this.#laidOut(
                  node.layout,
                  children,
                  node.layout.direction === 'row' ? width : height,
                ),
        };
      }
      case 'rect':
        return {
          ...base,
          type: 'rect',
          radius: radiiOf(values.get('radius'), width, height),
          fill: paintOf(values.get('fill')),
          stroke: strokeOf(values.get('stroke')),
          shadow: shadowOf(values.get('shadow')),
        };
      case 'ellipse':
        return {
          ...base,
          type: 'ellipse',
          fill: paintOf(values.get('fill')),
          stroke: strokeOf(values.get('stroke')),
        };
      case 'polygon': {
        const points = this.#points(node);
        if (points === null) return null;
        return {
          ...base,
          type: 'polygon',
          points,
          closed: values.get('close') !== 'none',
          fill: paintOf(values.get('fill')),
          stroke: strokeOf(values.get('stroke')),
        };
      }
      case 'image': {
        const src = values.get('src');
        if (!isImage(src)) return null;
        return {
          ...base,
          type: 'image',
          src,
          fit: keyword<ImageFit>(values.get('fit'), FITS, 'fill'),
          tint: colourOf(values.get('tint')),
          radius: radiiOf(values.get('radius'), width, height),
          stroke: strokeOf(values.get('stroke')),
        };
      }
      case 'text':
        return this.#text(node, base, values, inherited);
    }
  }

  #text(
    node: CompiledNode,
    base: FrameBase,
    values: ReadonlyMap<string, Raw>,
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
    if (values.get('uppercase') === true) text = text.toUpperCase();
    const wrap = values.get('wrap') === true;
    text = cutText(text, wrap ? STYLE_PACK_LIMITS.wrappedTextChars : STYLE_PACK_LIMITS.textChars);
    const tabular = values.get('tabular') === true;
    const shadow = shadowOf(values.get('shadow'));
    const metrics = this.#measurer.measure({
      text,
      font: inherited.font,
      size: inherited.size,
      weight: inherited.weight,
      letterSpacing: inherited.letterSpacing,
      tabular,
      shadowDistance: shadow === null ? 0 : Math.hypot(shadow.x, shadow.y),
      ...(wrap ? { wrapWidth: Math.max(1, base.width) } : {}),
    });
    const align = keyword<TextAlign>(values.get('align'), ALIGNS, 'left');
    const valign = keyword<TextVAlign>(values.get('valign'), VALIGNS, 'top');
    const maxWidth = values.get('maxWidth');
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
      align,
      valign,
      uppercase: values.get('uppercase') === true,
      tabular,
      wrap,
      lines: wrap ? wrappedLines(metrics, align, valign, base) : [],
      shadow,
      textWidth: metrics.width * shrink,
      ascent: metrics.ascent,
      descent: metrics.descent,
      shrink,
      tint: colourOf(values.get('tint')),
    };
  }

  #repeated(node: CompiledNode, parent: Parent): FrameNode[] {
    const { repeat } = node;
    if (repeat === null) return [];
    const scope = this.#scope;
    const list = repeat.each === null ? null : repeat.each(scope);
    const items = Array.isArray(list) ? (list as readonly Item[]) : [];
    const counted = repeat.count?.(scope);
    const total = Math.min(
      repeat.max,
      repeat.each === null ? Math.max(0, Math.floor(number(counted, 0))) : items.length,
    );
    const table = this.#moves(repeat);
    const keys = table === null ? null : new Set<string | number>();
    const { item, index, count, slot } = scope;
    const children: FrameNode[] = [];
    try {
      for (let at = 0; at < total; at++) {
        scope.item = repeat.each === null ? null : items[at]!;
        scope.index = at;
        scope.count = total;
        scope.slot = at;
        if (table !== null && repeat.move !== null) {
          // A key that comes twice moves only for its first item.
          const key = itemKey(repeat.move.key, scope);
          if (key !== null && !keys!.has(key)) {
            keys!.add(key);
            scope.slot = table.slotAt(key, scope.time, at);
          }
        }
        const resolved = this.node(repeat.item, parent);
        if (resolved !== null) children.push(resolved);
      }
    } finally {
      scope.item = item;
      scope.index = index;
      scope.count = count;
      scope.slot = slot;
    }
    return children;
  }

  /**
   * The glides of a repeat that moves its items, worked out from the list's record the first time
   * they are needed and kept while the record is the same; null without the record (the website's
   * answers are not in yet) or a duration that is not a length of time. The table depends on the
   * record and on the pack's parameters, and the parameters of an element never change (the
   * element is made again when its options do), so the record's identity is enough to keep it by.
   */
  #moves(repeat: NonNullable<CompiledNode['repeat']>): MoveTable | null {
    const { move } = repeat;
    const scope = this.#scope;
    if (move === null || repeat.each === null) return null;
    const history = scope.play?.listHistory(move.list) ?? null;
    if (history === null) return null;
    const cached = scope.moveTables?.get(repeat);
    if (cached !== undefined && cached.history === history) return cached.table;
    const duration = move.duration(scope);
    let table: MoveTable | null = null;
    if (typeof duration === 'number' && duration > 0) {
      const work = new FrameScope(this.#program.vars);
      work.params = scope.params;
      table = new MoveTable(
        history,
        {
          each: repeat.each,
          key: move.key,
          duration,
          easing: move.easing(scope),
          list: move.list,
        },
        work,
        scope.play?.clockRate ?? 1,
      );
    }
    scope.moveTables?.set(repeat, { history, table });
    return table;
  }

  #points(node: CompiledNode): number[] | null {
    const { points } = node;
    if (points === null) return null;
    const scope = this.#scope;
    const flat: number[] = [];
    if (points.fixed !== null) {
      for (const [px, py] of points.fixed) if (!pushPoint(flat, px(scope), py(scope))) return null;
      return flat;
    }
    const list = points.each!(scope);
    const items = Array.isArray(list) ? (list as readonly Item[]) : [];
    const { item, index, count } = scope;
    let ok = true;
    try {
      for (let at = 0; at < items.length && ok; at++) {
        scope.item = items[at]!;
        scope.index = at;
        scope.count = items.length;
        ok = pushPoint(flat, points.pointX!(scope), points.pointY!(scope));
      }
    } finally {
      scope.item = item;
      scope.index = index;
      scope.count = count;
    }
    if (!ok) return null;
    if (points.untilX !== null) {
      const until = points.untilX(scope);
      if (typeof until !== 'number' || Number.isNaN(until)) return null;
      cutAfter(flat, until);
    }
    // With no point left there is nothing for `before` and `after` to join: nothing is drawn.
    if (flat.length === 0) return null;
    const outline: number[] = [];
    const { ends } = scope;
    scope.ends = {
      first: { x: flat[0]!, y: flat[1]! },
      last: { x: flat[flat.length - 2]!, y: flat[flat.length - 1]! },
    };
    try {
      for (const [px, py] of points.before) {
        if (!pushPoint(outline, px(scope), py(scope))) return null;
      }
      outline.push(...flat);
      for (const [px, py] of points.after) {
        if (!pushPoint(outline, px(scope), py(scope))) return null;
      }
    } finally {
      scope.ends = ends;
    }
    return outline;
  }

  /**
   * Puts the children one after another along the layout's axis, `gap` apart, and starts the row
   * at the start, middle or end of the group's own length on that axis.
   */
  #laidOut(
    layout: CompiledNode['layout'] & object,
    children: readonly FrameNode[],
    length: number,
  ): FrameNode[] {
    const row = layout.direction === 'row';
    const sizes = children.map((child) => {
      const text = child.type === 'text';
      return row
        ? text
          ? child.textWidth
          : child.width
        : text
          ? child.ascent + child.descent
          : child.height;
    });
    const total = sizes.reduce((sum, size) => sum + size, 0) + layout.gap * (sizes.length - 1);
    const slack = length - total;
    let cursor = layout.align === 'center' ? slack / 2 : layout.align === 'end' ? slack : 0;
    return children.map((child, index) => {
      const size = sizes[index]!;
      // A text's `x` (or `y`) is the point its alignment holds it by, so in the slot the row
      // gives it, that is the slot's start, middle or end.
      const held = row && child.type === 'text' ? ANCHOR_SHARE[child.align] : 0;
      const placed = row ? { ...child, x: cursor + size * held } : { ...child, y: cursor };
      cursor += size + layout.gap;
      return placed;
    });
  }
}

/** How far along its slot a text with each alignment is held. */
const ANCHOR_SHARE = { left: 0, center: 0.5, right: 1 } as const;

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
