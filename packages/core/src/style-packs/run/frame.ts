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

import { animationState, resolveShare, sampleProperty } from './animate.ts';
import { endRooms, sameRooms } from './end-before.ts';
import { FrameScope } from './frame-scope.ts';
import { textNode } from './frame-text.ts';
import type { Inherited } from './frame-text.ts';
import { centreShift, contentBox, contentEdges, huggedBox, moved } from './frame-fit.ts';
import { followFrame, followOptions } from './follow.ts';
import type { FollowFrame } from './follow.ts';
import type { Padding, WidthLimits } from './frame-fit.ts';
import type {
  BlendMode,
  FrameBase,
  FrameNode,
  PolygonFrame,
  GroupFrame,
  ImageFit,
  ImageFrame,
  Mutable,
} from './frame-types.ts';
import { STYLE_PACK_LIMITS } from '../../styles/style-pack-limits.ts';
import { MoveTable, itemKey } from './moves.ts';
import { cutAfter, pushPoint, trimPoints } from './polygon-points.ts';
import type { CompiledNode, Em, PackProgram, Raw } from './program.ts';
import { edgeByTheme, edgeDrawn } from './theme-outline.ts';
import type { EdgeFrame } from './theme-outline.ts';
import {
  colourOrNull,
  hasNull,
  keyword,
  number,
  paintOf,
  radiiOf,
  shadowOf,
  lineStrokeOf,
  strokeOf,
} from './raw-values.ts';
import { glideTimeOf } from './scope.ts';
import type { EvalScope, Evaluator, PolygonPoints } from './scope.ts';
import type { TextMeasurer } from './text-measure.ts';
import { ALIGN_SHARE, textHeight } from './text-lines.ts';
import { isGradient, isImage, sameValue } from './values.ts';
import type { Colour, Item, Value } from './values.ts';

interface Parent {
  readonly width: number;
  readonly height: number;
  readonly inherited: Inherited;
}

export class FrameLimitError extends Error {
  override name = 'FrameLimitError';
}

const BLENDS: readonly string[] = ['normal', 'add', 'multiply', 'screen'];
const FITS: readonly string[] = ['fill', 'contain', 'cover', 'none'];

