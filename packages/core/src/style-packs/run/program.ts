/**
 * Compiles a validated style pack into a {@link PackProgram}: every expression of its nodes,
 * variables and keyframes turned into a closure once, so that drawing a frame only calls them
 * (see `frame.ts`). The program also lists the values of the play the pack reads, so that the
 * renderer works out only those.
 */

import { FONT_IDS } from '../../theme/theme.ts';
import { VALUES } from '../catalogue-values.ts';
import { FOLLOW_LIST } from '../follow-names.ts';
import { listSource } from '../check-lists.ts';
import type { ExprScope } from '../check-scope.ts';
import { parseExpression, parseTemplate } from '../expression.ts';
import type { Expr } from '../expression.ts';
import { PARAMETER_REFERENCE, PARAMETRIC_KEYWORDS } from '../keyword-parameters.ts';
import { SHARE_PROPERTIES, isShare } from '../properties.ts';
import { sidedName } from '../sided-names.ts';
import type { StyleNode, StylePackManifest } from '../types.ts';
import { compileEasing, compileExpression, polygonReads } from './compile.ts';
import type { Easing } from './easing.ts';
import type { EvalScope, Evaluator } from './scope.ts';

/** A compiled property: the value it has in a scope. Compound ones give arrays or objects. */
export type Raw = unknown;
export type PropEvaluator = (scope: EvalScope) => Raw;

/** A whole geometry value written as a share of the parent's box (`"50%"`). */
export interface Share {
  readonly share: number;
}

/** A letter spacing written in ems. */
export interface Em {
  readonly em: number;
}

export interface CompiledAnimation {
  readonly keyframes: string;
  /** The event that starts it; null with `condition`. */
  readonly on: string | null;
  readonly condition: Evaluator | null;
  readonly duration: Evaluator;
  readonly delay: Evaluator | null;
  readonly easing: (scope: EvalScope) => Easing;
  /** `Infinity` for `"infinite"`. */
  readonly iterations: number;
}

export interface CompiledNode {
  readonly type: StyleNode['type'];
  readonly id: string | null;
  /** The node's properties that are written, by name. */
  readonly props: ReadonlyMap<string, PropEvaluator>;
  /**
   * Whether the node's x, y, width or height is written as a share of its parent's box (`"50%"`):
   * a group that fits itself to its children leaves such a node for after it knows its box.
   */
  readonly percent: boolean;
  readonly children: readonly CompiledNode[];
  readonly animations: readonly CompiledAnimation[];
  /** `text`: literal parts and expressions. */
  readonly template: readonly (string | Evaluator)[] | null;
  /** `group`: the layout of the children. */
  readonly layout: {
    readonly direction: 'row' | 'column';
    readonly gap: number;
    readonly align: 'start' | 'center' | 'end';
  } | null;
  /** `text`: the node it ends before (its id) and the gap kept before it; null without one. */
  readonly endBefore: { readonly node: string; readonly gap: Evaluator } | null;
  /**
   * The texts under this node that end before a node that is also under it (the lowest node that
   * holds both takes them): their room is worked out from the node as drawn, so the node is drawn
   * once to know it and again with the room (see `end-before.ts`).
   */
  readonly limits: readonly CompiledNode[];
  /** `text` with `endBefore`: the gap of the row layout it stands in (the texts after it keep their place); null outside a row. */
  readonly rowGap: number | null;
  /** `repeat`. */
  readonly repeat: {
    /** The list the items are of; null with `count`. */
    readonly each: Evaluator | null;
    readonly count: Evaluator | null;
    readonly max: number;
    readonly item: CompiledNode;
    /** The items' identity and how they glide to a new place; null when they do not move. */
    readonly move: {
      /** The list value whose record of changes the places are worked out from. */
      readonly list: string;
      readonly key: Evaluator;
      readonly duration: Evaluator;
      readonly easing: (scope: EvalScope) => Easing;
    } | null;
  } | null;
  /** `polygon`. */
  readonly points: {
    readonly fixed: readonly (readonly [Evaluator, Evaluator])[] | null;
    readonly each: Evaluator | null;
    readonly pointX: Evaluator | null;
    readonly pointY: Evaluator | null;
    /** Points further right than this are cut off; null keeps them all. */
    readonly untilX: Evaluator | null;
    /** Whether each point after the first is reached by a run across and then a rise or fall. */
    readonly stepped: boolean;
    /** Points put before and after the list's own, which may read its first and last point. */
    readonly before: readonly (readonly [Evaluator, Evaluator])[];
    readonly after: readonly (readonly [Evaluator, Evaluator])[];
    /**
     * What the points read of the frame besides the list: they stay the same while the list and
     * these do. Null when they have to be worked out in every frame.
     */
    readonly reads: readonly Evaluator[] | null;
  } | null;
  /** The node is the edge under a line or a mark: see `outlineEdge` in `theme-outline.ts`. */
  readonly edge: { readonly ink: PropEvaluator | null; readonly auto: PropEvaluator | null } | null;
}

