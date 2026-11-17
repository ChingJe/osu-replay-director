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

import { EVENTS, EASING_NAMES, STOP_FUNCTION } from '../catalogue.ts';
import type { Expr } from '../expression.ts';
import { cubicBezier, namedEasing, steps } from './easing.ts';
import type { Easing } from './easing.ts';
import { fixed, pad, thousands } from './format.ts';
import type { EvalScope, Evaluator } from './scope.ts';
import { isColour, mixColours, sameValue, withAlpha } from './values.ts';
import type { Colour, GradientStop, Value } from './values.ts';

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
  }),
);

const TEXTUAL: Readonly<Record<string, (...numbers: number[]) => string>> = Object.freeze(
  Object.assign(Object.create(null) as Record<string, (...numbers: number[]) => string>, {
    fixed,
    thousands,
    pad,
  }),
);

function finite(value: number): number | null {
  return Number.isFinite(value) ? value : null;
}

/** An evaluator that always gives `value`. */
function constant(value: Value): Evaluator {
  return () => value;
}

/** Compiles `expr`; a subtree that reads nothing of the frame is worked out once, here. */
export function compileExpression(expr: Expr): Evaluator {
  const compiled = compile(expr);
  return isStatic(expr) ? constant(compiled(EMPTY_SCOPE)) : compiled;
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
      return expr.name !== 'transition' && expr.name !== 'since' && expr.args.every(isStatic);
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
  event: null,
};

function compile(expr: Expr): Evaluator {
  switch (expr.kind) {
    case 'num':
      return constant(expr.value);
    case 'str':
      return constant(expr.value);
    case 'colour':
      return constant(parseColour(expr.value));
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

function parseColour(hex: string): Colour {
  const digits = hex.length === 4 ? [...hex.slice(1)].map((d) => d + d).join('') : hex.slice(1);
  const channel = (at: number): number => Number.parseInt(digits.slice(at, at + 2), 16);
  return {
    kind: 'colour',
    r: channel(0),
    g: channel(2),
    b: channel(4),
    a: digits.length === 8 ? channel(6) / 255 : 1,
  };
}

function compileName(name: string): Evaluator {
  if (name === 'box.width') return (scope) => scope.box.width;
  if (name === 'box.height') return (scope) => scope.box.height;
  if (name === 'index') return (scope) => scope.index;
  if (name === 'count') return (scope) => scope.count;
  if (name.startsWith('theme.')) return (scope) => scope.theme.get(name) ?? null;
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
      return (scope) => sameValue(left(scope), right(scope));
    case '!=':
      return (scope) => !sameValue(left(scope), right(scope));
    default:
      return compileArithmetic(expr.op, left, right);
  }
}

function compileArithmetic(
  op: '+' | '-' | '*' | '/' | '<' | '<=' | '>' | '>=',
  left: Evaluator,
  right: Evaluator,
): Evaluator {
  const apply: (a: number, b: number) => Value =
    op === '+'
      ? (a, b) => finite(a + b)
      : op === '-'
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
  if (name === 'since') return compileSince(args[0]!);
  if (name === 'transition') return compileTransition(args);
  const compiled = args.map(compile);
  const numeric = NUMERIC[name];
  if (numeric !== undefined) return numberCall(compiled, (numbers) => finite(numeric(...numbers)));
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

function compileGradient(args: readonly Expr[]): Evaluator {
  const [angle, ...stops] = args.map((arg) => {
    if (arg.kind === 'call' && arg.name === STOP_FUNCTION) {
      return { colour: compile(arg.args[0]!), at: compile(arg.args[1]!) };
    }
    return { colour: compile(arg), at: null };
  });
  return (scope) => {
    const degrees = angle!.colour(scope);
    if (typeof degrees !== 'number') return null;
    const result: GradientStop[] = [];
    for (const stop of stops) {
      const colour = stop.colour(scope);
      const at = stop.at === null ? null : stop.at(scope);
      if (!isColour(colour) || (stop.at !== null && typeof at !== 'number')) return null;
      result.push({ colour, at: at as number | null });
    }
    return { kind: 'gradient', angle: degrees, stops: result };
  };
}

function compileSince(event: Expr): Evaluator {
  const name = event.kind === 'name' ? event.name : '';
  if (EVENTS[name] === undefined) throw new Error('since() needs the name of an event.');
  return (scope) => scope.play?.since(name, scope.time) ?? null;
}

/** The easing an expression gives: a name, `cubic-bezier(…)` or `steps(…)`; linear when it fails. */
export function compileEasing(expr: Expr): (scope: EvalScope) => Easing {
  if (expr.kind === 'name' && (EASING_NAMES as readonly string[]).includes(expr.name)) {
    const easing = namedEasing(expr.name)!;
    return () => easing;
  }
  if (expr.kind === 'call' && (expr.name === 'cubic-bezier' || expr.name === 'steps')) {
    const args = expr.args.map(compile);
    const make = expr.name;
    return (scope) => {
      const numbers = args.map((arg) => arg(scope));
      if (!numbers.every((n): n is number => typeof n === 'number')) return linear;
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
  return (scope) => {
    const current = read(scope);
    const ms = length(scope);
    if (typeof current !== 'number' || typeof ms !== 'number') return null;
    return current - (scope.play?.lag(name, scope.time, ms, ease(scope)) ?? 0);
  };
}
