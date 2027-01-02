/**
 * Compiles a parsed expression (see `expression.ts`) into a closure that evaluates it against an
 * {@link EvalScope}. Compiling happens once for a pack; a frame only calls the closures. A closure
 * reads names through the scope's own tables and calls only the functions listed here, never
 * evaluating text, so what a pack writes cannot reach anything of the program.
 *
 * Missing data is `null`: arithmetic and comparisons with it give null (`==` and `!=` may compare
 * with it), `??` supplies a default, and a division by zero or a result that is not finite is
 * null. A condition that is not true takes the `otherwise` branch.
 */

import { ENDS, EVENTS } from '../catalogue.ts';
import { EASING_CALLS, EASING_NAMES, STOP_FUNCTION } from '../catalogue-functions.ts';
import type { Expr } from '../expression.ts';
import { finite } from '../finite-number.ts';
import { sidedName, sidedTrack } from '../sided-names.ts';
import {
  COMPARED_CHARS_PER_UNIT,
  CURSOR_SMOOTH_MS_PER_UNIT,
  SCANNED_ITEMS_PER_UNIT,
  TEXT_CHARS_PER_UNIT,
} from '../../styles/style-pack-limits.ts';
import { BACK_CURVES, cubicBezier, namedEasing, steps } from './easing.ts';
import type { Easing } from './easing.ts';
import { followValue } from './follow.ts';
import { fixed, pad, thousands } from './format.ts';
import { glideTimeOf } from './scope.ts';
import type { EvalScope, Evaluator } from './scope.ts';
import {
  countUpText,
  ellipsis,
  hashOf,
  initial,
  initials,
  joinTexts,
  lengthOf,
  sliceText,
  upper,
} from './text-functions.ts';
import { binItems, indexOfItem, sliceList, takeItems } from './list-functions.ts';
import {
  colourOfHex,
  isColour,
  mixColours,
  relativeLuminance,
  sameValue,
  withAlpha,
} from './values.ts';
import type { GradientStop, Item, Value } from './values.ts';

const NUMERIC: Readonly<Record<string, (...numbers: number[]) => number>> = Object.freeze(
  Object.assign(Object.create(null) as Record<string, (...numbers: number[]) => number>, {
    min: Math.min,
    max: Math.max,
    abs: Math.abs,
    round: Math.round,
    floor: Math.floor,
    ceil: Math.ceil,
    mod: (a: number, b: number) => a - b * Math.floor(a / b),
    clamp: (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x)),
    lerp: (a: number, b: number, t: number) => a + (b - a) * t,
    sin: (degrees: number) => Math.sin((degrees * Math.PI) / 180),
    cos: (degrees: number) => Math.cos((degrees * Math.PI) / 180),
    sqrt: Math.sqrt,
    atan2: (y: number, x: number) =>
      y === 0 && x === 0 ? NaN : (Math.atan2(y, x) * 180) / Math.PI,
  }),
);

/** The calls whose value follows the frame although their arguments may read nothing. */
const FOLLOWS_CLOCK: ReadonlySet<string> = new Set(['transition', 'since', 'cursorSmooth']);

const TEXTUAL: Readonly<Record<string, (...numbers: number[]) => string>> = Object.freeze(
  Object.assign(Object.create(null) as Record<string, (...numbers: number[]) => string>, {
    fixed,
    pad,
  }),
);

/**
 * The functions of texts: each gets its arguments (all given, none null) and gives a value, null
 * where it is not defined. The checker has fixed the arguments' types.
 */