class FrameBuilder {
  readonly #program: PackProgram;
  readonly #scope: EvalScope & {
    item: Item | null;
    index: number;
    count: number;
    event: Item | null;
  };
  readonly #measurer: TextMeasurer;
  /** The rooms texts that end before a node have in the drawing under way (see `node`). */
  #rooms: ReadonlyMap<CompiledNode, number> = new Map();
  #nodesDrawn = 0;
  #pointsDrawn = 0;
  readonly #workStart: number;
  /** What the polygons' points read, which counts towards `framePoints` instead. */
  #pointWork = 0;

  constructor(
    program: PackProgram,
    scope: EvalScope & {
      item: Item | null;
      index: number;
      count: number;
      event: Item | null;
    },
    measurer: TextMeasurer,
  ) {
    this.#program = program;
    this.#scope = scope;
    this.#measurer = measurer;
    this.#workStart = (scope.work ?? 0) + (scope.variableWork ?? 0);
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

  /**
   * `node` as a frame. A node that holds texts which end before another node under it (see
   * `end-before.ts`) is drawn without their limit first, to know where that node stands, and
   * again with the rooms that gives, until the rooms stay the same (at most one more drawing for
   * each text that waits for another).
   */
  node(node: CompiledNode, parent: Parent): FrameNode | null {
    if (node.limits.length === 0) return this.#build(node, parent);
    const outer = this.#rooms;
    let rooms = new Map<CompiledNode, number>();
    let frame: FrameNode | null = null;
    try {
      for (let pass = 0; pass <= node.limits.length + 1; pass++) {
        this.#rooms = new Map([...outer, ...rooms]);
        frame = this.#build(node, parent);
        if (frame === null) return null;
        const next = endRooms(frame, node.limits, (text) =>
          number(text.endBefore!.gap(this.#scope), 0),
        );
        if (sameRooms(rooms, next)) break;
        rooms = next;
      }
    } finally {
      this.#rooms = outer;
    }
    return frame;
  }

  /** The theme as the edges of the pack read it; null where it has no say in them. */
  #edgeTheme(): ReadonlyMap<string, Value> | null {
    return this.#program.outlined ? this.#scope.theme : null;
  }

  #edged<T extends EdgeFrame>(node: CompiledNode, frame: T): T {
    if (node.edge !== null) {
      const ink = colourOrNull(node.edge.ink?.(this.#scope));
      edgeByTheme(frame as Mutable<EdgeFrame>, this.#edgeTheme(), ink);
    }
    return frame;
  }

  /**
   * Whether `node` is left out because it is an edge that is not drawn, or a repeat of edges none
   * of which the style or the theme asks for, so that it leaves no empty group behind.
   */
  #edgeOff(node: CompiledNode): boolean {
    const { edge } = node;
    if (edge !== null) {
      return !edgeDrawn(this.#edgeTheme(), edge.auto?.(this.#scope) === true);
    }
    const item = node.repeat?.item.edge;
    return item?.auto === null && !edgeDrawn(this.#edgeTheme(), false);
  }

  #build(node: CompiledNode, parent: Parent): FrameNode | null {
    const scope = this.#scope;
    this.#nodesDrawn++;
    if (this.#nodesDrawn > STYLE_PACK_LIMITS.frameNodes) {
      throw new FrameLimitError(
        `The style would draw more than ${STYLE_PACK_LIMITS.frameNodes} nodes in one frame (a group with texts that end before a node is drawn again for each of them), so it is not drawn`,
      );
    }
    if (this.#edgeOff(node)) return null;
    // Each written property is evaluated once; the running animations then replace some.
    const values = new Map<string, Raw>();
    for (const [name, evaluate] of node.props) {
      values.set(name, evaluate(scope));
      this.countWork();
    }
    const ownColour = paintOf(values.get('colour'));
    const ownTint = values.get('tint');
    this.#animate(node, parent, values);
    // A property with no value leaves the node out; so does `visible: false`.
    for (const value of values.values()) if (hasNull(value)) return null;
    if (values.get('visible') === false) return null;
    const room = this.#rooms.get(node);
    if (room !== undefined) {
      const own = values.get('maxWidth');
      const most = Math.max(1, room);
      values.set('maxWidth', typeof own === 'number' && own > 0 ? Math.min(own, most) : most);
    }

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
    const base: Mutable<FrameBase> = {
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

    const translate = values.get('translate');
    if (Array.isArray(translate)) {
      const tx = number(translate[0], 0);
      const ty = number(translate[1], 0);
      if (tx !== 0 || ty !== 0) base.translate = [tx, ty];
    }

    const size = number(values.get('size'), parent.inherited.size);
    const spacing = values.get('letterSpacing');
    const font = values.get('font');
    const italic = values.get('italic');
    // A colour a node writes is a plain colour or a gradient; either one replaces what it inherits.
    const written = paintOf(values.get('colour'));
    const inherited: Inherited = {
      colour: written === null || isGradient(written) ? parent.inherited.colour : written,
      gradient: written === null ? parent.inherited.gradient : isGradient(written) ? written : null,
      ownColour:
        ownColour === null || isGradient(ownColour) ? parent.inherited.ownColour : ownColour,
      font: typeof font === 'string' ? font : parent.inherited.font,
      size,
      weight: number(values.get('weight'), parent.inherited.weight),
      italic: typeof italic === 'boolean' ? italic : parent.inherited.italic,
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
        if (node.type === 'group' && fits(values)) return this.#fitted(node, base, values, here);
        const children =
          node.type === 'repeat' ? this.#repeated(node, here) : this.nodes(node.children, here);
        return groupFrame(
          base,
          values,
          node.layout === null
            ? children
            : this.#laidOut(
                node.layout,
                children,
                node.layout.direction === 'row' ? width : height,
              ),
        );
      }
      case 'rect':
        return this.#edged(node, {
          ...base,
          type: 'rect',
          radius: radiiOf(values.get('radius'), width, height),
          fill: paintOf(values.get('fill')),
          stroke: strokeOf(values.get('stroke')),
          shadow: shadowOf(values.get('shadow')),
        });
      case 'ellipse':
        return this.#edged(node, {
          ...base,
          type: 'ellipse',
          fill: paintOf(values.get('fill')),
          stroke: strokeOf(values.get('stroke')),
        });
      case 'polygon': {
        const work = scope.work ?? 0;
        const made = this.#points(node);
        this.#pointWork += (scope.work ?? 0) - work;
        if (made === null) return null;
        const drawn = made.outline;
        const closed = values.get('close') !== 'none';
        // Only an open line is trimmed; the trim comes after the cut and the extra points.
        // `number` turns a bound that is not finite (NaN, say) into its default, so such a bound
        // never reaches `trimPoints` (where NaN would mean nothing to draw): the line is whole.
        const points = closed
          ? drawn
          : trimPoints(drawn, number(values.get('trimStart'), 0), number(values.get('trimEnd'), 1));
        if (points === null) return null;
        const frame: Mutable<PolygonFrame> = {
          ...base,
          type: 'polygon',
          points,
          closed,
          fill: paintOf(values.get('fill')),
          stroke: lineStrokeOf(values.get('stroke')),
        };
        // The stroke follows the polygon's own points alone: the curve of an area, not its baseline
        // (`strokePoints` is only valid on a closed polygon, which the checks of a pack make sure of).
        if (values.get('strokePoints') === true && made.line.length !== drawn.length) {
          frame.linePoints = made.line;
        }
        return this.#edged(node, frame);
      }
      case 'image': {
        const src = values.get('src');
        if (!isImage(src)) return null;
        const frame: Mutable<ImageFrame> = {
          ...base,
          type: 'image',
          src,
          fit: keyword<ImageFit>(values.get('fit'), FITS, 'fill'),
          tint: colourOrNull(values.get('tint')),
          radius: radiiOf(values.get('radius'), width, height),
          stroke: strokeOf(values.get('stroke')),
        };
        const blur = Math.min(STYLE_PACK_LIMITS.imageBlur, number(values.get('blur'), 0));
        if (blur > 0) frame.blur = blur;
        return frame;
      }
      case 'text':
        return textNode(
          node,
          base,
          values,
          inherited,
          this.#scope,
          this.#measurer,
          this.#program.outlined ? { theme: this.#scope.theme, tint: colourOrNull(ownTint) } : null,
        );
    }
  }

  /**
   * A group that hugs its children (`hug`) or centres them (`centerX`, `centerY`). The children
   * are placed as written (and laid out) first, except the ones whose geometry is a share of the
   * box: those are the group's backdrop, which waits for the box the others leave, takes no part
   * in what the group is fitted to, and is not moved when the others are centred.
   */
  #fitted(
    node: CompiledNode,
    base: Mutable<FrameBase>,
    values: ReadonlyMap<string, Raw>,
    here: Parent,
  ): GroupFrame {
    const slots: (FrameNode | null | undefined)[] = node.children.map((child) =>
      child.percent ? undefined : this.node(child, here),
    );
    let items = slots.filter((slot): slot is FrameNode => slot !== null && slot !== undefined);
    if (node.layout !== null) {
      const length = node.layout.direction === 'row' ? base.width : base.height;
      items = this.#laidOut(node.layout, items, length);
    }
    let { width, height } = base;
    let [offsetX, offsetY] = [0, 0];
    const hug = values.get('hug') === true;
    if (hug) {
      const box = huggedBox(
        contentBox(items),
        paddingOf(values.get('padding')),
        base,
        widthLimits(values),
      );
      [offsetX, offsetY, width, height] = [box.x, box.y, box.width, box.height];
      items = items.map((item) => moved(item, -offsetX, -offsetY));
    }
    const inside = contentEdges(items);
    if (inside !== null) {
      const dx = values.get('centerX') === true ? centreShift(inside.left, inside.right, width) : 0;
      const dy =
        values.get('centerY') === true ? centreShift(inside.top, inside.bottom, height) : 0;
      items = items.map((item) => moved(item, dx, dy));
    }
    // Back into the places of the written order, with the backdrop drawn against the final box.
    let next = 0;
    const children: FrameNode[] = [];
    for (let at = 0; at < slots.length; at++) {
      const slot = slots[at];
      if (slot === null) continue;
      const placed =
        slot === undefined
          ? this.node(node.children[at]!, { ...here, width, height })
          : items[next++]!;
      if (placed !== null) children.push(placed);
    }
    if (!hug) return groupFrame(base, values, children);
    const origin = values.get('origin');
    const originRaw = Array.isArray(origin) ? origin : [];
    // The box the group hugs has its own size, its own corner and so its own middle.
    const frame: Mutable<GroupFrame> = groupFrame(
      {
        ...base,
        x: base.x + offsetX,
        y: base.y + offsetY,
        width,
        height,
        originX: number(resolveShare(originRaw[0], width), width / 2),
        originY: number(resolveShare(originRaw[1], height), height / 2),
      },
      values,
      children,
    );
    frame.hugged = true;
    // A box drawn wider than `fitWidth` (its width times its scale) is drawn smaller, about its
    // middle, not cut.
    const room = number(values.get('fitWidth'), Number.POSITIVE_INFINITY);
    const drawn = width * Math.abs(frame.scaleX);
    if (room > 0 && drawn > room) {
      frame.scaleX *= room / drawn;
      frame.scaleY *= room / drawn;
    }
    return frame;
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
            scope.slot = table.slotAt(key, glideTimeOf(scope), at);
          }
        }
        const resolved = this.node(repeat.item, parent);
        if (resolved !== null) {
          if (repeat.each !== null) (resolved as Mutable<FrameBase>).item = scope.item;
          children.push(resolved);
        }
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

  /** The outline of a polygon, and the points of its own (without those `before` and `after` add). */
  #points(node: CompiledNode): PolygonPoints | null {
    const { points } = node;
    if (points === null) return null;
    const scope = this.#scope;
    const flat: number[] = [];
    if (points.fixed !== null) {
      for (const [px, py] of points.fixed) if (!this.#pushPoint(flat, px, py)) return null;
      return { outline: flat, line: flat };
    }
    const work = scope.work ?? 0;
    const list = points.each!(scope);
    this.#countPoints((scope.work ?? 0) - work);
    const { reads } = points;
    const memo = scope.pointsMemos?.get(points);
    if (
      reads !== null &&
      memo?.list === list &&
      reads.every((read, at) => sameValue(read(scope), memo.read[at]!))
    ) {
      this.#countPoints(memo.charged);
      return memo.points;
    }
    const before = this.#pointsDrawn;
    const made = this.#pointsOf(points, list);
    if (reads !== null && made !== null) {
      scope.pointsMemos?.set(points, {
        list,
        read: reads.map((read) => read(scope)),
        points: made,
        charged: this.#pointsDrawn - before,
      });
    }
    return made;
  }

  /** Adds the point `px` and `py` give, counting it and what its calls and joins read. */
  #pushPoint(into: number[], px: Evaluator, py: Evaluator): boolean {
    const scope = this.#scope;
    const work = scope.work ?? 0;
    const x = px(scope);
    const y = py(scope);
    this.#countPoints(1 + (scope.work ?? 0) - work);
    return pushPoint(into, x, y);
  }

  /** Stops the frame once what it works out, polygon points aside, reads more than `frameWork`. */
  countWork(): void {
    const scope = this.#scope;
    const read = (scope.work ?? 0) + (scope.variableWork ?? 0) - this.#workStart - this.#pointWork;
    if (read > STYLE_PACK_LIMITS.frameWork) {
      throw new FrameLimitError(
        `The style would read more than ${STYLE_PACK_LIMITS.frameWork} units of texts and lists in what one frame works out (properties, variables, repeats, follow options, keyframes), so it is not drawn`,
      );
    }
  }

  #countPoints(count: number): void {
    this.#pointsDrawn += count;
    if (this.#pointsDrawn > STYLE_PACK_LIMITS.framePoints) {
      throw new FrameLimitError(
        `The style would draw polygons of more than ${STYLE_PACK_LIMITS.framePoints} points in one frame, so it is not drawn`,
      );
    }
  }

  /** The points of a polygon drawn from `list` (see {@link FrameBuilder.#points}). */
  #pointsOf(points: NonNullable<CompiledNode['points']>, list: Value): PolygonPoints | null {
    const scope = this.#scope;
    const flat: number[] = [];
    const items = Array.isArray(list) ? (list as readonly Item[]) : [];
    const { item, index, count } = scope;
    let ok = true;
    try {
      for (let at = 0; at < items.length && ok; at++) {
        scope.item = items[at]!;
        scope.index = at;
        scope.count = items.length;
        const work = scope.work ?? 0;
        const x = points.pointX!(scope);
        const y = points.pointY!(scope);
        this.#countPoints(1 + (scope.work ?? 0) - work);
        // A stepped line runs across at the level of the point before, then moves to this one's.
        if (points.stepped && flat.length > 0) ok = pushPoint(flat, x, flat[flat.length - 1]);
        ok = ok && pushPoint(flat, x, y);
      }
    } finally {
      scope.item = item;
      scope.index = index;
      scope.count = count;
    }
    if (!ok) return null;
    if (points.untilX !== null) {
      const work = scope.work ?? 0;
      const until = points.untilX(scope);
      this.#countPoints((scope.work ?? 0) - work);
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
      for (const [px, py] of points.before) if (!this.#pushPoint(outline, px, py)) return null;
      outline.push(...flat);
      for (const [px, py] of points.after) if (!this.#pushPoint(outline, px, py)) return null;
    } finally {
      scope.ends = ends;
    }
    return { outline, line: flat };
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
      return row ? (text ? child.textWidth : child.width) : text ? textHeight(child) : child.height;
    });
    const total = sizes.reduce((sum, size) => sum + size, 0) + layout.gap * (sizes.length - 1);
    const slack = length - total;
    let cursor = layout.align === 'center' ? slack / 2 : layout.align === 'end' ? slack : 0;
    return children.map((child, index) => {
      const size = sizes[index]!;
      // A text's `x` (or `y`) is the point its alignment holds it by, so in the slot the row
      // gives it, that is the slot's start, middle or end.
      const held = row && child.type === 'text' ? ALIGN_SHARE[child.align] : 0;
      const placed = row ? { ...child, x: cursor + size * held } : { ...child, y: cursor };
      cursor += size + layout.gap;
      return placed;
    });
  }
}

