/**
 * Type-checks a parsed expression for a style pack: every name it reads must be open to the
 * pack's kind of element, every operator and function gets the types it takes, and variables
 * must not depend on themselves. It also records which values and events the expression uses,
 * from which the application derives what a pack needs (`needs`).
 */

import type { StyledType } from '../styles/element-types.ts';
import type { StyleNeed } from '../styles/registry.ts';
import {
  EASING_NAMES,
  ENDS,
  EVENTS,
  FUNCTIONS,
  LIST_FIELDS,
  SCENE_VALUES,
  STOP_FUNCTION,
  THEME_NAMES,
  TRANSITION_VALUES,
  VALUES,
  isSceneType,
} from './catalogue.ts';
import type { ExprType } from './catalogue.ts';
import { STYLE_PACK_LIMITS } from './limits.ts';
import { ExpressionError } from './expression.ts';
import type { Expr } from './expression.ts';
import { SCENE_FIELD_TYPES } from './scene-values.ts';

/** What an expression is checked against. */
export interface ExprScope {
  /** The kind of element (or scene) the pack is for. */
  elementType: StyledType;
  /** The type of each parameter, by key. */
  params: ReadonlyMap<string, ExprType>;
  /** The type of each variable, by name; the checker resolves them on demand. */
  variable(name: string): ExprType | null | undefined;
  /**
   * Inside a `repeat`: the fields of an item (`item.offset`); null when `index`/`count` only.
   * `slot` is for a `repeat` that moves its items (`slot` is readable in its item).
   */
  repeat?: { item: Readonly<Record<string, ExprType>> | null; slot?: boolean };
  /** In the `before` and `after` points of a polygon: its first and last point (`first.x`). */
  ends?: boolean;
  /** Inside keyframes: what the events that trigger them carry, by field. */
  event?: Readonly<Record<string, ExprType>>;
  /** Only parameters may be read (`enabledIf`). */
  paramsOnly?: boolean;
  /**
   * The list value variable `name` holds (see `listSource`); null when it holds no list. Resolves
   * the variable on demand like `variable`.
   */
  variableList?(name: string): string | null;
  /** Whether an expression here may build a list (`slice`, `take`): variables and `each`. */
  lists?: boolean;
  /**
   * The places of a moving list are worked out from the list's record alone, so the `each` and
   * `key` of a `repeat` that moves its items (and the variables they read) may read only that
   * list value (`list`) and the parameters. Checks a variable the same way, once.
   */
  history?: { list: string; checkVariable(name: string): void };
}

/** What the expressions read, collected across a pack. */
export interface Usage {
  values: Set<string>;
  events: Set<string>;
  needs: Set<StyleNeed>;
}

export function newUsage(): Usage {
  return { values: new Set(), events: new Set(), needs: new Set() };
}

function describe(type: ExprType): string {
  return type === 'null' ? 'no value' : type;
}

/** Whether a value of `actual` fits where `expected` is wanted. */
export function fits(actual: ExprType, expected: ExprType): boolean {
  if (actual === 'null' || actual === expected) return true;
  return expected === 'gradient' && actual === 'colour';
}

function unify(a: ExprType, b: ExprType): ExprType | null {
  if (a === 'null') return b;
  if (b === 'null') return a;
  return a === b ? a : null;
}

