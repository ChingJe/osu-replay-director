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
  EVENTS,
  FUNCTIONS,
  SCENE_VALUES,
  STOP_FUNCTION,
  THEME_NAMES,
  TRANSITION_VALUES,
  VALUES,
  isSceneType,
} from './catalogue.ts';
import type { ExprType } from './catalogue.ts';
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
  /** Inside a `repeat`: the fields of an item (`item.offset`); null when `index`/`count` only. */
  repeat?: { item: Readonly<Record<string, ExprType>> | null };
  /** Inside keyframes: what the events that trigger them carry, by field. */
  event?: Readonly<Record<string, ExprType>>;
  /** Only parameters may be read (`enabledIf`). */
  paramsOnly?: boolean;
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
  if (name === 'box.width' || name === 'box.height') return 'number';
  const theme = THEME_NAMES[name];
  if (theme !== undefined) return theme;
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
  if (scope.paramsOnly === true && (name === 'transition' || name === 'since')) {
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
  const max =
    signature.variadicFrom === undefined ? signature.args.length : Number.POSITIVE_INFINITY;
  if (args.length < signature.args.length || args.length > max) {
    throw new ExpressionError(`calls ${name}() with ${args.length} arguments`);
  }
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

/** The type of `expr` in `scope`; throws {@link ExpressionError} when it is not sound. */
export function typeOf(expr: Expr, scope: ExprScope, usage: Usage): ExprType {
  return check(expr, scope, usage);
}
