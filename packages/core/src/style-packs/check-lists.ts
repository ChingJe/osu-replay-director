/**
 * What the type check of an expression knows about lists, apart from checking the expressions
 * themselves: where a list comes from (its source value, which decides the fields of its items),
 * where a list may be built, and which fields a list has. Lists come only from list values, so
 * the fields of an item are the fields of that value (`LIST_FIELDS`).
 */

import { VALUES } from './catalogue-values.ts';
import { LIST_FIELDS } from './catalogue-lists.ts';
import { SCENE_VALUES } from './scene-names.ts';
import { sidedName } from './sided-names.ts';
import { THUMBNAIL_VALUES } from './thumbnail-names.ts';
import type { ExprScope } from './check-scope.ts';
import { ExpressionError } from './expression.ts';
import type { Expr } from './expression.ts';

export function requireListScope(name: string, scope: ExprScope): void {
  if (scope.lists !== true) {
    throw new ExpressionError(
      `calls ${name}() on a list here; a list can only be built in a variable or in the each of a repeat or polygon`,
    );
  }
}

/**
 * The boolean field of the list that the text literal `expr` names (the third argument of `take`,
 * the second of `indexOf`).
 */
export function checkFieldName(name: string, list: Expr, expr: Expr, scope: ExprScope): void {
  if (expr.kind !== 'str') {
    throw new ExpressionError(`calls ${name}() with a field name that is not a text written out`);
  }
  const source = listSource(list, scope);
  const fields = source === null ? undefined : LIST_FIELDS[source];
  if (fields === undefined || fields[expr.value] !== 'boolean') {
    throw new ExpressionError(
      `calls ${name}() with "${expr.value}", which is not a boolean field of the list`,
    );
  }
}

/**
 * The list value a list-typed expression comes from (`leaderboard.rows`): lists only come from
 * list values, so the fields of their items are the fields of that value (`LIST_FIELDS`). A
 * list value, a variable that holds one, `slice`, `take` and `bins` of one, and a condition or `??`
 * between lists of one value have a source; anything else (or an expression that is not a
 * list) has none.
 */
export function listSource(expr: Expr, scope: ExprScope): string | null {
  switch (expr.kind) {
    case 'name': {
      // The list of a side is that list, of one of two plays.
      const name = sidedName(expr.name)?.name ?? expr.name;
      return VALUES[name]?.type === 'list' ||
        SCENE_VALUES[name] === 'list' ||
        THUMBNAIL_VALUES[name] === 'list'
        ? name
        : null;
    }
    case 'var':
      return scope.params.has(expr.name) ? null : (scope.variableList?.(expr.name) ?? null);
    case 'cond':
      return joinSources(expr.then, expr.otherwise, scope);
    case 'binary':
      return expr.op === '??' ? joinSources(expr.left, expr.right, scope) : null;
    case 'call':
      return (expr.name === 'slice' || expr.name === 'take' || expr.name === 'bins') &&
        expr.args[0] !== undefined
        ? listSource(expr.args[0], scope)
        : null;
    default:
      return null;
  }
}

/** The source of two lists that a condition or `??` chooses between: they must be one value's. */
export function joinSources(a: Expr, b: Expr, scope: ExprScope): string | null {
  const first = listSource(a, scope);
  const second = listSource(b, scope);
  if (first !== null && second !== null && first !== second) {
    throw new ExpressionError(
      `chooses between the lists ${first} and ${second}; both must be the same list`,
    );
  }
  return first ?? second;
}
