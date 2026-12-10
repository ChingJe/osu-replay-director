/**
 * Evaluates the expressions that read a style pack's parameters only (`enabledIf`, and the
 * conditions of an expression when the inspector works out what a style draws), which is all the
 * inspector needs: whether a parameter's row is available given the values of the others. Values
 * that need the play (the values of an element, `transition`, `since`) are not read here; an
 * expression that cannot be evaluated gives no value.
 */

import { ExpressionError, parseExpression } from './expression.ts';
import type { Expr } from './expression.ts';
import { finite } from './finite-number.ts';

export type ParamValue = number | string | boolean | null;

/**
 * The value of the parameter or variable `name`: null for a parameter without a value; throws an
 * {@link ExpressionError} for a name that has no value here (a variable that needs the play).
 */
export type Lookup = (name: string) => ParamValue;

function evaluate(expr: Expr, lookup: Lookup): ParamValue {
  switch (expr.kind) {
    case 'num':
      return expr.value;
    case 'str':
    case 'colour':
      return expr.value;
    case 'bool':
      return expr.value;
    case 'null':
      return null;
    case 'var':
      return lookup(expr.name);
    case 'name':
      throw new ExpressionError('reads a value that needs the play');
    case 'unary': {
      const arg = evaluate(expr.arg, lookup);
      if (arg === null) return null;
      return expr.op === 'not' ? arg === false : typeof arg === 'number' ? -arg : null;
    }
    case 'cond': {
      const test = evaluate(expr.test, lookup);
      return test === true ? evaluate(expr.then, lookup) : evaluate(expr.otherwise, lookup);
    }
    case 'binary':
      return binary(expr, lookup);
    case 'call':
      return call(expr, lookup);
  }
}

function binary(expr: Extract<Expr, { kind: 'binary' }>, lookup: Lookup): ParamValue {
  const left = evaluate(expr.left, lookup);
  if (expr.op === '??') return left ?? evaluate(expr.right, lookup);
  if (expr.op === 'and') return left === true ? evaluate(expr.right, lookup) === true : false;
  if (expr.op === 'or') return left === true ? true : evaluate(expr.right, lookup) === true;
  const right = evaluate(expr.right, lookup);
  if (expr.op === '==') return left === right;
  if (expr.op === '!=') return left !== right;
  if (typeof left !== 'number' || typeof right !== 'number') return null;
  switch (expr.op) {
    case '+':
      return finite(left + right);
    case '-':
      return finite(left - right);
    case '*':
      return finite(left * right);
    case '/':
      return right === 0 ? null : finite(left / right);
    case '<':
      return left < right;
    case '<=':
      return left <= right;
    case '>':
      return left > right;
    default:
      return left >= right;
  }
}

const MATH: Readonly<Record<string, (...numbers: number[]) => number>> = Object.freeze(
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

/** `match(x, k1, v1, …, otherwise)`: the keys are literals; only the chosen result is worked out. */
function match(args: readonly Expr[], lookup: Lookup): ParamValue {
  const subject = evaluate(args[0]!, lookup);
  if (subject === null) return null;
  for (let at = 1; at + 1 < args.length; at += 2) {
    if (evaluate(args[at]!, lookup) === subject) return evaluate(args[at + 1]!, lookup);
  }
  return evaluate(args[args.length - 1]!, lookup);
}

/** `pick(i, a, b, …)`: the candidate numbered `i` from 0; none for an index out of range or not a whole number. */
function pick(args: readonly Expr[], lookup: Lookup): ParamValue {
  const index = evaluate(args[0]!, lookup);
  // Like the runtime: an index that is not a whole number chooses nothing.
  if (typeof index !== 'number' || !Number.isInteger(index)) return null;
  const chosen = args[index + 1];
  return index < 0 || chosen === undefined ? null : evaluate(chosen, lookup);
}

function call(expr: Extract<Expr, { kind: 'call' }>, lookup: Lookup): ParamValue {
  if (expr.name === 'match') return match(expr.args, lookup);
  if (expr.name === 'pick') return pick(expr.args, lookup);
  const fn = MATH[expr.name];
  if (fn === undefined) throw new ExpressionError(`calls ${expr.name}(), which needs the play`);
  const args = expr.args.map((arg) => evaluate(arg, lookup));
  if (!args.every((arg): arg is number => typeof arg === 'number')) return null;
  return finite(fn(...args));
}

/**
 * Whether the row of a parameter is available: false only when `enabledIf`, given the parameter
 * values `values` (by key), evaluates to false. An expression that cannot be evaluated leaves the
 * row available.
 */
export function isEnabled(
  enabledIf: string,
  values: Readonly<Record<string, ParamValue>>,
): boolean {
  const lookup: Lookup = (name) => (Object.hasOwn(values, name) ? (values[name] ?? null) : null);
  try {
    return evaluate(parseExpression(enabledIf), lookup) !== false;
  } catch (error) {
    if (error instanceof ExpressionError) return true;
    throw error;
  }
}

/**
 * The value of `expr` given the values of the parameters and variables `lookup` has, or undefined
 * when it cannot be worked out here: it reads something that needs the play, or `lookup` throws an
 * {@link ExpressionError}.
 */
export function evaluateWith(expr: Expr, lookup: Lookup): ParamValue | undefined {
  try {
    return evaluate(expr, lookup);
  } catch (error) {
    if (error instanceof ExpressionError) return undefined;
    throw error;
  }
}