const TEXT_FUNCTIONS: Readonly<Record<string, (args: readonly Value[]) => Value>> = Object.freeze(
  Object.assign(Object.create(null) as Record<string, (args: readonly Value[]) => Value>, {
    length: (a: readonly Value[]) =>
      Array.isArray(a[0]) ? (a[0] as readonly unknown[]).length : lengthOf(a[0] as string),
    slice: (a: readonly Value[]) =>
      Array.isArray(a[0])
        ? sliceList(a[0] as readonly Item[], a[1] as number, a[2] as number | undefined)
        : sliceText(a[0] as string, a[1] as number, a[2] as number | undefined),
    take: (a: readonly Value[]) =>
      takeItems(a[0] as readonly Item[], a[1] as number, a[2] as string | undefined),
    bins: (a: readonly Value[]) => binItems(a[0] as readonly Item[], a[1] as number),
    indexOf: (a: readonly Value[]) => indexOfItem(a[0] as readonly Item[], a[1] as string),
    ellipsis: (a: readonly Value[]) => ellipsis(a[0] as string, a[1] as number),
    initial: (a: readonly Value[]) => initial(a[0] as string),
    initials: (a: readonly Value[]) => initials(a[0] as string, a[1] as number),
    upper: (a: readonly Value[]) => upper(a[0] as string),
    hash: (a: readonly Value[]) => hashOf(a[0] as string),
    countUp: (a: readonly Value[]) => countUpText(a[0] as string, a[1] as number),
    thousands: (a: readonly Value[]) => thousands(a[0] as number, a[1] as string | undefined),
  }),
);

/** An evaluator that always gives `value`. */
function constant(value: Value): Evaluator {
  return () => value;
}

/** Compiles `expr`; a subtree that reads nothing of the frame is worked out once, here. */
export function compileExpression(expr: Expr): Evaluator {
  const compiled = compile(expr);
  return isStatic(expr) ? constant(compiled(EMPTY_SCOPE)) : compiled;
}

function isOfItem(name: string): boolean {
  return name === 'index' || name === 'count' || name.startsWith('item.');
}

/** Null when an expression follows the clock itself (`since`, `transition`). */
export function polygonReads(exprs: {
  /** `pointX` and `pointY`: `item`, `index` and `count` are of the polygon's own list. */
  readonly ofPoints: readonly Expr[];
  /** `untilX`, `before` and `after`: there they are of the `repeat` around the polygon. */
  readonly around: readonly Expr[];
}): readonly Evaluator[] | null {
  const reads = new Map<string, Evaluator>();
  const collect = (expr: Expr, ofPoints: boolean): boolean => {
    const inside = (part: Expr): boolean => collect(part, ofPoints);
    switch (expr.kind) {
      case 'num':
      case 'str':
      case 'colour':
      case 'bool':
      case 'null':
        return true;
      case 'name':
        if (!ENDS.includes(expr.name) && !(ofPoints && isOfItem(expr.name))) {
          reads.set(expr.name, compile(expr));
        }
        return true;
      case 'var':
        reads.set(`--${expr.name}`, compile(expr));
        return true;
      case 'unary':
        return inside(expr.arg);
      case 'binary':
        return inside(expr.left) && inside(expr.right);
      case 'cond':
        return inside(expr.test) && inside(expr.then) && inside(expr.otherwise);
      case 'call':
        return !FOLLOWS_CLOCK.has(expr.name) && expr.args.every(inside);
    }
  };
  const known =
    exprs.ofPoints.every((expr) => collect(expr, true)) &&
    exprs.around.every((expr) => collect(expr, false));
  return known ? [...reads.values()] : null;
}

/** Whether `expr` gives the same value in every frame. */
function isStatic(expr: Expr): boolean {
  switch (expr.kind) {
    case 'num':
    case 'str':
    case 'colour':
    case 'bool':
    case 'null':
      return true;
    case 'name':
    case 'var':
      return false;
    case 'unary':
      return isStatic(expr.arg);
    case 'binary':
      return isStatic(expr.left) && isStatic(expr.right);
    case 'cond':
      return isStatic(expr.test) && isStatic(expr.then) && isStatic(expr.otherwise);
    case 'call':
      // The shape word that starts a radial gradient reads nothing.
      return (
        !FOLLOWS_CLOCK.has(expr.name) &&
        (expr.name === 'radial-gradient' ? expr.args.slice(1) : expr.args).every(isStatic)
      );
  }
}

/** A scope with nothing in it, for expressions that read nothing. */
const EMPTY_SCOPE: EvalScope = {
  values: new Map(),
  params: new Map(),
  theme: new Map(),
  box: { width: 0, height: 0 },
  time: 0,
  play: null,
  variable: () => null,
  item: null,
  index: 0,
  count: 0,
  slot: 0,
  event: null,
  follow: null,
  ends: null,
};

