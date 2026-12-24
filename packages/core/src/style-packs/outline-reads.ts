/**
 * What the outline rows of the Inspector need to know of a style, read from its pack: the groups
 * its letters fall into (see `run/theme-outline.ts`) and the edge it draws itself.
 */

import type { OptionValues } from '../styles/option-schema.ts';
import type { StyleDefinition } from '../styles/registry.ts';
import type { ComponentTheme, OutlineGroup } from '../theme/theme.ts';
import type { ParamValue } from './evaluate.ts';
import { ExpressionError, parseExpression } from './expression.ts';
import type { Expr } from './expression.ts';
import { manifestOf, matchParts, matched, paramEvaluator, picked } from './theme-reads.ts';
import type { StyleNode } from './types.ts';

export interface OutlineFacts {
  /** The groups some letters of the style fall into. */
  readonly groups: ReadonlySet<OutlineGroup>;
  /**
   * The edge of the largest letters the style outlines itself, a share of their height in whole
   * hundredths; 0 where it outlines none.
   */
  readonly own: number;
  /** The colours known here of the letters that are no role's, as `#rrggbb`. */
  readonly inks: readonly string[];
}

export const NO_OUTLINE_FACTS: OutlineFacts = { groups: new Set(), own: 0, inks: [] };

/** A colour a text may have: a role of the theme, plain white (which a tint colours), or another. */
type Tone = 'text' | 'accent' | 'muted' | 'white' | 'other';

interface Reading {
  readonly vars: Readonly<Record<string, string>>;
  readonly params: Readonly<Record<string, ParamValue>>;
  /** What an expression comes to from the parameters alone; undefined where it needs the play. */
  readonly value: (expr: Expr) => ParamValue | undefined;
  readonly theme: Readonly<ComponentTheme>;
  readonly groups: Set<OutlineGroup>;
  readonly inks: Set<string>;
  edge: { readonly size: number; readonly width: number } | null;
}

/** What a node gives the texts under it. */
interface Inherited {
  readonly tones: ReadonlySet<Tone>;
  readonly size: number;
}

const DEFAULT_SIZE = 16;
const WIDEST_SHARE = 12;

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
function fixed(reading: Reading, text: string): Tone {
  const digits = text.slice(1);
  const rgb = digits.length < 6 ? [...digits.slice(0, 3)].map((d) => d + d).join('') : digits;
  reading.inks.add(`#${rgb.slice(0, 6).toLowerCase()}`);
  return isWhiteText(text) ? 'white' : 'other';
}

function ofName(reading: Reading, name: string): Tone {
  if (name === 'theme.accent') return 'accent';
  if (name === 'theme.text') return 'text';
  if (name === 'theme.muted' || name === 'theme.soft' || name === 'theme.faint') return 'muted';
  const judgement = /^theme\.judgement\.(great|ok|meh|miss)$/.exec(name)?.[1];
  if (judgement !== undefined) {
    const { colours } = reading.theme;
    reading.inks.add(colours.judgement[judgement as keyof typeof colours.judgement]);
  }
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
      return new Set([fixed(reading, expr.value)]);
    case 'name':
      return new Set([ofName(reading, expr.name)]);
    case 'var': {
      if (Object.hasOwn(reading.params, expr.name)) {
        const value = reading.params[expr.name];
        if (value === 'text' || value === 'accent' || value === 'muted') return new Set([value]);
        if (typeof value !== 'string') return new Set();
        return new Set([value.startsWith('#') ? fixed(reading, value) : 'other']);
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

/** The number `value` comes to; the first number written in it where it needs the play. */
function numberOf(reading: Reading, value: unknown): number | null {
  if (typeof value === 'number') return value;
  const expr = parsed(value);
  if (expr === null) return null;
  const known = reading.value(expr);
  if (typeof known === 'number') return known;
  const first = /(?<![\w.])\d+(\.\d+)?/.exec(value as string)?.[0];
  return first === undefined ? null : Number(first);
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

function readText(reading: Reading, node: StyleNode, from: Inherited): void {
  if (isTrue(reading, node.onChip) === true || onSeenPlate(node)) return;
  addGroups(reading, from.tones, node.tint);
  const { width, colour } = (node.outline ?? {}) as { width?: unknown; colour?: unknown };
  const px = colour === undefined ? null : numberOf(reading, width);
  if (px === null || px <= 0) return;
  if (reading.edge === null || from.size > reading.edge.size) {
    reading.edge = { size: from.size, width: px };
  }
}

function walk(reading: Reading, nodes: readonly StyleNode[], parent: Inherited): void {
  for (const node of nodes) {
    if (isTrue(reading, node.visible) === false) continue;
    const gradient = typeof node.colour === 'string' && /-gradient\(/.test(node.colour);
    const from: Inherited = {
      tones: gradient ? new Set(['other']) : written(reading, node.colour, parent.tones),
      size: numberOf(reading, node.size) ?? parent.size,
    };
    if (node.type === 'text') readText(reading, node, from);
    if (node.children !== undefined) walk(reading, node.children as StyleNode[], from);
    if (node.item !== undefined) walk(reading, [node.item as StyleNode], from);
  }
}

/** How many answers are kept for one style before they start over. */
const REMEMBERED = 32;

const ANSWERS = new WeakMap<StyleDefinition, Map<string, OutlineFacts>>();

/**
 * The facts of `style` with the option values `options` under `theme`; a style that is no style
 * pack has no letters here.
 */
export function outlineFactsOf(
  style: StyleDefinition,
  options: OptionValues,
  theme: Readonly<ComponentTheme>,
): OutlineFacts {
  const manifest = manifestOf(style);
  if (manifest === undefined) return NO_OUTLINE_FACTS;
  const params: Record<string, ParamValue> = {};
  for (const spec of style.options) {
    const own = options[spec.key];
    params[spec.key] = (own === undefined ? spec.default : own) as ParamValue;
  }
  const { judgement } = theme.colours;
  const key = JSON.stringify([params, judgement]);
  let answers = ANSWERS.get(style);
  if (answers === undefined) {
    answers = new Map();
    ANSWERS.set(style, answers);
  }
  const remembered = answers.get(key);
  if (remembered !== undefined) return remembered;
  const vars = manifest.vars ?? {};
  const value = paramEvaluator(params, (name) =>
    Object.hasOwn(vars, name) ? (parsed(vars[name]) ?? undefined) : undefined,
  );
  const reading: Reading = {
    vars,
    params,
    value,
    theme,
    groups: new Set(),
    inks: new Set(),
    edge: null,
  };
  walk(reading, manifest.root, { tones: new Set(['text']), size: DEFAULT_SIZE });
  const { edge } = reading;
  const percent =
    edge === null
      ? 0
      : Math.min(WIDEST_SHARE, Math.max(1, Math.round((100 * edge.width) / edge.size)));
  const facts = { groups: reading.groups, own: percent / 100, inks: [...reading.inks] };
  if (answers.size >= REMEMBERED) answers.clear();
  answers.set(key, facts);
  return facts;
}
