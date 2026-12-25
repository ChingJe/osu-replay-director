/**
 * What the outline and shadow rows of the Inspector know of a style: the groups its letters fall
 * into, read from the pack (see `run/theme-outline.ts`), and the edges and shadows it is drawn
 * with, from its frames.
 */

import type { OptionValues } from '../styles/option-schema.ts';
import type { StyleDefinition } from '../styles/registry.ts';
import { OUTLINE_GROUPS, groupOutline } from '../theme/theme.ts';
import type { ComponentTheme, OutlineGroup } from '../theme/theme.ts';
import type { ParamValue } from './evaluate.ts';
import { ExpressionError, parseExpression } from './expression.ts';
import type { Expr } from './expression.ts';
import { drawnFrames, drawnTexts } from './letter-frames.ts';
import type { DrawnText } from './letter-frames.ts';
import type { FrameNode } from './run/frame-types.ts';
import { isEdge } from './run/theme-outline.ts';
import type { Colour } from './run/values.ts';
import { manifestOf, matchParts, matched, paramEvaluator, picked } from './theme-reads.ts';
import type { StyleNode, StylePackManifest } from './types.ts';

/** An edge as a row shows it. */
export interface Edge {
  /** The width as a share of the letter height, in whole hundredths. */
  readonly share: number;
  /** `#rrggbb` in lower case. */
  readonly colour: string;
}

/** The edge of the largest letters that have one: of all, and of each group. */
export interface Edges {
  readonly all: Edge | null;
  readonly groups: Readonly<Partial<Record<OutlineGroup, Edge>>>;
}

export interface LetterFacts {
  /** The groups some letters of the style fall into. */
  readonly groups: ReadonlySet<OutlineGroup>;
  /** The edges the style draws itself. */
  readonly own: Edges;
  /**
   * The edge of each group once a width is set and no colour, texts on a chip or a plate of the
   * style's left out; none while the theme sets no width.
   */
  readonly drawn: Edges['groups'];
  /**
   * The strength, 0–1 in whole hundredths, of the shadow the style draws itself under the largest
   * letters that have one; 0 where none has.
   */
  readonly shadow: number;
  /** Some shape of the style is the edge under a line or a mark (`outlineEdge`). */
  readonly lineEdges?: true;
  /**
   * The colour (`#rrggbb`) of the edges the style draws under its lines without a width, where it
   * draws no letters.
   */
  readonly lineColour?: string;
}

const NO_EDGES: Edges = { all: null, groups: {} };

export const NO_LETTER_FACTS: LetterFacts = {
  groups: new Set(),
  own: NO_EDGES,
  drawn: {},
  shadow: 0,
};

const WIDEST_SHARE = 12;

const hex = ({ r, g, b }: Colour): string =>
  `#${[r, g, b].map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')}`;

function edgeOf({ size, outline }: DrawnText): Edge {
  const percent = Math.round((100 * outline!.width) / size);
  return {
    share: Math.min(WIDEST_SHARE, Math.max(1, percent)) / 100,
    colour: hex(outline!.colour),
  };
}

/** The edge of the largest of the letters of `texts` that have one; null when none has. */
function widest(texts: readonly DrawnText[]): Edge | null {
  let found: DrawnText | null = null;
  for (const text of texts) {
    if (text.outline === null || text.outline.width <= 0) continue;
    if (found === null || text.size > found.size) found = text;
  }
  return found === null ? null : edgeOf(found);
}

function edgesOf(texts: readonly DrawnText[]): Edges {
  const groups: Partial<Record<OutlineGroup, Edge>> = {};
  for (const group of OUTLINE_GROUPS) {
    const edge = widest(texts.filter((text) => text.group === group));
    if (edge !== null) groups[group] = edge;
  }
  return { all: widest(texts), groups };
}

/** The shadow `text` casts: a second print a style writes as its shadow is none. */
export function castShadow({ printed, shadow }: DrawnText): DrawnText['shadow'] {
  return printed && shadow?.themed !== true ? null : shadow;
}

function shadowStrength(texts: readonly DrawnText[]): number {
  let found: DrawnText | null = null;
  for (const text of texts) {
    const shadow = castShadow(text);
    if (shadow === null || shadow.colour.a <= 0) continue;
    if (found === null || text.size > found.size) found = text;
  }
  return found === null ? 0 : Math.round(100 * found.shadow!.colour.a) / 100;
}

/** `theme` without what it sets of the outline and the shadow: what a style draws itself. */
function withoutLetterSettings(theme: Readonly<ComponentTheme>): ComponentTheme {
  const { shadow, letterSpacing, uppercaseLabels } = theme.text;
  return { ...theme, text: { shadow, letterSpacing, uppercaseLabels } };
}