/** The stops of one animated property across a keyframe set, by offset 0–1. */
export interface PropertyStops {
  readonly property: string;
  readonly stops: readonly { readonly offset: number; readonly evaluate: PropEvaluator }[];
}

/**
 * The options of a pack's `follow`, each a closure of the parameters alone: the window's rows,
 * where the play's row stands, how long a change takes and how it stretches (see `follow.ts`).
 */
export interface CompiledFollow {
  readonly rows: Evaluator;
  readonly anchor: Evaluator;
  readonly duration: Evaluator;
  readonly places: Evaluator | null;
  readonly stretch: Evaluator | null;
}

export interface PackProgram {
  readonly manifest: StylePackManifest;
  readonly root: readonly CompiledNode[];
  readonly vars: ReadonlyMap<string, Evaluator>;
  readonly keyframes: ReadonlyMap<string, readonly PropertyStops[]>;
  /** Every value of the play the pack reads, by name. */
  readonly values: readonly string[];
  /** Whether the theme's text outline is drawn on the pack's texts. */
  readonly outlined: boolean;
  /** Whether it reads the play's history (events, `since`, `transition`, `failed`, `follow`). */
  readonly needsPlay: boolean;
  /** Whether it reads the cursor (`cursor.x`, `cursor.y`, `cursorSmooth`). */
  readonly readsCursor: boolean;
  /** The window of a leaderboard that follows the play; null for a pack without `follow`. */
  readonly follow: CompiledFollow | null;
}

type Kind = 'number' | 'geometry' | 'colour' | 'boolean' | 'font' | 'image' | 'spacing';

/** The kind of each property whose value is a single literal or expression. */
const KIND: Readonly<Record<string, Kind>> = Object.freeze(
  Object.assign(Object.create(null) as Record<string, Kind>, {
    x: 'geometry',
    y: 'geometry',
    width: 'geometry',
    height: 'geometry',
    opacity: 'number',
    rotate: 'number',
    size: 'number',
    weight: 'number',
    italic: 'boolean',
    maxWidth: 'number',
    maxHeight: 'number',
    minWidth: 'number',
    fitWidth: 'number',
    optional: 'boolean',
    letterSpacing: 'spacing',
    fitSpacing: 'spacing',
    visible: 'boolean',
    clip: 'boolean',
    hug: 'boolean',
    centerX: 'boolean',
    centerY: 'boolean',
    uppercase: 'boolean',
    onChip: 'boolean',
    shadowIsPrint: 'boolean',
    tabular: 'boolean',
    wrap: 'boolean',
    strokePoints: 'boolean',
    colour: 'colour',
    tint: 'colour',
    fill: 'colour',
    font: 'font',
    src: 'image',
  }),
);

/** The properties that animate (their kind, for the keyframes). */
const COMPOUND: Readonly<Record<string, readonly string[]>> = Object.freeze(
  Object.assign(Object.create(null) as Record<string, readonly string[]>, {
    stroke: ['width', 'colour', 'cap', 'join', 'align'],
    shadow: ['x', 'y', 'blur', 'colour'],
    outline: ['width', 'colour'],
    glow: ['blur', 'colour', 'strength'],
    plate: ['fill', 'stroke', 'radius', 'padding', 'height', 'slant'],
  }),
);