function compile(expr: Expr): Evaluator {
  switch (expr.kind) {
    case 'num':
      return constant(expr.value);
    case 'str':
      return constant(expr.value);
    case 'colour':
      return constant(colourOfHex(expr.value)!);
    case 'bool':
      return constant(expr.value);
    case 'null':
      return constant(null);
    case 'name':
      return compileName(expr.name);
    case 'var': {
      const { name } = expr;
      return (scope) => (scope.params.has(name) ? scope.params.get(name)! : scope.variable(name));
    }
    case 'unary':
      return compileUnary(expr);
    case 'binary':
      return compileBinary(expr);
    case 'cond': {
      const test = compile(expr.test);
      const then = compile(expr.then);
      const otherwise = compile(expr.otherwise);
      return (scope) => (test(scope) === true ? then(scope) : otherwise(scope));
    }
    case 'call':
      return compileCall(expr);
  }
}

function compileName(name: string): Evaluator {
  if (name === 'box.width') return (scope) => scope.box.width;
  if (name === 'box.height') return (scope) => scope.box.height;
  if (name === 'index') return (scope) => scope.index;
  if (name === 'count') return (scope) => scope.count;
  if (name === 'slot') return (scope) => scope.slot;
  if (ENDS.includes(name)) {
    const [end, axis] = name.split('.') as ['first' | 'last', 'x' | 'y'];
    return (scope) => scope.ends?.[end][axis] ?? null;
  }
  if (name.startsWith('theme.')) return (scope) => scope.theme.get(name) ?? null;
  if (name.startsWith('follow.')) return (scope) => followValue(scope.follow, name);
  if (name.startsWith('item.')) {
    const field = name.slice('item.'.length);
    return (scope) =>
      scope.item !== null && Object.hasOwn(scope.item, field) ? scope.item[field]! : null;
  }
  if (name.startsWith('event.')) {
    const field = name.slice('event.'.length);
    return (scope) =>
      scope.event !== null && Object.hasOwn(scope.event, field) ? scope.event[field]! : null;
  }
  return (scope) => scope.values.get(name) ?? null;
}

function compileUnary(expr: Extract<Expr, { kind: 'unary' }>): Evaluator {
  const arg = compile(expr.arg);
  if (expr.op === 'not') {
    return (scope) => {
      const value = arg(scope);
      return value === null ? null : value === false;
    };
  }
  return (scope) => {
    const value = arg(scope);
    return typeof value === 'number' ? -value : null;
  };
}

function compileBinary(expr: Extract<Expr, { kind: 'binary' }>): Evaluator {
  const left = compile(expr.left);
  const right = compile(expr.right);
  switch (expr.op) {
    case '??':
      return (scope) => left(scope) ?? right(scope);
    case 'and':
      return (scope) => (left(scope) === true ? right(scope) === true : false);
    case 'or':
      return (scope) => (left(scope) === true ? true : right(scope) === true);
    case '==':
      return (scope) => compared(scope, left(scope), right(scope));
    case '!=':
      return (scope) => !compared(scope, left(scope), right(scope));
    default:
      return compileArithmetic(expr.op, left, right);
  }
}

/** Whether `a` is `b`, adding to `work` what comparing two texts reads. */
function compared(scope: EvalScope, a: Value, b: Value): boolean {
  if (typeof a === 'string' && typeof b === 'string') {
    // Not rounded: thousands of short comparisons read next to nothing.
    scope.work = (scope.work ?? 0) + (a.length + b.length) / COMPARED_CHARS_PER_UNIT;
  }
  return sameValue(a, b);
}