/** The frame of a group whose box is `base`: its clip and corners, around `children`. */
function groupFrame(
  base: FrameBase,
  values: ReadonlyMap<string, Raw>,
  children: readonly FrameNode[],
): Mutable<GroupFrame> {
  return {
    ...base,
    type: 'group',
    clip: values.get('clip') === true,
    radius: radiiOf(values.get('radius'), base.width, base.height),
    children,
  };
}

/** Whether a group fits itself to its children: it hugs them or centres them. */
function fits(values: ReadonlyMap<string, Raw>): boolean {
  return (
    values.get('hug') === true || values.get('centerX') === true || values.get('centerY') === true
  );
}

/** The padding of a group that hugs: top, right, bottom, left (none: 0; never below 0). */
function paddingOf(raw: Raw): Padding {
  const side = (at: number): number => (Array.isArray(raw) ? Math.max(0, number(raw[at], 0)) : 0);
  return [side(0), side(1), side(2), side(3)];
}

/** How narrow and how wide a group that hugs may get: `minWidth` (none: 0) and `maxWidth` (none: no limit). */
function widthLimits(values: ReadonlyMap<string, Raw>): WidthLimits {
  return {
    min: Math.max(0, number(values.get('minWidth'), 0)),
    max: Math.max(0, number(values.get('maxWidth'), Number.POSITIVE_INFINITY)),
  };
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
    translate: 0,
    radius: 0,
    letterSpacing: 0,
    trimStart: 0,
    trimEnd: 1,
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
 * The window of a pack that follows the play, for the frame in `scope`: cut from the list of
 * leaderboard rows the host put there, at the time of the frame. Null for a pack that does not
 * follow, and without the rows or with an option that is not a usable value.
 */
function frameOfFollow(program: PackProgram, scope: EvalScope): FollowFrame | null {
  if (program.follow === null) return null;
  const rows = scope.values.get('leaderboard.rows');
  const options = followOptions(program.follow, scope);
  if (!Array.isArray(rows) || options === null) return null;
  return followFrame(options, rows as readonly Item[], scope.play, glideTimeOf(scope));
}

/**
 * The frame of `program` in `scope`: the resolved nodes of its `root`, in the order they are
 * drawn. `scope.box` is the size of the pack's box; `root` supplies the text defaults.
 */
export function evaluateFrame(
  program: PackProgram,
  scope: EvalScope & {
    item: Item | null;
    index: number;
    count: number;
    event: Item | null;
  },
  measurer: TextMeasurer,
  root: RootStyle,
): FrameNode[] {
  const builder = new FrameBuilder(program, scope, measurer);
  scope.follow = frameOfFollow(program, scope);
  const nodes = builder.nodes(program.root, {
    width: scope.box.width,
    height: scope.box.height,
    inherited: {
      ...root,
      ownColour: root.colour,
      gradient: null,
      italic: false,
      letterSpacing: 0,
    },
  });
  builder.countWork();
  return nodes;
}
