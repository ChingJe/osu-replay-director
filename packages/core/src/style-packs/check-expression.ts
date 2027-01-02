/**
 * Type-checks a parsed expression for a style pack: every name it reads must be open to the
 * pack's kind of element, every operator and function gets the types it takes, and variables
 * must not depend on themselves. It also records which values and events the expression uses,
 * from which the application derives what a pack needs (`needs`).
 */

import {
  ENDS,
  EVENTS,
  OWN_VALUES,
  THEME_INFO,
  TRANSITION_VALUES,
  isSceneType,
  isThumbnailType,
} from './catalogue.ts';
import type { ExprType } from './catalogue.ts';
import { VALUES } from './catalogue-values.ts';
import {
  BACK_OVERSHOOT_MAX,
  CURSOR_SMOOTH_MAX_MS,
  EASING_CALLS,
  EASING_NAMES,
  FUNCTIONS,
  RADIAL_SHAPE,
  STOP_FUNCTION,
} from './catalogue-functions.ts';
import { STYLE_PACK_LIMITS } from '../styles/style-pack-limits.ts';
import { checkFieldName, joinSources, requireListScope } from './check-lists.ts';
import type { ExprScope, Usage } from './check-scope.ts';
import { ExpressionError } from './expression.ts';
import type { Expr } from './expression.ts';
import { colourOfHex } from './run/values.ts';
import { SCENE_GENERAL_VALUES, sceneName } from './scene-names.ts';
import { sidedName } from './sided-names.ts';
import { sidedSceneName } from './sided-scene-names.ts';
import { THUMBNAIL_GENERAL_VALUES, thumbnailName } from './thumbnail-names.ts';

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