function valueType(name: string, scope: ExprScope, usage: Usage): ExprType {
  if (scope.paramsOnly === true) {
    throw new ExpressionError(`reads "${name}", but only parameters can be read here`);
  }
  const own = name.startsWith('item.') || name === 'index' || name === 'count' || name === 'slot';
  if (scope.history !== undefined && !own && name !== scope.history.list) {
    throw new ExpressionError(
      `reads "${name}", but the places of a moving list can only depend on ${scope.history.list} and the parameters`,
    );
  }
  if (name === 'box.width' || name === 'box.height') return 'number';
  if (ENDS.includes(name)) {
    if (scope.ends !== true) {
      throw new ExpressionError(`reads "${name}" outside the before and after points of a polygon`);
    }
    return 'number';
  }
  const theme = THEME_NAMES[name];
  if (theme !== undefined) return theme;
  if (name === 'slot') {
    if (scope.repeat?.slot !== true) {
      throw new ExpressionError('reads "slot" outside the item of a repeat that moves its items');
    }
    return 'number';
  }
  if (name.startsWith('item.') || name === 'index' || name === 'count') {
    if (scope.repeat === undefined) throw new ExpressionError(`reads "${name}" outside a repeat`);
    if (name === 'index' || name === 'count') return 'number';
    const field = scope.repeat.item?.[name.slice('item.'.length)];
    if (field === undefined)
      throw new ExpressionError(`reads "${name}", which the repeated list does not have`);
    return field;
  }
  if (name.startsWith('event.')) {
    const field = scope.event?.[name.slice('event.'.length)];
    if (scope.event === undefined) throw new ExpressionError(`reads "${name}" outside keyframes`);
    if (field === undefined) {
      throw new ExpressionError(
        `reads "${name}", which the event that starts the animation does not carry`,
      );
    }
    return field;
  }
  const scene = isSceneType(scope.elementType);
  const sceneValue = scene ? (SCENE_VALUES[name] ?? SCENE_FIELD_TYPES[name]) : undefined;
  if (sceneValue !== undefined) return sceneValue;
  const info = VALUES[name];
  if (info === undefined) {
    if ((EASING_NAMES as readonly string[]).includes(name)) return 'easing';
    throw new ExpressionError(`"${name}" is not a value a style pack can read`);
  }
  if (info.scope !== 'general' && info.scope !== scope.elementType) {
    throw new ExpressionError(
      `"${name}" is not a value of the ${scope.elementType} element (it belongs to the ${info.scope} element)`,
    );
  }
  usage.values.add(name);
  if (info.need !== undefined) for (const need of [info.need].flat()) usage.needs.add(need);
  return info.type;
}

function check(expr: Expr, scope: ExprScope, usage: Usage): ExprType {
  switch (expr.kind) {
    case 'num':
      return 'number';
    case 'str':
      return 'text';
    case 'colour':
      return 'colour';
    case 'bool':
      return 'boolean';
    case 'null':
      return 'null';
    case 'name':
      return valueType(expr.name, scope, usage);
    case 'var': {
      const param = scope.params.get(expr.name);
      if (param !== undefined) return param;
      if (scope.paramsOnly === true) {
        throw new ExpressionError(`reads "--${expr.name}", but only parameters can be read here`);
      }
      const variable = scope.variable(expr.name);
      if (variable === undefined) {
        throw new ExpressionError(`"--${expr.name}" is not a parameter or a variable of the pack`);
      }
      scope.history?.checkVariable(expr.name);
      return variable ?? 'null';
    }
    case 'unary': {
      const arg = check(expr.arg, scope, usage);
      const want = expr.op === '-' ? 'number' : 'boolean';
      if (!fits(arg, want))
        throw new ExpressionError(`uses "${expr.op}" on ${describe(arg)}, not ${want}`);
      return want;
    }
    case 'cond': {
      const test = check(expr.test, scope, usage);
      if (!fits(test, 'boolean'))
        throw new ExpressionError(`has a condition that is ${describe(test)}, not boolean`);
      const then = check(expr.then, scope, usage);
      const otherwise = check(expr.otherwise, scope, usage);
      const joined = unify(then, otherwise);
      if (joined === null) {
        throw new ExpressionError(
          `has branches of different types (${describe(then)} and ${describe(otherwise)})`,
        );
      }
      if (joined === 'list') joinSources(expr.then, expr.otherwise, scope);
      return joined;
    }
    case 'binary':
      return checkBinary(expr, scope, usage);
    case 'call':
      return checkCall(expr, scope, usage);
  }
}

