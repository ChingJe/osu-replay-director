/**
 * Which items of a clip's component theme its style draws from, found in the style pack itself:
 * what decides which rows of the inspector's Theme section can be changed (a row the style does
 * not draw from changes nothing, so it is greyed). A style "draws from" an item when
 *
 * - an expression it can reach reads a name of the theme (`theme.text`, which is the item
 *   `Theme text`; `theme.surface` is the surface colour with its opacity, `theme.soft` both text
 *   colours…), or
 * - a text has no colour or no font of its own or of an ancestor, so that the renderer's default
 *   (`theme.text`, the body font) is what it is drawn in, or
 * - it reads an option that holds a role of the theme (a colour option set to `Theme muted`, a font
 *   option set to `body`).
 *
 * An expression that chooses on a parameter (`flag ? theme.text : '#f0f0f0'`, `match(mode, …)`,
 * `pick`) is followed down the branch the option values select, and only that one. Variables are
 * followed where they are used. Whatever depends on the play (a value of the element, an event) is
 * not known here, so both branches count.
 *
 * The pack is read once, into a plan of plain data ({@link ThemeReadPlan}); the answer for one set
 * of option values is worked out from it and remembered (see {@link themeItemsUsed}).
 */

import type { OptionSpec, OptionValues } from '../styles/option-schema.ts';
import type { StyleDefinition } from '../styles/registry.ts';
import type { ThemeItemId } from '../theme/theme-items.ts';
import { evaluateWith } from './evaluate.ts';
import type { Lookup, ParamValue } from './evaluate.ts';
import { ExpressionError, parseExpression, parseTemplate } from './expression.ts';
import type { Expr } from './expression.ts';
import type { StyleNode, StylePackManifest } from './types.ts';

/** What an expression reads of the theme, reduced to what the choice of a branch needs. */
type ThemeRead =
  | { readonly kind: 'name'; readonly name: string }
  | { readonly kind: 'var'; readonly name: string }
  | { readonly kind: 'all'; readonly of: readonly ThemeRead[] }
  | {
      readonly kind: 'cond';
      readonly test: Expr;
      readonly then: ThemeRead | null;
      readonly otherwise: ThemeRead | null;
    }
  | {
      readonly kind: 'match';
      readonly subject: Expr;
      readonly keys: readonly Expr[];
      readonly results: readonly (ThemeRead | null)[];
      readonly otherwise: ThemeRead | null;
    }
  | { readonly kind: 'pick'; readonly index: Expr; readonly of: readonly (ThemeRead | null)[] };

/** A style pack read for the items of the theme it draws from. */
export interface ThemeReadPlan {
  /** What its nodes read, each expression of them reduced. */
  readonly reads: readonly ThemeRead[];
  /** The variables of the pack: the expression (to work out) and what it reads. */
  readonly vars: Readonly<Record<string, { readonly expr: Expr; readonly read: ThemeRead | null }>>;
  /** Whether some text takes the default colour of the renderer (the theme's text colour). */
  readonly defaultColour: boolean;
  /** Whether some text takes the default font of the renderer (the theme's body font). */
  readonly defaultFont: boolean;
}

/** The items each name of the theme stands for (the names a pack reads, without `theme.`). */
const NAME_ITEMS: Readonly<Record<string, readonly ThemeItemId[]>> = Object.freeze({
  accent: ['accent'],
  text: ['text'],
  muted: ['muted'],
  soft: ['text', 'muted'],
  faint: ['muted'],
  surface: ['surface', 'surfaceAlpha'],
  surfaceSolid: ['surface'],
  surfaceAlpha: ['surfaceAlpha'],
  border: ['border', 'borderAlpha'],
  'judgement.great': ['judgement.great'],
  'judgement.ok': ['judgement.ok'],
  'judgement.meh': ['judgement.meh'],
  'judgement.miss': ['judgement.miss'],
  'edited.text': ['text'],
  'edited.muted': ['muted'],
  'edited.judgement.miss': ['judgement.miss'],
  plate: ['plate'],
  // `theme.shadow` is `text.shadow`, which no row writes: the Text shadow row replaces the shadow
  // of every text whatever a style reads.
  shadow: [],
  letterSpacing: ['letterSpacing'],
  uppercase: ['uppercaseLabels'],
  'card.plate': ['card.plate'],
  'card.radius': ['card.radius'],
  display: ['fonts.display'],
  body: ['fonts.body'],
  numbers: ['fonts.numbers'],
  displayFont: ['fonts.display'],
  bodyFont: ['fonts.body'],
  numbersFont: ['fonts.numbers'],
});