/** Any width above 0: the colour of an edge does not depend on which. */
const SOME_WIDTH = 0.08;

/** The facts of letters of `groups`, drawn by `draw` under a theme made from `theme`. */
export function letterFacts(
  groups: ReadonlySet<OutlineGroup>,
  theme: Readonly<ComponentTheme>,
  draw: (theme: Readonly<ComponentTheme>) => readonly DrawnText[],
): LetterFacts {
  const bare = withoutLetterSettings(theme);
  const texts = draw(bare);
  const [own, shadow] = [edgesOf(texts), shadowStrength(texts)];
  const widths = OUTLINE_GROUPS.map((group) => groupOutline(theme, group).width);
  if (widths.every((width) => width === undefined)) return { groups, own, drawn: {}, shadow };
  const wide = { ...bare, text: { ...bare.text, outline: SOME_WIDTH } };
  const drawn = edgesOf(draw(wide).filter((text) => !text.kept)).groups;
  return { groups, own, drawn, shadow };
}

/** A colour a text may have: a role of the theme, plain white (which a tint colours), or another. */
type Tone = 'text' | 'accent' | 'muted' | 'white' | 'other';

interface Reading {
  readonly vars: Readonly<Record<string, string>>;
  readonly params: Readonly<Record<string, ParamValue>>;
  /** What an expression comes to from the parameters alone; undefined where it needs the play. */
  readonly value: (expr: Expr) => ParamValue | undefined;
  readonly groups: Set<OutlineGroup>;
}

function parsed(value: unknown): Expr | null {
  if (typeof value !== 'string') return null;
  try {
    return parseExpression(value);
  } catch (error) {
    if (error instanceof ExpressionError) return null;
    throw error;
  }
}

const isWhiteText = (text: string): boolean => /^#(fff|ffffff)(ff|f)?$/i.test(text);

/** The tone of the fixed colour `text` (`#rgb`, `#rrggbb`, with or without opacity). */
const fixed = (text: string): Tone => (isWhiteText(text) ? 'white' : 'other');

function ofName(name: string): Tone {
  if (name === 'theme.accent') return 'accent';
  if (name === 'theme.text') return 'text';
  if (name === 'theme.muted' || name === 'theme.soft' || name === 'theme.faint') return 'muted';
  return 'other';
}

function mixed(a: Tone, b: Tone): Tone {
  if (a === b) return a;
  const both = [a, b];
  return both.includes('text') && both.includes('muted') ? 'muted' : 'other';
}

const union = <T>(...sets: readonly ReadonlySet<T>[]): Set<T> =>
  new Set(sets.flatMap((set) => [...set]));

/** The expressions a `match` or `pick` may come to; null for any other call. */
function branches(reading: Reading, expr: Extract<Expr, { kind: 'call' }>): readonly Expr[] | null {
  const { args } = expr;
  if (expr.name === 'match') {
    const { subject, keys, results, otherwise } = matchParts(args);
    return matched(reading.value, subject, keys, results, otherwise);
  }
  return expr.name === 'pick' ? picked(reading.value, args[0]!, args.slice(1)) : null;
}

/** The tones `expr` may give a text; empty where it gives no colour. */
function tonesOf(reading: Reading, expr: Expr, seen = new Set<string>()): Set<Tone> {
  const of = (part: Expr): Set<Tone> => tonesOf(reading, part, seen);
  switch (expr.kind) {
    case 'null':
      return new Set();
    case 'colour':
      return new Set([fixed(expr.value)]);
    case 'name':
      return new Set([ofName(expr.name)]);
    case 'var': {
      if (Object.hasOwn(reading.params, expr.name)) {
        const value = reading.params[expr.name];
        if (value === 'text' || value === 'accent' || value === 'muted') return new Set([value]);
        if (typeof value !== 'string') return new Set();
        return new Set([value.startsWith('#') ? fixed(value) : 'other']);
      }
      const source = Object.hasOwn(reading.vars, expr.name)
        ? parsed(reading.vars[expr.name])
        : null;
      if (source === null || seen.has(expr.name)) return new Set(['other']);
      return tonesOf(reading, source, new Set([...seen, expr.name]));
    }
    case 'cond': {
      const test = reading.value(expr.test);
      if (test === undefined) return union(of(expr.then), of(expr.otherwise));
      return of(test === true ? expr.then : expr.otherwise);
    }
    case 'binary':
      return union(of(expr.left), of(expr.right));
    case 'call': {
      const chosen = branches(reading, expr);
      if (chosen !== null) return union(new Set<Tone>(), ...chosen.map(of));
      if (expr.name === 'alpha') return of(expr.args[0]!);
      if (expr.name !== 'mix') return new Set(['other']);
      const share = reading.value(expr.args[2]!);
      if (share === 0 || share === 1) return of(expr.args[share]!);
      const second = [...of(expr.args[1]!)];
      return new Set([...of(expr.args[0]!)].flatMap((a) => second.map((b) => mixed(a, b))));
    }
    default:
      return new Set(['other']);
  }
}