function checkBinary(
  expr: Extract<Expr, { kind: 'binary' }>,
  scope: ExprScope,
  usage: Usage,
): ExprType {
  const left = check(expr.left, scope, usage);
  const right = check(expr.right, scope, usage);
  const { op } = expr;
  if (op === '??') {
    const joined = unify(left, right);
    if (joined === null)
      throw new ExpressionError(`uses "??" on ${describe(left)} and ${describe(right)}`);
    if (joined === 'list') joinSources(expr.left, expr.right, scope);
    return joined;
  }
  if (op === 'and' || op === 'or') {
    if (!fits(left, 'boolean') || !fits(right, 'boolean')) {
      throw new ExpressionError(
        `uses "${op}" on ${describe(left)} and ${describe(right)}, not boolean`,
      );
    }
    return 'boolean';
  }
  if (op === '==' || op === '!=') {
    if (unify(left, right) === null) {
      throw new ExpressionError(`compares ${describe(left)} with ${describe(right)}`);
    }
    return 'boolean';
  }
  if (op === '+' && (left === 'text' || right === 'text')) {
    // Joining texts; a number is never turned into text implicitly (`fixed`, `thousands`, `pad`).
    if (!fits(left, 'text') || !fits(right, 'text')) {
      throw new ExpressionError(
        `uses "+" on ${describe(left)} and ${describe(right)}; write a number as text first (fixed, thousands, pad)`,
      );
    }
    return 'text';
  }
  if (!fits(left, 'number') || !fits(right, 'number')) {
    throw new ExpressionError(
      `uses "${op}" on ${describe(left)} and ${describe(right)}, not numbers`,
    );
  }
  return op === '<' || op === '<=' || op === '>' || op === '>=' ? 'boolean' : 'number';
}

function checkCall(
  expr: Extract<Expr, { kind: 'call' }>,
  scope: ExprScope,
  usage: Usage,
): ExprType {
  const { name, args } = expr;
  if (name === STOP_FUNCTION) {
    throw new ExpressionError('has a colour stop outside linear-gradient');
  }
  const signature = FUNCTIONS[name];
  if (signature === undefined)
    throw new ExpressionError(`"${name}" is not a function a style pack can call`);
  if (
    (scope.paramsOnly === true || scope.history !== undefined) &&
    (name === 'transition' || name === 'since')
  ) {
    throw new ExpressionError(`calls ${name}(), which is not available here`);
  }
  if (name === 'linear-gradient') return checkGradient(args, scope, usage);
  if (name === 'since') {
    const [event] = args;
    if (args.length !== 1 || event?.kind !== 'name' || EVENTS[event.name] === undefined) {
      throw new ExpressionError('calls since() without the name of an event');
    }
    usage.events.add(event.name);
    const need = EVENTS[event.name]!.need;
    if (need !== undefined) usage.needs.add(need);
    return 'number';
  }
  if (name === 'transition') {
    const [value] = args;
    const info = value?.kind === 'name' ? VALUES[value.name] : undefined;
    if (
      value?.kind !== 'name' ||
      info === undefined ||
      info.type !== 'number' ||
      (info.scope !== 'general' && info.scope !== scope.elementType)
    ) {
      throw new ExpressionError(
        'calls transition() on something that is not a number value of the element',
      );
    }
    if (!TRANSITION_VALUES.has(value.name)) {
      throw new ExpressionError(
        `calls transition() on ${value.name}, which changes continuously (allowed: ${[...TRANSITION_VALUES].join(', ')})`,
      );
    }
  }
  if (name === 'pick') return checkPick(args, scope, usage);
  if (name === 'length') return checkLength(args, scope, usage);
  if (name === 'slice') return checkSlice(args, scope, usage);
  if (name === 'take') return checkTake(args, scope, usage);
  if (name === 'indexOf') return checkIndexOf(args, scope, usage);
  const max =
    signature.variadicFrom === undefined ? signature.args.length : Number.POSITIVE_INFINITY;
  if (args.length < (signature.minArgs ?? signature.args.length) || args.length > max) {
    throw new ExpressionError(`calls ${name}() with ${args.length} arguments`);
  }
  checkConstantCount(name, args);
  args.forEach((arg, index) => {
    const want = signature.args[Math.min(index, signature.args.length - 1)]!;
    const got = check(arg, scope, usage);
    if (!fits(got, want)) {
      throw new ExpressionError(
        `calls ${name}() with ${describe(got)} where ${want} is wanted (argument ${index + 1})`,
      );
    }
  });
  return signature.result;
}