/** The items a colour or font option stands for while it holds the role `role`. */
const ROLE_ITEMS: Readonly<Record<string, readonly ThemeItemId[]>> = Object.freeze({
  accent: ['accent'],
  text: ['text'],
  muted: ['muted'],
  surface: ['surface', 'surfaceAlpha'],
  display: ['fonts.display'],
  body: ['fonts.body'],
  numbers: ['fonts.numbers'],
});

const THEME_PREFIX = 'theme.';

function reduceAll(parts: readonly (ThemeRead | null)[]): ThemeRead | null {
  const kept = parts.filter((part): part is ThemeRead => part !== null);
  return kept.length === 0 ? null : kept.length === 1 ? kept[0]! : { kind: 'all', of: kept };
}

/** What `expr` reads of the theme; null when it reads nothing of it and no variable. */
function reduce(expr: Expr): ThemeRead | null {
  switch (expr.kind) {
    case 'name':
      return expr.name.startsWith(THEME_PREFIX)
        ? { kind: 'name', name: expr.name.slice(THEME_PREFIX.length) }
        : null;
    case 'var':
      return { kind: 'var', name: expr.name };
    case 'unary':
      return reduce(expr.arg);
    case 'binary':
      return reduceAll([reduce(expr.left), reduce(expr.right)]);
    case 'cond': {
      const then = reduce(expr.then);
      const otherwise = reduce(expr.otherwise);
      const test = reduce(expr.test);
      const chosen =
        then === null && otherwise === null
          ? null
          : { kind: 'cond' as const, test: expr.test, then, otherwise };
      return reduceAll([test, chosen]);
    }
    case 'call':
      return reduceCall(expr);
    default:
      return null;
  }
}

function reduceCall(expr: Extract<Expr, { kind: 'call' }>): ThemeRead | null {
  const args = expr.args;
  if (expr.name === 'match' && args.length >= 2) {
    const parts = matchParts(args);
    const results = parts.results.map(reduce);
    const otherwise = reduce(parts.otherwise);
    const chosen =
      results.every((result) => result === null) && otherwise === null
        ? null
        : {
            kind: 'match' as const,
            subject: parts.subject,
            keys: parts.keys,
            results,
            otherwise,
          };
    return reduceAll([reduce(args[0]!), chosen]);
  }
  if (expr.name === 'pick' && args.length >= 2) {
    const of = args.slice(1).map(reduce);
    const chosen = of.every((read) => read === null)
      ? null
      : { kind: 'pick' as const, index: args[0]!, of };
    return reduceAll([reduce(args[0]!), chosen]);
  }
  return reduceAll(args.map(reduce));
}

/** The reads of a string a node holds, which is an expression or, with `template`, a text with `{…}` parts. */
function readsOf(text: string, template: boolean): ThemeRead | null {
  try {
    if (template) {
      return reduceAll(
        parseTemplate(text).map((part) => ('expr' in part ? reduce(part.expr) : null)),
      );
    }
    return reduce(parseExpression(text));
  } catch {
    // A string that is no expression (a keyword, a font's name…) reads nothing.
    return null;
  }
}

/** The reads of every string inside `value` (a property's value: a text, a list of them, an object of them). */
function readsOfValue(value: unknown, out: ThemeRead[]): void {
  if (typeof value === 'string') {
    const read = readsOf(value, false);
    if (read !== null) out.push(read);
  } else if (Array.isArray(value)) {
    for (const entry of value) readsOfValue(entry, out);
  } else if (typeof value === 'object' && value !== null) {
    for (const entry of Object.values(value)) readsOfValue(entry, out);
  }
}

/** The properties of a node that hold nodes. */
const CHILD_NODES = ['children'] as const;

interface Found {
  reads: ThemeRead[];
  defaultColour: boolean;
  defaultFont: boolean;
}

/**
 * Whether a colour the node writes may come out as none (the word `null` in a branch, a `pick`
 * with an index out of range): the renderer then paints with the colour the node inherits, or the theme's.
 */
function mayBeNull(colour: unknown): boolean {
  if (typeof colour !== 'string') return false;
  try {
    const has = (expr: Expr): boolean => {
      switch (expr.kind) {
        case 'null':
          return true;
        case 'cond':
          return has(expr.then) || has(expr.otherwise);
        case 'call':
          // `match` always has an `otherwise`; `pick` has none for an index out of range.
          return expr.name === 'pick' || expr.args.some(has);
        case 'unary':
          return has(expr.arg);
        case 'binary':
          return has(expr.left) || has(expr.right);
        default:
          return false;
      }
    };
    return has(parseExpression(colour));
  } catch {
    return false;
  }
}

