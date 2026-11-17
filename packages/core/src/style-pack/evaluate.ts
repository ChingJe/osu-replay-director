/**
 * Evaluates the expressions that read a style pack's parameters only (`enabledIf`), which is
 * all the inspector needs: whether a parameter's row is available given the values of the
 * others. Values that need the play (the values of an element, `transition`, `since`) are not
 * read here; an expression that cannot be evaluated gives no value.
 */

import { ExpressionError, parseExpression } from './expression.ts';
import type { Expr } from './expression.ts';

export type ParamValue = number | string | boolean | null;

function evaluate(expr: Expr, values: Readonly<Record<string, ParamValue>>): ParamValue {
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
      return Object.hasOwn(values, expr.name) ? (values[expr.name] ?? null) : null;
    case 'name':
      throw new ExpressionError('reads a value that needs the play');
    case 'unary': {
      const arg = evaluate(expr.arg, values);
      if (arg === null) return null;
      return expr.op === 'not' ? arg === false : typeof arg === 'number' ? -arg : null;
    }
    case 'cond': {
      const test = evaluate(expr.test, values);
      return test === true ? evaluate(expr.then, values) : evaluate(expr.otherwise, values);
    }
    case 'binary':
      return binary(expr, values);
    case 'call':
      return call(expr, values);
  }
}

function binary(
  expr: Extract<Expr, { kind: 'binary' }>,
  values: Readonly<Record<string, ParamValue>>,
): ParamValue {
  const left = evaluate(expr.left, values);
  if (expr.op === '??') return left ?? evaluate(expr.right, values);
  if (expr.op === 'and') return left === true ? evaluate(expr.right, values) === true : false;
  if (expr.op === 'or') return left === true ? true : evaluate(expr.right, values) === true;
  const right = evaluate(expr.right, values);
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

function finite(value: number): number | null {
  return Number.isFinite(value) ? value : null;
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

function call(
  expr: Extract<Expr, { kind: 'call' }>,
  values: Readonly<Record<string, ParamValue>>,
): ParamValue {
  const fn = MATH[expr.name];
  if (fn === undefined) throw new ExpressionError(`calls ${expr.name}(), which needs the play`);
  const args = expr.args.map((arg) => evaluate(arg, values));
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
  try {
    return evaluate(parseExpression(enabledIf), values) !== false;
  } catch (error) {
    if (error instanceof ExpressionError) return true;
    throw error;
  }
}