function compileArithmetic(
  op: '+' | '-' | '*' | '/' | '<' | '<=' | '>' | '>=',
  left: Evaluator,
  right: Evaluator,
): Evaluator {
  if (op === '+') {
    // Two numbers add and two texts join; the checker allows nothing else (and null).
    return (scope) => {
      const a = left(scope);
      const b = right(scope);
      if (typeof a === 'string' && typeof b === 'string') {
        scope.work = (scope.work ?? 0) + textCost(a) + textCost(b);
        return joinTexts(a, b);
      }
      return typeof a === 'number' && typeof b === 'number' ? finite(a + b) : null;
    };
  }
  const apply: (a: number, b: number) => Value =
    op === '-'
      ? (a, b) => finite(a - b)
      : op === '*'
        ? (a, b) => finite(a * b)
        : op === '/'
          ? (a, b) => (b === 0 ? null : finite(a / b))
          : op === '<'
            ? (a, b) => a < b
            : op === '<='
              ? (a, b) => a <= b
              : op === '>'
                ? (a, b) => a > b
                : (a, b) => a >= b;
  return (scope) => {
    const a = left(scope);
    const b = right(scope);
    return typeof a === 'number' && typeof b === 'number' ? apply(a, b) : null;
  };
}

function compileCall(expr: Extract<Expr, { kind: 'call' }>): Evaluator {
  const { name, args } = expr;
  if (name === 'linear-gradient') return compileGradient(args);
  if (name === 'radial-gradient') return compileRadialGradient(args);
  if (name === 'since') return compileSince(args[0]!);
  if (name === 'transition') return compileTransition(args);
  if (name === 'ease') return compileEase(args);
  if (name === 'cursorSmooth') return compileCursorSmooth(args);
  if (name === 'match') return compileMatch(args);
  const compiled = args.map(compile);
  const numeric = NUMERIC[name];
  if (numeric !== undefined) return numberCall(compiled, (numbers) => finite(numeric(...numbers)));
  const text = TEXT_FUNCTIONS[name];
  if (text !== undefined)
    return valueCall(compiled, text, (values, result) => readCost(name, values, result));
  if (name === 'pick') return compilePick(compiled);
  const textual = TEXTUAL[name];
  if (textual !== undefined) return numberCall(compiled, (numbers) => textual(...numbers));
  if (name === 'alpha') {
    const [colour, factor] = compiled;
    return (scope) => {
      const c = colour!(scope);
      const f = factor!(scope);
      return isColour(c) && typeof f === 'number' ? withAlpha(c, f) : null;
    };
  }
  if (name === 'mix') {
    const [a, b, t] = compiled;
    return (scope) => {
      const first = a!(scope);
      const second = b!(scope);
      const share = t!(scope);
      return isColour(first) && isColour(second) && typeof share === 'number'
        ? mixColours(first, second, share)
        : null;
    };
  }
  if (name === 'luma') {
    const [colour] = compiled;
    return (scope) => {
      const c = colour!(scope);
      return isColour(c) ? relativeLuminance(c) : null;
    };
  }
  if (name === 'opacity') {
    const [colour] = compiled;
    return (scope) => {
      const c = colour!(scope);
      return isColour(c) ? c.a : null;
    };
  }
  throw new Error(`The function ${name}() is not one a style pack can call.`);
}

/** A call whose arguments are all numbers; any missing one makes the result null. */
function numberCall<T extends Value>(
  args: readonly Evaluator[],
  call: (numbers: number[]) => T,
): Evaluator {
  return (scope) => {
    const numbers: number[] = [];
    for (const arg of args) {
      const value = arg(scope);
      if (typeof value !== 'number') return null;
      numbers.push(value);
    }
    return call(numbers);
  };
}

/** A call whose arguments must all be there; a missing one makes the result null. */
function valueCall(
  args: readonly Evaluator[],
  call: (values: readonly Value[]) => Value,
  cost: (values: readonly Value[], result: Value) => number,
): Evaluator {
  return (scope) => {
    const values: Value[] = [];
    for (const arg of args) {
      const value = arg(scope);
      if (value === null) return null;
      values.push(value);
    }
    const result = call(values);
    scope.work = (scope.work ?? 0) + cost(values, result);
    return result;
  };
}

/** {@link TEXT_CHARS_PER_UNIT} with no prototype, so that no other name finds a number. */
const CHARS_PER_WORK: Readonly<Record<string, number>> = Object.freeze(
  Object.assign(Object.create(null) as Record<string, number>, TEXT_CHARS_PER_UNIT),
);