/** Walks the nodes: what they read, and whether a text falls back on the renderer's colour or font. */
function walkNodes(
  nodes: readonly StyleNode[],
  hasColour: boolean,
  hasFont: boolean,
  found: Found,
): void {
  for (const node of nodes) {
    const colour = hasColour || (node.colour !== undefined && !mayBeNull(node.colour));
    const font = hasFont || node.font !== undefined;
    if (node.type === 'text') {
      if (!colour) found.defaultColour = true;
      if (!font) found.defaultFont = true;
    }
    for (const [name, value] of Object.entries(node)) {
      if (name === 'item') {
        walkNodes([value as StyleNode], colour, font, found);
      } else if ((CHILD_NODES as readonly string[]).includes(name)) {
        walkNodes(value as StyleNode[], colour, font, found);
      } else if (name === 'text' && node.type === 'text' && typeof value === 'string') {
        const read = readsOf(value, true);
        if (read !== null) found.reads.push(read);
      } else {
        readsOfValue(value, found.reads);
      }
    }
  }
}

/** What the pack `manifest` reads of the theme. */
function themeReadPlanOf(manifest: Readonly<StylePackManifest>): ThemeReadPlan {
  const found: Found = { reads: [], defaultColour: false, defaultFont: false };
  walkNodes(manifest.root, false, false, found);
  // Keyframes are authored by property: the values inside are expressions like the nodes' own.
  readsOfValue(manifest.keyframes, found.reads);
  const vars: Record<string, { expr: Expr; read: ThemeRead | null }> = {};
  for (const [name, source] of Object.entries(manifest.vars ?? {})) {
    try {
      const expr = parseExpression(source);
      vars[name] = { expr, read: reduce(expr) };
    } catch {
      // A variable that is not an expression is not read.
    }
  }
  return {
    reads: found.reads,
    vars,
    defaultColour: found.defaultColour,
    defaultFont: found.defaultFont,
  };
}

/** What following a plan with the parameter values `params` reached. */
interface Reached {
  /** The names of the theme read, without `theme.`. */
  readonly names: Set<string>;
  /** The parameters whose value is used. */
  readonly params: Set<string>;
}

/** A variable whose value needs the play, met while following an expression. */
class UnknownValue extends ExpressionError {}

/**
 * What an expression comes to from the parameter values `params` and the variables `varOf` alone;
 * undefined where it needs the play.
 */
export function paramEvaluator(
  params: Readonly<Record<string, ParamValue>>,
  varOf: (name: string) => Expr | undefined,
): (expr: Expr) => ParamValue | undefined {
  const known = new Map<string, ParamValue | undefined>();
  // The value of a name inside an expression: a parameter's, or a variable's worked out from them.
  const lookup: Lookup = (name) => {
    if (Object.hasOwn(params, name)) return params[name] ?? null;
    const variable = varOf(name);
    if (variable === undefined) return null;
    if (!known.has(name)) {
      known.set(name, undefined);
      known.set(name, evaluateWith(variable, lookup));
    }
    const value = known.get(name);
    if (value === undefined) throw new UnknownValue();
    return value;
  };
  return (expr) => evaluateWith(expr, lookup);
}

/** The arguments of a `match`: its subject, the keys, what each gives and what the rest give. */
export function matchParts(args: readonly Expr[]) {
  const keys: Expr[] = [];
  const results: Expr[] = [];
  for (let at = 1; at + 1 < args.length; at += 2) {
    keys.push(args[at]!);
    results.push(args[at + 1]!);
  }
  return { subject: args[0]!, keys, results, otherwise: args[args.length - 1]! };
}

/** The results a `match` may give, as far as `value` tells which. */
export function matched<T>(
  value: (expr: Expr) => ParamValue | undefined,
  subject: Expr,
  keys: readonly Expr[],
  results: readonly T[],
  otherwise: T,
): readonly T[] {
  const chosen = value(subject);
  if (chosen === undefined) return [...results, otherwise];
  if (chosen === null) return [];
  const at = keys.findIndex((key) => value(key) === chosen);
  return [at >= 0 ? results[at]! : otherwise];
}

/** The results a `pick` may give, as far as `value` tells which. */
export function picked<T>(
  value: (expr: Expr) => ParamValue | undefined,
  index: Expr,
  of: readonly T[],
): readonly T[] {
  const chosen = value(index);
  if (chosen === undefined) return of;
  if (typeof chosen !== 'number' || !Number.isInteger(chosen)) return [];
  const result = of[chosen];
  return result === undefined ? [] : [result];
}