/** The values that are read from the play's history rather than from the frame's state. */
const HISTORY_VALUES: ReadonlySet<string> = new Set([
  'failed',
  'failed.time',
  'count.sliderBreak',
  'k1.sinceDown',
  'k2.sinceDown',
  'k1.sinceUp',
  'k2.sinceUp',
]);

const CURSOR_VALUES: ReadonlySet<string> = new Set(['cursor.x', 'cursor.y']);

/** The ids of the nodes under a node, and the texts still waiting for the node they end before. */
interface Under {
  readonly ids: Set<string>;
  readonly waiting: CompiledNode[];
}

class Builder {
  readonly values = new Set<string>();
  usesPlay = false;
  readsCursor = false;
  readonly #manifest: StylePackManifest;
  readonly #fontIds: ReadonlySet<string>;
  readonly #assetIds: ReadonlySet<string>;
  /** What is under each node compiled so far (see `#links`). */
  readonly #under = new Map<CompiledNode, Under>();
  readonly #expressions = new Map<string, Evaluator>();

  constructor(manifest: StylePackManifest) {
    this.#manifest = manifest;
    this.#fontIds = new Set(Object.keys(manifest.fonts ?? {}));
    this.#assetIds = new Set(Object.keys(manifest.assets ?? {}));
  }