/** The tones of a colour property; `inherited` where it is not written or may give none. */
function written(
  reading: Reading,
  value: unknown,
  inherited: ReadonlySet<Tone>,
): ReadonlySet<Tone> {
  const expr = parsed(value);
  if (expr === null) return inherited;
  const tones = tonesOf(reading, expr);
  const mayBeNone =
    tones.size === 0 || (expr.kind === 'cond' && [expr.then, expr.otherwise].some(isNull));
  return mayBeNone ? union(tones, inherited) : tones;
}

const isNull = (expr: Expr): boolean => expr.kind === 'null';

const groupOfTone = (tone: Tone): OutlineGroup =>
  tone === 'white' || tone === 'other' ? 'others' : tone;

/** Adds the groups of a text of the colours `colours` under the tint `tint` (see `groupOf`). */
function addGroups(reading: Reading, colours: ReadonlySet<Tone>, tint: unknown): void {
  const expr = parsed(tint);
  const tints = expr === null ? new Set<Tone>() : tonesOf(reading, expr);
  for (const colour of colours) {
    if (tints.size === 0) reading.groups.add(groupOfTone(colour));
    for (const over of tints) {
      if (over === 'white') reading.groups.add(groupOfTone(colour));
      else reading.groups.add(colour === 'white' ? groupOfTone(over) : 'others');
    }
  }
}

const isTrue = (reading: Reading, value: unknown): boolean | undefined => {
  if (typeof value === 'boolean') return value;
  const expr = parsed(value);
  if (expr === null) return undefined;
  const known = reading.value(expr);
  return known === undefined ? undefined : known === true;
};

/** Whether the text stands on a plate that can be seen, where the theme's outline is left off. */
function onSeenPlate(node: StyleNode): boolean {
  const { fill, stroke } = (node.plate ?? {}) as { fill?: unknown; stroke?: unknown };
  if (stroke !== undefined) return true;
  const expr = parsed(fill);
  if (expr === null) return false;
  if (expr.kind === 'name') return expr.name.startsWith('theme.');
  return expr.kind === 'colour';
}

/** A text on a chip or a plate keeps its edge but for a width of 0: it counts where it has one. */
function readText(reading: Reading, node: StyleNode, tones: ReadonlySet<Tone>): void {
  const kept = isTrue(reading, node.onChip) === true || onSeenPlate(node);
  if (!kept || node.outline !== undefined) addGroups(reading, tones, node.tint);
}