function reach(plan: ThemeReadPlan, params: Readonly<Record<string, ParamValue>>): Reached {
  const reached: Reached = { names: new Set(), params: new Set() };
  const seen = new Set<string>();
  const value = paramEvaluator(params, (name) =>
    Object.hasOwn(plan.vars, name) ? plan.vars[name]!.expr : undefined,
  );
  const visit = (read: ThemeRead | null): void => {
    if (read === null) return;
    switch (read.kind) {
      case 'name':
        reached.names.add(read.name);
        return;
      case 'var':
        if (Object.hasOwn(params, read.name)) reached.params.add(read.name);
        else if (Object.hasOwn(plan.vars, read.name) && !seen.has(read.name)) {
          seen.add(read.name);
          visit(plan.vars[read.name]!.read);
        }
        return;
      case 'all':
        for (const part of read.of) visit(part);
        return;
      case 'cond': {
        const test = value(read.test);
        if (test === undefined) {
          visit(read.then);
          visit(read.otherwise);
        } else visit(test === true ? read.then : read.otherwise);
        return;
      }
      case 'match': {
        const { subject, keys, results, otherwise } = read;
        for (const result of matched(value, subject, keys, results, otherwise)) visit(result);
        return;
      }
      case 'pick':
        for (const part of picked(value, read.index, read.of)) visit(part);
        return;
    }
  };
  for (const read of plan.reads) visit(read);
  return reached;
}

/** The items a colour or font option stands for with its current value, if it holds a role. */
function roleItems(spec: OptionSpec, value: unknown): readonly ThemeItemId[] {
  if (spec.kind !== 'colour' && spec.kind !== 'font' && spec.kind !== 'packFont') return [];
  return typeof value === 'string' ? (ROLE_ITEMS[value] ?? []) : [];
}

/** How many answers are kept for one style before they start over. */
const REMEMBERED = 32;

const PLANS = new WeakMap<StyleDefinition, ThemeReadPlan>();
const MANIFESTS = new WeakMap<StyleDefinition, Readonly<StylePackManifest>>();
const ANSWERS = new WeakMap<StyleDefinition, Map<string, ReadonlySet<ThemeItemId>>>();

/**
 * Tells where `style`'s pack is, so that the items it draws from can be worked out later. The
 * pack is read when the answer is first asked for, not when the style is made.
 */
export function noteStylePack(style: StyleDefinition, manifest: Readonly<StylePackManifest>): void {
  MANIFESTS.set(style, manifest);
}

/** The pack of `style`; none for a style that is not drawn from one. */
export function manifestOf(style: StyleDefinition): Readonly<StylePackManifest> | undefined {
  return MANIFESTS.get(style);
}

/** Whether `style` is drawn from a style pack (the skin's own looks and the like are not). */
export function isPackStyle(style: StyleDefinition): boolean {
  return MANIFESTS.has(style);
}

function planOf(style: StyleDefinition): ThemeReadPlan | null {
  let plan = PLANS.get(style);
  if (plan === undefined) {
    const manifest = MANIFESTS.get(style);
    if (manifest === undefined) return null;
    plan = themeReadPlanOf(manifest);
    PLANS.set(style, plan);
  }
  return plan;
}

/**
 * The items of the theme `style` draws from when its options have the values `options` (an option
 * that is missing has its default). A style that is not a style pack (the skin's own looks, the
 * playfield, the countdown, the video) draws from none: the renderer draws it without the theme.
 * The answer is remembered for the style and the values.
 */
export function themeItemsUsed(
  style: StyleDefinition,
  options: OptionValues,
): ReadonlySet<ThemeItemId> {
  const plan = planOf(style);
  if (plan === null) return new Set();
  const values: Record<string, ParamValue> = {};
  for (const spec of style.options) {
    const own = options[spec.key];
    values[spec.key] = (own === undefined ? spec.default : own) as ParamValue;
  }
  const key = JSON.stringify(Object.entries(values).sort(([a], [b]) => (a < b ? -1 : 1)));
  let answers = ANSWERS.get(style);
  if (answers === undefined) {
    answers = new Map();
    ANSWERS.set(style, answers);
  }
  const remembered = answers.get(key);
  if (remembered !== undefined) return remembered;
  const reached = reach(plan, values);
  const items = new Set<ThemeItemId>();
  const add = (more: readonly ThemeItemId[]) => {
    for (const item of more) items.add(item);
  };
  for (const name of reached.names) add(NAME_ITEMS[name] ?? []);
  if (plan.defaultColour) add(NAME_ITEMS.text!);
  if (plan.defaultFont) add(NAME_ITEMS.body!);
  for (const spec of style.options) {
    if (reached.params.has(spec.key)) add(roleItems(spec, values[spec.key]));
  }
  if (answers.size >= REMEMBERED) answers.clear();
  answers.set(key, items);
  return items;
}