/** What a call of `name` adds to `work`: a list by its items, a text by its length. */
function readCost(name: string, values: readonly Value[], result: Value): number {
  const [first] = values;
  if (Array.isArray(first)) {
    if (name === 'indexOf') return scanCost(first.length);
    if (name === 'slice' || name === 'take') {
      const given = Array.isArray(result) ? result.length : 0;
      // The items `take` gives count already; only the rest of the list counts as looked through.
      const looked = name === 'take' && values.length > 2 && given > 0;
      return looked ? given + scanCost(first.length - given) : given;
    }
  }
  return values.reduce((sum: number, value) => sum + valueCost(name, value), 0);
}

/** What looking through `items` items of a list for one of them reads. */
function scanCost(items: number): number {
  return Math.ceil(items / SCANNED_ITEMS_PER_UNIT);
}

/** What `name` reads of one argument: a list 1 per item, a text by its length. */
function valueCost(name: string, value: Value): number {
  // `length` of a list reads only how long it is.
  if (Array.isArray(value)) return name === 'length' ? 0 : value.length;
  return textCost(value, CHARS_PER_WORK[name]);
}

/** 1 for every `chars` characters of a text, rounded up; 0 for anything else. */
function textCost(value: Value, chars = 100): number {
  return typeof value === 'string' ? Math.ceil(value.length / chars) : 0;
}

/**
 * `cursorSmooth(axis, ms)`, both literals (the checker refuses anything else); no value without
 * a cursor.
 */
function compileCursorSmooth(args: readonly Expr[]): Evaluator {
  const [axis, span] = args;
  if (axis?.kind !== 'str' || (axis.value !== 'x' && axis.value !== 'y') || span?.kind !== 'num') {
    return () => null;
  }
  const along = axis.value;
  const ms = span.value;
  const cost = Math.ceil(ms / CURSOR_SMOOTH_MS_PER_UNIT);
  return (scope) => {
    const cursor = scope.cursor;
    if (cursor == null) return null;
    scope.work = (scope.work ?? 0) + cost;
    return finite(cursor.smooth(along, ms));
  };
}

/** `pick(i, a, b, …)`: only the chosen candidate is worked out; none for an index out of range. */
function compilePick(args: readonly Evaluator[]): Evaluator {
  const [index, ...candidates] = args;
  return (scope) => {
    const at = index!(scope);
    if (typeof at !== 'number' || !Number.isInteger(at) || at < 0 || at >= candidates.length) {
      return null;
    }
    return candidates[at]!(scope);
  };
}

/**
 * `match(x, k1, v1, …, otherwise)`: the keys are literals (the checker has fixed that), and only
 * the chosen result is worked out. No value for `x` gives none.
 */
function compileMatch(args: readonly Expr[]): Evaluator {
  const [subject, ...rest] = args;
  const read = compile(subject!);
  const keys: Value[] = [];
  const results: Evaluator[] = [];
  for (let at = 0; at + 1 < rest.length; at += 2) {
    keys.push(literalValue(rest[at]!));
    results.push(compile(rest[at + 1]!));
  }
  const otherwise = compile(rest[rest.length - 1]!);
  return (scope) => {
    const value = read(scope);
    if (value === null) return null;
    for (let at = 0; at < keys.length; at++) {
      if (sameValue(value, keys[at]!)) return results[at]!(scope);
    }
    return otherwise(scope);
  };
}

/** The value a literal key of `match` is: a number (with a minus sign), text, switch or colour. */
function literalValue(expr: Expr): Value {
  switch (expr.kind) {
    case 'num':
      return expr.value;
    case 'str':
    case 'bool':
      return expr.value;
    case 'colour':
      return colourOfHex(expr.value)!;
    case 'unary':
      return -(literalValue(expr.arg) as number);
    default:
      throw new Error('match() needs keys that are written out.');
  }
}