function walk(reading: Reading, nodes: readonly StyleNode[], parent: ReadonlySet<Tone>): void {
  for (const node of nodes) {
    if (isTrue(reading, node.visible) === false) continue;
    const gradient = typeof node.colour === 'string' && /-gradient\(/.test(node.colour);
    const tones: ReadonlySet<Tone> = gradient
      ? new Set(['other'])
      : written(reading, node.colour, parent);
    if (node.type === 'text') readText(reading, node, tones);
    if (node.children !== undefined) walk(reading, node.children as StyleNode[], tones);
    if (node.item !== undefined) walk(reading, [node.item as StyleNode], tones);
  }
}

/** The groups some letters of `manifest` fall into with the parameter values `params`. */
function groupsOf(
  manifest: Readonly<StylePackManifest>,
  params: Readonly<Record<string, ParamValue>>,
): ReadonlySet<OutlineGroup> {
  const vars = manifest.vars ?? {};
  const value = paramEvaluator(params, (name) =>
    Object.hasOwn(vars, name) ? (parsed(vars[name]) ?? undefined) : undefined,
  );
  const reading: Reading = { vars, params, value, groups: new Set() };
  walk(reading, manifest.root, new Set(['text']));
  return reading.groups;
}

const someNode = (nodes: readonly StyleNode[], has: (node: StyleNode) => boolean): boolean =>
  nodes.some(
    (node) =>
      has(node) ||
      someNode((node.children ?? []) as StyleNode[], has) ||
      (node.item !== undefined && someNode([node.item as StyleNode], has)),
  );

const someText = (nodes: readonly StyleNode[], has: (text: StyleNode) => boolean): boolean =>
  someNode(nodes, (node) => node.type === 'text' && has(node));

/** An edge the style draws without a width of the user's. */
const ownEdge = (node: StyleNode): boolean => {
  const auto = (node.outlineEdge as { auto?: unknown } | undefined)?.auto;
  return auto !== undefined && auto !== false;
};

/**
 * Whether some text or line of `style` can have an edge of the style's own, in any state of the
 * play.
 */
export function canOutline(style: StyleDefinition): boolean {
  const manifest = manifestOf(style);
  return (
    manifest !== undefined &&
    (someText(manifest.root, (text) => text.outline !== undefined) ||
      someNode(manifest.root, ownEdge))
  );
}

/** The same of a shadow. */
export function canShadow(style: StyleDefinition): boolean {
  const manifest = manifestOf(style);
  return (
    manifest !== undefined &&
    someText(manifest.root, (text) => text.shadow !== undefined && text.shadowIsPrint !== true)
  );
}

/** How many answers are kept for one style before they start over. */
const REMEMBERED = 32;

const ANSWERS = new WeakMap<StyleDefinition, Map<string, unknown>>();

/** The answer of `make`, remembered for `style` under `key`. */
function remembered<T>(style: StyleDefinition, key: string, make: () => T): T {
  let answers = ANSWERS.get(style);
  if (answers === undefined) {
    answers = new Map();
    ANSWERS.set(style, answers);
  }
  let answer = answers.get(key) as T | undefined;
  if (answer === undefined) {
    answer = make();
    if (answers.size >= REMEMBERED) answers.clear();
    answers.set(key, answer);
  }
  return answer;
}

/** The texts `style` draws with `options` under `theme`; none for a style that is no style pack. */
export function styleTexts(
  style: StyleDefinition,
  options: OptionValues,
  theme: Readonly<ComponentTheme>,
): readonly DrawnText[] {
  const manifest = manifestOf(style);
  if (manifest === undefined) return [];
  return remembered(style, JSON.stringify([options, theme]), () =>
    drawnTexts(manifest, options, theme),
  );
}

/** The colour of the first edge in `nodes`, of its first stop where it is a gradient. */
function edgeColourIn(nodes: readonly FrameNode[]): string | null {
  for (const node of nodes) {
    if (node.type === 'group') {
      const inside = edgeColourIn(node.children);
      if (inside !== null) return inside;
    } else if (isEdge(node) && node.type !== 'text' && 'fill' in node) {
      const paint = node.fill ?? node.stroke?.colour ?? null;
      if (paint !== null) return hex(paint.kind === 'colour' ? paint : paint.stops[0]!.colour);
    }
  }
  return null;
}

/** The colour of the edges `style` draws by itself where it draws no letters; null where none. */
function linesAlone(
  style: StyleDefinition,
  options: OptionValues,
  theme: Readonly<ComponentTheme>,
): string | null {
  const bare = withoutLetterSettings(theme);
  const manifest = manifestOf(style)!;
  if (styleTexts(style, options, bare).length > 0) return null;
  return remembered(style, `lines ${JSON.stringify([options, bare])}`, () => {
    for (const frame of drawnFrames(manifest, options, bare)) {
      const colour = edgeColourIn(frame);
      if (colour !== null) return colour;
    }
    return null;
  });
}

/**
 * The facts of `style` with the option values `options` under `theme`; a style that is no style
 * pack has no letters here.
 */
export function letterFactsOf(
  style: StyleDefinition,
  options: OptionValues,
  theme: Readonly<ComponentTheme>,
): LetterFacts {
  const manifest = manifestOf(style);
  if (manifest === undefined) return NO_LETTER_FACTS;
  const params: Record<string, ParamValue> = {};
  for (const spec of style.options) {
    const own = options[spec.key];
    params[spec.key] = (own === undefined ? spec.default : own) as ParamValue;
  }
  const groups = remembered(style, `groups ${JSON.stringify(params)}`, () =>
    groupsOf(manifest, params),
  );
  const facts = letterFacts(groups, theme, (under) => styleTexts(style, options, under));
  const edged = remembered(style, 'line edges', () =>
    someNode(manifest.root, (node) => node.outlineEdge !== undefined),
  );
  if (!edged) return facts;
  const lineColour = linesAlone(style, options, theme);
  return { ...facts, lineEdges: true, ...(lineColour === null ? {} : { lineColour }) };
}