/** The number a literal argument is (a minus sign included); null for anything else. */
function literalNumber(expr: Expr | undefined): number | null {
  if (expr?.kind === 'num') return expr.value;
  if (expr?.kind === 'unary' && expr.op === '-' && expr.arg.kind === 'num') return -expr.arg.value;
  return null;
}

/** A count written as a number in the pack must be one the function can use. */
function checkConstantCount(name: string, args: readonly Expr[]): void {
  if (name !== 'ellipsis' && name !== 'initials') return;
  const count = literalNumber(args[1]);
  if (count === null) return;
  const [low, high] =
    name === 'initials' ? [1, STYLE_PACK_LIMITS.initialsMax] : [1, Number.POSITIVE_INFINITY];
  if (!Number.isInteger(count) || count < low || count > high) {
    throw new ExpressionError(
      high === Number.POSITIVE_INFINITY
        ? `calls ${name}() with a length that is not a whole number of 1 or more`
        : `calls ${name}() with a count that is not a whole number from ${low} to ${high}`,
    );
  }
}

/** `length(x)`: the characters of a text, or the items of a list value. */
function checkLength(args: readonly Expr[], scope: ExprScope, usage: Usage): ExprType {
  if (args.length !== 1) throw new ExpressionError(`calls length() with ${args.length} arguments`);
  const type = check(args[0]!, scope, usage);
  if (type !== 'text' && type !== 'list' && type !== 'null') {
    throw new ExpressionError(
      `calls length() with ${describe(type)} where text or a list is wanted`,
    );
  }
  return 'number';
}

/** Checks that argument `index` of `name()` (a call's argument list `args`) is a number. */
function checkNumberArg(
  name: string,
  args: readonly Expr[],
  index: number,
  scope: ExprScope,
  usage: Usage,
): void {
  const got = check(args[index]!, scope, usage);
  if (!fits(got, 'number')) {
    throw new ExpressionError(
      `calls ${name}() with ${describe(got)} where number is wanted (argument ${index + 1})`,
    );
  }
}

/** Refuses a list-building call where the expression may not hold a list. */
function requireListScope(name: string, scope: ExprScope): void {
  if (scope.lists !== true) {
    throw new ExpressionError(
      `calls ${name}() on a list here; a list can only be built in a variable or in the each of a repeat or polygon`,
    );
  }
}

/** The first argument of a list function: a list value (a null literal is let through). */
function checkListArg(name: string, args: readonly Expr[], scope: ExprScope, usage: Usage): void {
  const type = check(args[0]!, scope, usage);
  if (type !== 'list' && type !== 'null') {
    throw new ExpressionError(`calls ${name}() with ${describe(type)} where a list is wanted`);
  }
}

/**
 * The boolean field of the list that the text literal `expr` names (the third argument of `take`,
 * the second of `indexOf`).
 */