/** Notes that the item of a repeat or polygon over `list` reads `name` (`item.pp`). */
function noteItemRead(usage: Usage, list: string, name: string): void {
  const names = usage.items.get(list);
  if (names === undefined) usage.items.set(list, new Set([name]));
  else names.add(name);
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
  if (name.startsWith('box.') && OWN_VALUES[name] !== undefined) return OWN_VALUES[name].type;
  if (ENDS.includes(name)) {
    if (scope.ends !== true) {
      throw new ExpressionError(`reads "${name}" outside the before and after points of a polygon`);
    }
    return 'number';
  }
  const theme = THEME_INFO[name];
  if (theme !== undefined) {
    if (theme.since !== undefined) usage.since.set(name, theme.since);
    return theme.type;
  }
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
    const since = scope.repeat.since?.[name.slice('item.'.length)];
    if (since !== undefined) usage.since.set(name, since);
    if (scope.repeat.list !== null) noteItemRead(usage, scope.repeat.list, name);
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
  const thumbnail = isThumbnailType(scope.elementType);
  if (scene && sidedName(name) !== null && scope.twoPlays !== true) {
    throw new ExpressionError(`reads "${name}", but the pack does not say "plays": 2`);
  }
  const sceneValue = scene
    ? (sceneName(name) ?? sidedSceneName(name))
    : thumbnail
      ? thumbnailName(name)
      : undefined;
  if (sceneValue !== undefined) {
    usage.values.add(name);
    if (sceneValue.need !== undefined)
      for (const need of [sceneValue.need].flat()) usage.needs.add(need);
    if ('since' in sceneValue && sceneValue.since !== undefined) {
      usage.since.set(name, sceneValue.since);
    }
    return sceneValue.type;
  }
  const info = VALUES[name];
  if (info === undefined) {
    if ((EASING_NAMES as readonly string[]).includes(name)) return 'easing';
    throw new ExpressionError(`"${name}" is not a value a style pack can read`);
  }
  if (scene && !SCENE_GENERAL_VALUES.has(name)) {
    throw new ExpressionError(`"${name}" is a value of the play, not of a scene`);
  }
  if (thumbnail && !THUMBNAIL_GENERAL_VALUES.has(name)) {
    throw new ExpressionError(
      `"${name}" is a value of the play, not of a thumbnail (its texts are the token.… values)`,
    );
  }
  if (info.scope !== 'general' && info.scope !== scope.elementType) {
    throw new ExpressionError(
      `"${name}" is not a value of the ${scope.elementType} element (it belongs to the ${info.scope} element)`,
    );
  }
  if (name.startsWith('follow.') && scope.follow !== true) {
    throw new ExpressionError(`reads "${name}", but the pack does not declare follow`);
  }
  if (info.since !== undefined) usage.since.set(name, info.since);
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
    throw new ExpressionError('has a colour stop outside a gradient');
  }
  const signature = FUNCTIONS[name];
  if (signature === undefined)
    throw new ExpressionError(`"${name}" is not a function a style pack can call`);
  if (signature.since !== undefined) usage.since.set(`${name}()`, signature.since);
  const followsClock = name === 'transition' || name === 'since' || name === 'cursorSmooth';
  if ((scope.paramsOnly === true || scope.history !== undefined) && followsClock) {
    throw new ExpressionError(`calls ${name}(), which is not available here`);
  }
  if (name === 'linear-gradient') return checkGradient(args, scope, usage);
  if (name === 'radial-gradient') return checkRadialGradient(args, scope, usage);
  if (name === 'transition' && isSceneType(scope.elementType)) {
    throw new ExpressionError(
      'calls transition(), which glides a value of the play, not of a scene',
    );
  }
  if (followsClock && isThumbnailType(scope.elementType)) {
    throw new ExpressionError(`calls ${name}(), but a thumbnail is a still picture with no time`);
  }
  if (name === 'cursorSmooth') return checkCursorSmooth(args, scope);
  if (name === 'since') {
    const [event] = args;
    if (args.length !== 1 || event?.kind !== 'name' || EVENTS[event.name] === undefined) {
      throw new ExpressionError('calls since() without the name of an event');
    }
    if (isSceneType(scope.elementType) && EVENTS[event.name]!.scenes !== true) {
      throw new ExpressionError(`"${event.name}" is an event of the play, not of a scene`);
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
  if (name === 'match') return checkMatch(args, scope, usage);
  if (name === 'length') return checkLength(args, scope, usage);
  if (name === 'slice') return checkSlice(args, scope, usage);
  if (name === 'take') return checkTake(args, scope, usage);
  if (name === 'bins') return checkBins(args, scope, usage);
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

/** A count or a separator written out in the pack must be one the function can use. */
function checkConstantCount(name: string, args: readonly Expr[]): void {
  if (name === 'ease') {
    const easing = args[1];
    const written =
      (easing?.kind === 'name' && (EASING_NAMES as readonly string[]).includes(easing.name)) ||
      (easing?.kind === 'call' && (EASING_CALLS as readonly string[]).includes(easing.name));
    if (!written) {
      throw new ExpressionError('calls ease() with an easing that is not written out');
    }
    return;
  }
  if (name === 'in-back' || name === 'out-back' || name === 'in-out-back') {
    const overshoot = literalNumber(args[0]);
    if (overshoot === null || overshoot < 0 || overshoot > BACK_OVERSHOOT_MAX) {
      throw new ExpressionError(
        `calls ${name}() with an overshoot that is not a number written out from 0 to ${BACK_OVERSHOOT_MAX}`,
      );
    }
    return;
  }
  if (name === 'thousands') {
    const separator = args[1];
    if (
      separator?.kind === 'str' &&
      Array.from(separator.value).length > STYLE_PACK_LIMITS.separatorChars
    ) {
      throw new ExpressionError(
        `calls thousands() with a separator of more than ${STYLE_PACK_LIMITS.separatorChars} characters`,
      );
    }
    return;
  }
  if (name !== 'ellipsis' && name !== 'initials') return;
  const count = literalNumber(args[1]);
  if (count === null) return;
  const [low, high] =
    name === 'initials' ? [1, STYLE_PACK_LIMITS.initialsWords] : [1, Number.POSITIVE_INFINITY];
  if (!Number.isInteger(count) || count < low || count > high) {
    throw new ExpressionError(
      high === Number.POSITIVE_INFINITY
        ? `calls ${name}() with a length that is not a whole number of 1 or more`
        : `calls ${name}() with a count that is not a whole number from ${low} to ${high}`,
    );
  }
}

/** `cursorSmooth('x', ms)`: an axis and a length written out, of a play's element. */
function checkCursorSmooth(args: readonly Expr[], scope: ExprScope): ExprType {
  if (isSceneType(scope.elementType)) {
    throw new ExpressionError(
      'calls cursorSmooth(), which follows the cursor of the play, not of a scene',
    );
  }
  if (args.length !== 2) {
    throw new ExpressionError(`calls cursorSmooth() with ${args.length} arguments`);
  }
  const [axis, ms] = args;
  if (axis?.kind !== 'str' || (axis.value !== 'x' && axis.value !== 'y')) {
    throw new ExpressionError(
      "calls cursorSmooth() with an axis that is not 'x' or 'y' written out",
    );
  }
  const length = literalNumber(ms);
  const inTime = ms?.kind === 'num' && (ms.unit === null || ms.unit === 'ms' || ms.unit === 's');
  if (!inTime || length === null || !(length > 0) || length > CURSOR_SMOOTH_MAX_MS) {
    throw new ExpressionError(
      `calls cursorSmooth() with a length that is not a number of ms written out, above 0 and at most ${CURSOR_SMOOTH_MAX_MS}`,
    );
  }
  return 'number';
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

/** The first argument of a list function: a list value (a null literal is let through). */
function checkListArg(name: string, args: readonly Expr[], scope: ExprScope, usage: Usage): void {
  const type = check(args[0]!, scope, usage);
  if (type !== 'list' && type !== 'null') {
    throw new ExpressionError(`calls ${name}() with ${describe(type)} where a list is wanted`);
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

/** `bins(list, n)`: the list cut into at most `n` bins (a list is built, see `requireListScope`). */
function checkBins(args: readonly Expr[], scope: ExprScope, usage: Usage): ExprType {
  if (args.length !== 2) throw new ExpressionError(`calls bins() with ${args.length} arguments`);
  requireListScope('bins', scope);
  checkListArg('bins', args, scope, usage);
  checkNumberArg('bins', args, 1, scope, usage);
  const count = literalNumber(args[1]);
  if (count !== null && (!Number.isInteger(count) || count < 1 || count > STYLE_PACK_LIMITS.bins)) {
    throw new ExpressionError(
      `calls bins() with a count that is not a whole number from 1 to ${STYLE_PACK_LIMITS.bins}`,
    );
  }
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

/** The type, and a name to tell it by, of a key of `match` written out; null for anything else. */
function matchKey(expr: Expr): { type: ExprType; id: string } | null {
  switch (expr.kind) {
    case 'num':
      return { type: 'number', id: String(expr.value) };
    case 'str':
      return { type: 'text', id: expr.value };
    case 'bool':
      return { type: 'boolean', id: String(expr.value) };
    case 'colour': {
      const colour = colourOfHex(expr.value);
      return colour === null
        ? null
        : { type: 'colour', id: `${colour.r},${colour.g},${colour.b},${colour.a}` };
    }
    case 'unary': {
      const inner = expr.op === '-' && expr.arg.kind === 'num' ? matchKey(expr.arg) : null;
      return inner === null ? null : { type: 'number', id: `-${inner.id}` };
    }
    default:
      return null;
  }
}

/**
 * `match(x, k1, v1, …, otherwise)`: a value, 1 to `STYLE_PACK_LIMITS.matchCases` pairs of a key
 * and a result, and the result for any other value. The keys are written out, none twice, and
 * have the type of `x`; the results are of one type (not lists).
 */
function checkMatch(args: readonly Expr[], scope: ExprScope, usage: Usage): ExprType {
  const cases = (args.length - 2) / 2;
  if (args.length < 4 || args.length % 2 !== 0 || cases > STYLE_PACK_LIMITS.matchCases) {
    throw new ExpressionError(
      `calls match() with ${args.length} arguments (a value, 1 to ${STYLE_PACK_LIMITS.matchCases} pairs of a key and a result, and a result for the rest)`,
    );
  }
  const subject = check(args[0]!, scope, usage);
  const seen = new Set<string>();
  const results: ExprType[] = [];
  for (let at = 1; at + 1 < args.length; at += 2) {
    const key = matchKey(args[at]!);
    if (key === null) {
      throw new ExpressionError(
        'calls match() with a key that is not a number, text, true or false, or colour written out',
      );
    }
    if (!fits(subject, key.type)) {
      throw new ExpressionError(
        `calls match() on ${describe(subject)} with a key that is ${key.type}`,
      );
    }
    const identity = `${key.type}:${key.id}`;
    if (seen.has(identity)) throw new ExpressionError('calls match() with a key twice');
    seen.add(identity);
    results.push(check(args[at + 1]!, scope, usage));
  }
  results.push(check(args[args.length - 1]!, scope, usage));
  let joined: ExprType = 'null';
  for (const type of results) {
    const next = unify(joined, type);
    if (next === null) {
      throw new ExpressionError(
        `calls match() with results of different types (${describe(joined)} and ${describe(type)})`,
      );
    }
    joined = next;
  }
  if (joined === 'list') throw new ExpressionError('calls match() with results that are lists');
  return joined;
}

/** Checks the colour stops of a gradient (each a colour, with a position that is a number). */
function checkStops(name: string, stops: readonly Expr[], scope: ExprScope, usage: Usage): void {
  if (stops.length < 2) throw new ExpressionError(`calls ${name}() with fewer than two colours`);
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
}

function checkGradient(args: readonly Expr[], scope: ExprScope, usage: Usage): ExprType {
  const [angle, ...stops] = args;
  if (angle === undefined || !fits(check(angle, scope, usage), 'number')) {
    throw new ExpressionError('calls linear-gradient() without an angle first');
  }
  checkStops('linear-gradient', stops, scope, usage);
  return 'gradient';
}

/** `radial-gradient(circle, stops…)`: the shape is the word `circle`, which is no value. */
function checkRadialGradient(args: readonly Expr[], scope: ExprScope, usage: Usage): ExprType {
  const [shape, ...stops] = args;
  if (shape?.kind !== 'name' || shape.name !== RADIAL_SHAPE) {
    throw new ExpressionError(`calls radial-gradient() without "${RADIAL_SHAPE}" first`);
  }
  checkStops('radial-gradient', stops, scope, usage);
  return 'gradient';
}

/** The type of `expr` in `scope`; throws {@link ExpressionError} when it is not sound. */
export function typeOf(expr: Expr, scope: ExprScope, usage: Usage): ExprType {
  return check(expr, scope, usage);
}