  /** A card of two plays reads a value of a play by its side: what the value needs, it needs. */
  #collectSide(name: string): void {
    const sided = sidedName(name);
    if (sided !== null && VALUES[sided.name] !== undefined) this.values.add(sided.name);
  }

  #collect(expr: Expr): void {
    switch (expr.kind) {
      case 'name':
        if (VALUES[expr.name] !== undefined) this.values.add(expr.name);
        else this.#collectSide(expr.name);
        if (HISTORY_VALUES.has(expr.name)) this.usesPlay = true;
        if (CURSOR_VALUES.has(expr.name)) this.readsCursor = true;
        return;
      case 'unary':
        this.#collect(expr.arg);
        return;
      case 'binary':
        this.#collect(expr.left);
        this.#collect(expr.right);
        return;
      case 'cond':
        this.#collect(expr.test);
        this.#collect(expr.then);
        this.#collect(expr.otherwise);
        return;
      case 'call':
        if (expr.name === 'since' || expr.name === 'transition') this.usesPlay = true;
        if (expr.name === 'cursorSmooth') this.readsCursor = true;
        for (const arg of expr.args) this.#collect(arg);
        return;
      default:
        return;
    }
  }

  expression(source: string): Evaluator {
    const known = this.#expressions.get(source);
    if (known !== undefined) return known;
    const expr = parseExpression(source);
    this.#collect(expr);
    const compiled = compileExpression(expr);
    this.#expressions.set(source, compiled);
    return compiled;
  }

  /** Compiles a property written as a literal or an expression, of kind `kind`. */
  raw(source: unknown, kind: Kind): PropEvaluator {
    if (Array.isArray(source)) {
      const entries = source.map((entry) => this.raw(entry, kind));
      return (scope) => entries.map((entry) => entry(scope));
    }
    if (typeof source === 'number' || typeof source === 'boolean') return () => source;
    if (typeof source !== 'string') return () => null;
    if (kind === 'geometry' && isShare(source)) {
      const share: Share = { share: Number.parseFloat(source) / 100 };
      return () => share;
    }
    if (kind === 'font' && (FONT_IDS as readonly string[]).includes(source)) return () => source;
    if (kind === 'font' && this.#fontIds.has(source)) return () => source;
    if (kind === 'image' && this.#assetIds.has(source)) {
      const ref = { kind: 'image', source: 'pack', id: source } as const;
      return () => ref;
    }
    if (kind === 'spacing') {
      const expr = parseExpression(source);
      if (expr.kind === 'num' && expr.unit === 'em') {
        const em: Em = { em: expr.value };
        return () => em;
      }
    }
    return this.expression(source);
  }

  /**
   * A keyword is written as it is, or as `var(--key)` of an enum parameter (already checked to
   * offer keywords only).
   */
  keyword(source: unknown): PropEvaluator {
    return typeof source === 'string' && PARAMETER_REFERENCE.test(source)
      ? this.expression(source)
      : () => source as Raw;
  }

  /** A compound property (`stroke`, `shadow`): its fields compiled by name. */
  compound(source: unknown, name: string): PropEvaluator {
    const fields = COMPOUND[name]!;
    const object = (source ?? {}) as Record<string, unknown>;
    const compiled = fields
      .filter((field) => Object.hasOwn(object, field))
      .map(
        (field) =>
          [
            field,
            field === 'stroke' && name === 'plate'
              ? this.compound(object[field], 'stroke')
              : PARAMETRIC_KEYWORDS.includes(field)
                ? this.keyword(object[field])
                : this.raw(object[field], field === 'colour' ? 'colour' : 'number'),
          ] as const,
      );
    return (scope) => {
      const result: Record<string, Raw> = {};
      for (const [field, evaluate] of compiled) result[field] = evaluate(scope);
      return result;
    };
  }

  /** A property of any kind, by its name. */
  property(name: string, source: unknown): PropEvaluator {
    if (name === 'origin') return this.raw(source, 'geometry');
    if (name === 'scale' || name === 'radius' || name === 'translate') {
      return this.raw(source, 'number');
    }
    if (
      name === 'stroke' ||
      name === 'shadow' ||
      name === 'outline' ||
      name === 'glow' ||
      name === 'plate'
    ) {
      return this.compound(source, name);
    }
    if (PARAMETRIC_KEYWORDS.includes(name)) return this.keyword(source);
    return this.raw(source, KIND[name] ?? 'number');
  }

  /** `rowGap`: the gap of the row layout the node stands in, null outside one. */
  node(source: StyleNode, rowGap: number | null = null): CompiledNode {
    const props = new Map<string, PropEvaluator>();
    const skip = new Set([
      'type',
      'id',
      'children',
      'animations',
      'text',
      'layout',
      'each',
      'count',
      'max',
      'item',
      'key',
      'move',
      'endBefore',
      'points',
      'pointX',
      'pointY',
      'untilX',
      'stepped',
      'before',
      'after',
      'close',
      'outlineEdge',
    ]);
    for (const [name, value] of Object.entries(source)) {
      if (!skip.has(name)) props.set(name, this.property(name, value));
    }
    if (source.type === 'polygon') {
      props.set('close', () => (source.close === undefined ? 'path' : source.close));
    }
    const layout = source.layout as
      { direction: 'row' | 'column'; gap?: number; align?: 'start' | 'center' | 'end' } | undefined;
    const inRow = layout?.direction === 'row' ? (layout.gap ?? 0) : null;
    const children = Array.isArray(source.children)
      ? (source.children as StyleNode[]).map((child) => this.node(child, inRow))
      : [];
    const repeat = source.type === 'repeat' ? this.#repeat(source, inRow) : null;
    const endBefore = this.#endBefore(source);
    const links = this.#links(repeat === null ? children : [repeat.item]);
    const compiled: CompiledNode = {
      type: source.type,
      id: typeof source.id === 'string' ? source.id : null,
      props,
      percent: SHARE_PROPERTIES.some((name) => isShare(source[name])),
      children,
      animations: this.#animations(source.animations),
      template: source.type === 'text' ? this.#template(String(source.text)) : null,
      endBefore,
      limits: links.limits,
      rowGap: endBefore === null ? null : rowGap,
      layout:
        layout === undefined
          ? null
          : { direction: layout.direction, gap: layout.gap ?? 0, align: layout.align ?? 'start' },
      repeat,
      points: source.type === 'polygon' ? this.#points(source) : null,
      edge: this.#edge(source.outlineEdge),
    };
    // What a parent sees of this node: its id, and the text that waits for a node if it is one.
    if (compiled.id !== null) links.under.ids.add(compiled.id);
    if (endBefore !== null) links.under.waiting.push(compiled);
    this.#under.set(compiled, links.under);
    return compiled;
  }

  /**
   * What is under the nodes `held`: the texts with an `endBefore` that name a node under the same
   * node are its `limits` (the lowest node that holds both takes them); the others wait for a
   * node above.
   */
  #links(held: readonly CompiledNode[]): {
    readonly limits: readonly CompiledNode[];
    readonly under: Under;
  } {
    const ids = new Set<string>();
    const waiting: CompiledNode[] = [];
    for (const child of held) {
      const found = this.#under.get(child)!;
      for (const id of found.ids) ids.add(id);
      waiting.push(...found.waiting);
    }
    return {
      limits: waiting.filter((text) => ids.has(text.endBefore!.node)),
      under: { ids, waiting: waiting.filter((text) => !ids.has(text.endBefore!.node)) },
    };
  }

  #edge(source: unknown): CompiledNode['edge'] {
    if (source === undefined) return null;
    const { ink, auto } = source as { ink?: unknown; auto?: unknown };
    return {
      ink: ink === undefined ? null : this.raw(ink, 'colour'),
      auto: auto === undefined ? null : this.raw(auto, 'boolean'),
    };
  }

  #endBefore(source: StyleNode): CompiledNode['endBefore'] {
    const written = source.endBefore as { node: string; gap?: string | number } | undefined;
    if (written === undefined || source.type !== 'text') return null;
    return { node: written.node, gap: this.#evaluator(written.gap ?? 0) };
  }

  #template(source: string): (string | Evaluator)[] {
    return parseTemplate(source).map((part) => {
      if ('literal' in part) return part.literal;
      this.#collect(part.expr);
      return compileExpression(part.expr);
    });
  }

  #repeat(source: StyleNode, rowGap: number | null): NonNullable<CompiledNode['repeat']> {
    return {
      each: typeof source.each === 'string' ? this.expression(source.each) : null,
      count:
        typeof source.count === 'string' || typeof source.count === 'number'
          ? this.#evaluator(source.count)
          : null,
      max: source.max as number,
      item: this.node(source.item as StyleNode, rowGap),
      move: this.#move(source),
    };
  }

  #move(source: StyleNode): NonNullable<CompiledNode['repeat']>['move'] {
    const move = source.move as { duration: string | number; easing?: string } | undefined;
    if (move === undefined || typeof source.key !== 'string' || typeof source.each !== 'string') {
      return null;
    }
    // The places of the items are read from the record of the list's changes.
    this.usesPlay = true;
    return {
      list: this.#listOf(source.each),
      key: this.expression(source.key),
      duration: this.#evaluator(move.duration),
      easing: compileEasing(parseExpression(move.easing ?? 'ease')),
    };
  }

  /** The list value the expression `each` comes from (the checker has fixed that it is one). */
  #listOf(each: string): string {
    const scope: ExprScope = {
      elementType: this.#manifest.type,
      params: new Map((this.#manifest.params ?? []).map((param) => [param.key, 'null'])),
      variable: () => 'null',
      variableList: (name) => {
        const source = this.#manifest.vars?.[name];
        return source === undefined ? null : listSource(parseExpression(source), scope);
      },
    };
    return listSource(parseExpression(each), scope) ?? '';
  }

  #evaluator(source: string | number): Evaluator {
    if (typeof source === 'number') return () => source;
    return this.expression(source);
  }

  /**
   * `follow`: its options as closures; the window is cut from the rows of the leaderboard and is
   * smoothed from the play's record, so the pack reads both.
   */
  follow(): CompiledFollow | null {
    const follow = this.#manifest.follow;
    if (follow === undefined) return null;
    this.values.add(FOLLOW_LIST);
    this.usesPlay = true;
    const optional = (source: string | number | undefined): Evaluator | null =>
      source === undefined ? null : this.#evaluator(source);
    return {
      rows: this.#evaluator(follow.rows),
      anchor: PARAMETER_REFERENCE.test(follow.anchor)
        ? this.expression(follow.anchor)
        : () => follow.anchor,
      duration: this.#evaluator(follow.duration),
      places: optional(follow.places),
      stretch: optional(follow.stretch),
    };
  }

  #pairs(source: unknown): readonly (readonly [Evaluator, Evaluator])[] {
    return ((source ?? []) as [string | number, string | number][]).map(
      ([x, y]) => [this.#evaluator(x), this.#evaluator(y)] as const,
    );
  }

  #points(source: StyleNode): NonNullable<CompiledNode['points']> {
    if (typeof source.each === 'string') {
      const ends = [
        ...((source.before ?? []) as unknown[]),
        ...((source.after ?? []) as unknown[]),
      ];
      const expressions = (parts: readonly unknown[]): Expr[] =>
        parts.filter((part) => typeof part === 'string').map((part) => parseExpression(part));
      const ofPoints = expressions([source.pointX, source.pointY]);
      return {
        reads: polygonReads({
          ofPoints,
          around: expressions([source.untilX, ...ends.flat()]),
        }),
        fixed: null,
        each: this.expression(source.each),
        pointX: this.#evaluator(source.pointX as string | number),
        pointY: this.#evaluator(source.pointY as string | number),
        untilX:
          source.untilX === undefined ? null : this.#evaluator(source.untilX as string | number),
        stepped: source.stepped === true,
        before: this.#pairs(source.before),
        after: this.#pairs(source.after),
      };
    }
    return {
      reads: null,
      fixed: this.#pairs(source.points),
      each: null,
      pointX: null,
      pointY: null,
      untilX: null,
      stepped: false,
      before: [],
      after: [],
    };
  }

  #animations(source: unknown): CompiledAnimation[] {
    if (!Array.isArray(source)) return [];
    return source.map((entry: Record<string, unknown>) => {
      if (typeof entry.on === 'string') this.usesPlay = true;
      const easing = typeof entry.easing === 'string' ? entry.easing : 'ease';
      const easingExpr = parseExpression(easing);
      return {
        keyframes: entry.keyframes as string,
        on: typeof entry.on === 'string' ? entry.on : null,
        condition: typeof entry.while === 'string' ? this.expression(entry.while) : null,
        duration: this.#evaluator(entry.duration as string | number),
        delay: entry.delay === undefined ? null : this.#evaluator(entry.delay as string | number),
        easing: compileEasing(easingExpr),
        iterations:
          entry.iterations === 'infinite'
            ? Number.POSITIVE_INFINITY
            : Number(entry.iterations ?? 1),
      };
    });
  }

  keyframes(source: StylePackManifest['keyframes']): Map<string, PropertyStops[]> {
    const result = new Map<string, PropertyStops[]>();
    for (const [name, frames] of Object.entries(source ?? {})) {
      const byProperty = new Map<string, { offset: number; evaluate: PropEvaluator }[]>();
      for (const [percent, properties] of Object.entries(frames)) {
        const offset = Number.parseFloat(percent) / 100;
        for (const [property, value] of Object.entries(properties)) {
          const stops = byProperty.get(property) ?? [];
          stops.push({ offset, evaluate: this.property(property, value) });
          byProperty.set(property, stops);
        }
      }
      result.set(
        name,
        [...byProperty].map(([property, stops]) => ({
          property,
          stops: stops.sort((a, b) => a.offset - b.offset),
        })),
      );
    }
    return result;
  }
}

/** Compiles a validated pack. */
export function compilePack(manifest: StylePackManifest): PackProgram {
  const builder = new Builder(manifest);
  const vars = new Map<string, Evaluator>();
  for (const [name, source] of Object.entries(manifest.vars ?? {})) {
    vars.set(name, builder.expression(source));
  }
  const follow = builder.follow();
  const root = manifest.root.map((node) => builder.node(node));
  return {
    manifest,
    // The thumbnail is a still of its own, which the theme's outline is not for.
    outlined: manifest.type !== 'thumbnail',
    root,
    vars,
    keyframes: builder.keyframes(manifest.keyframes),
    values: [...builder.values].sort(),
    needsPlay: builder.usesPlay,
    readsCursor: builder.readsCursor,
    follow,
  };
}