function checkFieldName(name: string, list: Expr, expr: Expr, scope: ExprScope): void {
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

/** `slice(x, start, end?)`: a text, or a list value (a list is built, see `requireListScope`). */
function checkSlice(args: readonly Expr[], scope: ExprScope, usage: Usage): ExprType {
  if (args.length < 2 || args.length > 3) {
    throw new ExpressionError(`calls slice() with ${args.length} arguments`);
  }
  const type = check(args[0]!, scope, usage);
  if (type !== 'text' && type !== 'list' && type !== 'null') {
    throw new ExpressionError(
      `calls slice() with ${describe(type)} where text or a list is wanted`,
    );
  }
  if (type === 'list') requireListScope('slice', scope);
  for (let at = 1; at < args.length; at++) checkNumberArg('slice', args, at, scope, usage);
  return type === 'list' ? 'list' : 'text';
}

/** `take(list, n, 'field'?)`: the first `n` items, the first with the field true kept among them. */
function checkTake(args: readonly Expr[], scope: ExprScope, usage: Usage): ExprType {
  if (args.length < 2 || args.length > 3) {
    throw new ExpressionError(`calls take() with ${args.length} arguments`);
  }
  requireListScope('take', scope);
  checkListArg('take', args, scope, usage);
  checkNumberArg('take', args, 1, scope, usage);
  if (args.length === 3) checkFieldName('take', args[0]!, args[2]!, scope);
  return 'list';
}

/** `indexOf(list, 'field')`: where the first item with the boolean field true is. */
function checkIndexOf(args: readonly Expr[], scope: ExprScope, usage: Usage): ExprType {
  if (args.length !== 2) throw new ExpressionError(`calls indexOf() with ${args.length} arguments`);
  checkListArg('indexOf', args, scope, usage);
  checkFieldName('indexOf', args[0]!, args[1]!, scope);
  return 'number';
}

/** `pick(i, a, b, …)`: an index and 2 to `STYLE_PACK_LIMITS.pickCandidates` candidates of one type. */
function checkPick(args: readonly Expr[], scope: ExprScope, usage: Usage): ExprType {
  if (args.length < 3 || args.length > STYLE_PACK_LIMITS.pickCandidates + 1) {
    throw new ExpressionError(
      `calls pick() with ${args.length} arguments (an index and 2 to ${STYLE_PACK_LIMITS.pickCandidates} candidates)`,
    );
  }
  const [index, ...candidates] = args;
  if (!fits(check(index!, scope, usage), 'number')) {
    throw new ExpressionError('calls pick() with an index that is not a number');
  }
  let joined: ExprType = 'null';
  for (const candidate of candidates) {
    const type = check(candidate, scope, usage);
    const next = unify(joined, type);
    if (next === null) {
      throw new ExpressionError(
        `calls pick() with candidates of different types (${describe(joined)} and ${describe(type)})`,
      );
    }
    joined = next;
  }
  return joined;
}

function checkGradient(args: readonly Expr[], scope: ExprScope, usage: Usage): ExprType {
  const [angle, ...stops] = args;
  if (angle === undefined || !fits(check(angle, scope, usage), 'number')) {
    throw new ExpressionError('calls linear-gradient() without an angle first');
  }
  if (stops.length < 2)
    throw new ExpressionError('calls linear-gradient() with fewer than two colours');
  for (const stop of stops) {
    const colour = stop.kind === 'call' && stop.name === STOP_FUNCTION ? stop.args[0]! : stop;
    if (stop.kind === 'call' && stop.name === STOP_FUNCTION) {
      if (!fits(check(stop.args[1]!, scope, usage), 'number')) {
        throw new ExpressionError('has a gradient stop position that is not a number');
      }
    }
    if (!fits(check(colour, scope, usage), 'colour')) {
      throw new ExpressionError('has a gradient stop that is not a colour');
    }
  }
  return 'gradient';
}

/**
 * The list value a list-typed expression comes from (`leaderboard.rows`): lists only come from
 * list values, so the fields of their items are the fields of that value (`LIST_FIELDS`). A
 * list value, a variable that holds one, `slice` and `take` of one, and a condition or `??`
 * between lists of one value have a source; anything else (or an expression that is not a
 * list) has none.
 */
export function listSource(expr: Expr, scope: ExprScope): string | null {
  switch (expr.kind) {
    case 'name':
      return VALUES[expr.name]?.type === 'list' ? expr.name : null;
    case 'var':
      return scope.params.has(expr.name) ? null : (scope.variableList?.(expr.name) ?? null);
    case 'cond':
      return joinSources(expr.then, expr.otherwise, scope);
    case 'binary':
      return expr.op === '??' ? joinSources(expr.left, expr.right, scope) : null;
    case 'call':
      return (expr.name === 'slice' || expr.name === 'take') && expr.args[0] !== undefined
        ? listSource(expr.args[0], scope)
        : null;
    default:
      return null;
  }
}

/** The source of two lists that a condition or `??` chooses between: they must be one value's. */
function joinSources(a: Expr, b: Expr, scope: ExprScope): string | null {
  const first = listSource(a, scope);
  const second = listSource(b, scope);
  if (first !== null && second !== null && first !== second) {
    throw new ExpressionError(
      `chooses between the lists ${first} and ${second}; both must be the same list`,
    );
  }
  return first ?? second;
}

/** The type of `expr` in `scope`; throws {@link ExpressionError} when it is not sound. */
export function typeOf(expr: Expr, scope: ExprScope, usage: Usage): ExprType {
  return check(expr, scope, usage);
}