/** `ease(t, easing)`: `t` held between 0 and 1, then put through the easing written out. */
function compileEase(args: readonly Expr[]): Evaluator {
  const [progress, easing] = args;
  const read = compile(progress!);
  const ease = compileEasing(easing!);
  return (scope) => {
    const t = read(scope);
    if (typeof t !== 'number') return null;
    return finite(ease(scope)(Math.min(1, Math.max(0, t))));
  };
}

/** The stops of a gradient: each a colour with a position, or none where it follows from the others. */
function compileStops(args: readonly Expr[]): { colour: Evaluator; at: Evaluator | null }[] {
  return args.map((arg) =>
    arg.kind === 'call' && arg.name === STOP_FUNCTION
      ? { colour: compile(arg.args[0]!), at: compile(arg.args[1]!) }
      : { colour: compile(arg), at: null },
  );
}

/** The stops as values; null when one is not a colour or has a position that is not a number. */
function stopsAt(
  stops: readonly { colour: Evaluator; at: Evaluator | null }[],
  scope: EvalScope,
): GradientStop[] | null {
  const result: GradientStop[] = [];
  for (const stop of stops) {
    const colour = stop.colour(scope);
    const at = stop.at === null ? null : stop.at(scope);
    if (!isColour(colour) || (stop.at !== null && typeof at !== 'number')) return null;
    result.push({ colour, at: at as number | null });
  }
  return result;
}

function compileGradient(args: readonly Expr[]): Evaluator {
  const [angle, ...stops] = compileStops(args);
  return (scope) => {
    const degrees = angle!.colour(scope);
    if (typeof degrees !== 'number') return null;
    const result = stopsAt(stops, scope);
    return result === null ? null : { kind: 'gradient', angle: degrees, stops: result };
  };
}

/** `radial-gradient(circle, stops…)`: the first argument is the shape, which carries no value. */
function compileRadialGradient(args: readonly Expr[]): Evaluator {
  const stops = compileStops(args.slice(1));
  return (scope) => {
    const result = stopsAt(stops, scope);
    return result === null ? null : { kind: 'gradient', radial: true, stops: result };
  };
}

function compileSince(event: Expr): Evaluator {
  const name = event.kind === 'name' ? event.name : '';
  if (EVENTS[name] === undefined) throw new Error('since() needs the name of an event.');
  return (scope) => scope.play?.since(name, scope.time, glideTimeOf(scope)) ?? null;
}

/** The easing an expression gives: a name or a call of one (`cubic-bezier(…)`, `steps(…)`, `out-back(s)`); linear when it fails. */
export function compileEasing(expr: Expr): (scope: EvalScope) => Easing {
  if (expr.kind === 'name' && (EASING_NAMES as readonly string[]).includes(expr.name)) {
    const easing = namedEasing(expr.name)!;
    return () => easing;
  }
  if (expr.kind === 'call' && (EASING_CALLS as readonly string[]).includes(expr.name)) {
    const args = expr.args.map(compile);
    const make = expr.name;
    return (scope) => {
      const numbers = args.map((arg) => arg(scope));
      if (!numbers.every((n): n is number => typeof n === 'number')) return linear;
      const back = BACK_CURVES[make];
      if (back !== undefined) return back(numbers[0]!);
      return make === 'steps'
        ? steps(numbers[0]!)
        : cubicBezier(numbers[0]!, numbers[1]!, numbers[2]!, numbers[3]!);
    };
  }
  return () => linear;
}

const linear: Easing = (t) => t;

function compileTransition(args: readonly Expr[]): Evaluator {
  const [target, duration, easing] = args;
  const name = target?.kind === 'name' ? target.name : '';
  const read = compile(target!);
  const length = compile(duration!);
  const ease = compileEasing(easing!);
  const sided = sidedName(name);
  return (scope) => {
    const current = read(scope);
    const ms = length(scope);
    if (typeof current !== 'number' || typeof ms !== 'number') return null;
    const side = sided === null ? null : scope.sides?.[sided.side];
    const lag =
      sided === null
        ? scope.play?.lag(name, glideTimeOf(scope), ms, ease(scope))
        : side?.play?.lag(sidedTrack(sided.name), side.glideTime, ms, ease(scope));
    return current - (lag ?? 0);
  };
}
