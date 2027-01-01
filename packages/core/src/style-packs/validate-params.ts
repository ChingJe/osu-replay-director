/**
 * Checks a pack's `params` (the options its user sets in the inspector). A parameter is an
 * `OptionSpec` with a few more optional fields (`group`, `help`, `enabledIf`); each default
 * must be a value the parameter accepts, with the same rules stored option values follow.
 */

import { isPlainObject } from '../field-checks.ts';
import { IMAGE_TYPES } from '../images/image-info.ts';
import { TEXT_PURPOSES } from '../text-template.ts';
import { BOARD_SCORES_FROM_KEY } from '../widgets/board-query.ts';
import { isLeaderboardFilterKey } from './leaderboard-filter-options.ts';
import { OPTION_KEY, acceptsValue } from '../styles/option-schema.ts';
import { dict } from './catalogue.ts';
import type { ExprType } from './catalogue.ts';
import { STYLE_PACK_LIMITS } from '../styles/style-pack-limits.ts';
import type { PackContext } from './pack-context.ts';
import { paramSpec } from './param-spec.ts';
import { LEFT_PLAY_KEY } from '../styles/comparison-option.ts';
import { FORMAT_VERSION_6 } from './types.ts';
import type { StyleParam } from './types.ts';

const COMMON_KEYS = ['key', 'kind', 'label', 'default', 'group', 'help', 'enabledIf', 'under'];

const KIND_KEYS: Readonly<Record<string, readonly string[]>> = dict<readonly string[]>({
  number: ['min', 'max', 'step', 'unit'],
  colour: [],
  enum: ['choices'],
  boolean: [],
  text: ['maxLength'],
  template: ['maxLength', 'purpose'],
  font: [],
  image: ['choices'],
  asset: ['types'],
});

/** The type `var(--key)` has for a parameter of each kind. */
const PARAM_TYPES: Readonly<Record<string, ExprType>> = dict<ExprType>({
  number: 'number',
  colour: 'colour',
  enum: 'text',
  boolean: 'boolean',
  text: 'text',
  template: 'text',
  font: 'font',
  image: 'image',
  asset: 'image',
});

function text(
  context: PackContext,
  path: string,
  value: unknown,
  max: number,
  required: boolean,
): void {
  if (value === undefined && !required) return;
  if (typeof value !== 'string' || value.trim() === '' || value.length > max) {
    context.report(path, `must be a text of 1 to ${max} characters`);
  }
}

/** The values of an enum parameter's choices that are texts (what a malformed list leaves). */
function enumValues(choices: unknown): string[] {
  if (!Array.isArray(choices)) return [];
  return choices.flatMap((choice) =>
    isPlainObject(choice) && typeof choice.value === 'string' ? [choice.value] : [],
  );
}

/** First pass: registers every parameter's key and type, so that expressions can read them. */
export function registerParams(context: PackContext, params: unknown): void {
  if (!Array.isArray(params)) return;
  for (const param of params) {
    if (!isPlainObject(param)) continue;
    const { key, kind } = param;
    if (typeof key === 'string' && typeof kind === 'string' && PARAM_TYPES[kind] !== undefined) {
      context.params.set(key, PARAM_TYPES[kind]!);
      if (kind === 'enum') context.enumChoices.set(key, enumValues(param.choices));
    }
  }
}

/** Second pass: checks each parameter. */
export function checkParams(context: PackContext, params: unknown): void {
  if (params === undefined) return;
  if (!Array.isArray(params) || params.length > STYLE_PACK_LIMITS.params) {
    context.report('params', `must be a list of at most ${STYLE_PACK_LIMITS.params} parameters`);
    return;
  }
  const keys = new Set<string>();
  params.forEach((param: unknown, index) => {
    const path = `params[${index}]`;
    if (!isPlainObject(param)) {
      context.report(path, 'must be an object');
      return;
    }
    checkParam(context, param, path, keys);
  });
}

function checkParam(
  context: PackContext,
  param: Record<string, unknown>,
  path: string,
  keys: Set<string>,
): void {
  const { key, kind } = param;
  if (typeof key !== 'string' || !OPTION_KEY.test(key)) {
    context.report(
      `${path}.key`,
      'must start with a lower-case letter and use letters and digits (up to 32)',
    );
  } else if (keys.has(key)) {
    context.report(`${path}.key`, `"${key}" is used by another parameter`);
  } else if (
    context.elementType === 'leaderboard' &&
    (isLeaderboardFilterKey(key) || key === BOARD_SCORES_FROM_KEY)
  ) {
    context.report(`${path}.key`, `"${key}" is a setting every leaderboard has already`);
  } else if (context.elementType === 'comparison' && key === LEFT_PLAY_KEY) {
    context.report(`${path}.key`, `"${key}" is a setting every comparison has already`);
  } else if (context.twoPlays && key === LEFT_PLAY_KEY) {
    context.report(`${path}.key`, `"${key}" is a setting every card of two plays has already`);
  } else if (context.varSources.has(key)) {
    context.report(`${path}.key`, `"${key}" is also the name of a variable`);
  } else {
    keys.add(key);
  }
  if (typeof kind !== 'string' || KIND_KEYS[kind] === undefined) {
    context.report(`${path}.kind`, `must be one of ${Object.keys(KIND_KEYS).join(', ')}`);
    return;
  }
  const allowed = [...COMMON_KEYS, ...KIND_KEYS[kind]!];
  for (const name of Object.keys(param)) {
    if (!allowed.includes(name))
      context.report(`${path}.${name}`, `is not a property of a ${kind} parameter`);
  }
  text(context, `${path}.label`, param.label, STYLE_PACK_LIMITS.nameChars, true);
  text(context, `${path}.group`, param.group, STYLE_PACK_LIMITS.nameChars, false);
  text(context, `${path}.help`, param.help, STYLE_PACK_LIMITS.helpChars, false);
  checkPlace(context, param, path);
  if (!Object.hasOwn(param, 'default')) context.report(`${path}.default`, 'is required');
  const problem = kindProblem(context, param, kind, path);
  if (problem !== null) {
    context.report(problem.path, problem.message);
    return;
  }
  if (!Object.hasOwn(param, 'default')) return;
  const spec = paramSpec(param as unknown as StyleParam, [...context.fontIds]);
  // A pack's own default is a role or `#rrggbb`: the opacity of a fixed colour is a choice of the
  // person using the pack, not part of the pack format.
  const withOpacity =
    spec.kind === 'colour' &&
    typeof param.default === 'string' &&
    /^#[0-9a-f]{8}$/.test(param.default);
  if (withOpacity || !acceptsValue(spec, param.default)) {
    context.report(`${path}.default`, defaultProblem(spec, param.default));
  } else if (
    (spec.kind === 'font' || spec.kind === 'packFont') &&
    typeof param.default === 'string'
  ) {
    context.hasFont(`${path}.default`, param.default);
  }
}

function checkPlace(context: PackContext, param: Record<string, unknown>, path: string): void {
  if (!Object.hasOwn(param, 'under') || !context.has(`${path}.under`, FORMAT_VERSION_6)) return;
  if (param.under !== 'country') context.report(`${path}.under`, 'must be "country"');
  else if (param.kind === 'asset') {
    context.report(
      `${path}.under`,
      'cannot be used on an asset parameter: no file can be chosen there',
    );
  }
}

/** What is wrong with the kind-specific fields of a parameter; null when they are sound. */
function kindProblem(
  context: PackContext,
  param: Record<string, unknown>,
  kind: string,
  path: string,
): { path: string; message: string } | null {
  const bad = (field: string, message: string) => ({ path: `${path}.${field}`, message });
  switch (kind) {
    case 'number': {
      for (const field of ['min', 'max', 'step']) {
        if (typeof param[field] !== 'number' || !Number.isFinite(param[field])) {
          return bad(field, 'must be a number');
        }
      }
      if ((param.min as number) >= (param.max as number))
        return bad('max', 'must be larger than min');
      if ((param.step as number) <= 0) return bad('step', 'must be larger than 0');
      if (param.unit !== undefined && (typeof param.unit !== 'string' || param.unit.length > 8)) {
        return bad('unit', 'must be a text of at most 8 characters');
      }
      return null;
    }
    case 'enum': {
      const choices = param.choices;
      if (!Array.isArray(choices) || choices.length < 2)
        return bad('choices', 'needs two or more choices');
      const values = new Set<unknown>();
      for (const [index, choice] of choices.entries()) {
        const valid =
          isPlainObject(choice) &&
          Object.keys(choice).length === 2 &&
          typeof choice.value === 'string' &&
          choice.value !== '' &&
          typeof choice.label === 'string' &&
          choice.label !== '';
        if (!valid) return bad(`choices[${index}]`, 'must be { value, label }');
        values.add((choice as { value: unknown }).value);
      }
      return values.size === choices.length ? null : bad('choices', 'has a value twice');
    }
    case 'text':
    case 'template': {
      const max = param.maxLength;
      // A template may hold the text of a node that wraps; a plain text only what one line shows.
      const most =
        kind === 'template' ? STYLE_PACK_LIMITS.wrappedTextChars : STYLE_PACK_LIMITS.textChars;
      if (typeof max !== 'number' || !Number.isInteger(max) || max < 1 || max > most) {
        return bad('maxLength', `must be a whole number from 1 to ${most}`);
      }
      if (kind === 'template' && !(TEXT_PURPOSES as readonly unknown[]).includes(param.purpose)) {
        return bad('purpose', `must be one of ${TEXT_PURPOSES.join(', ')}`);
      }
      return null;
    }
    case 'image': {
      const choices = param.choices;
      if (
        !Array.isArray(choices) ||
        choices.length === 0 ||
        choices.some((id) => typeof id !== 'string')
      ) {
        return bad('choices', 'must be a non-empty list of images of the pack');
      }
      for (const [index, id] of (choices as string[]).entries()) {
        if (!context.assetIds.has(id))
          return bad(`choices[${index}]`, `"${id}" is not an image of the pack`);
        context.usedAssets.add(id);
      }
      return null;
    }
    case 'asset': {
      const types = param.types;
      const valid =
        Array.isArray(types) &&
        types.length > 0 &&
        new Set(types).size === types.length &&
        types.every((type) => (IMAGE_TYPES as readonly unknown[]).includes(type));
      if (!valid) {
        return bad('types', `must be a list of one or more of ${IMAGE_TYPES.join(', ')}`);
      }
      return !Object.hasOwn(param, 'default') || param.default === ''
        ? null
        : bad('default', "must be '' (no file is chosen yet)");
    }
    case 'font':
      for (const id of context.fontIds) context.usedFonts.add(id);
      return null;
    default:
      return null;
  }
}

function defaultProblem(spec: ReturnType<typeof paramSpec>, value: unknown): string {
  switch (spec.kind) {
    case 'number':
      return typeof value === 'number' &&
        Number.isFinite(value) &&
        (value < spec.min || value > spec.max)
        ? `${value} is outside ${spec.min}–${spec.max}`
        : `${JSON.stringify(value)} is not a value ${spec.min}–${spec.max} in steps of ${spec.step}`;
    case 'enum':
      return `${JSON.stringify(value)} is not one of the choices`;
    case 'colour':
      return 'must be accent, text, muted, surface or a #rrggbb colour';
    case 'font':
    case 'packFont':
      return 'must be a theme role, a shipped font or a font of the pack';
    case 'image':
      return 'must be one of the choices';
    case 'boolean':
      return 'must be true or false';
    case 'text':
    case 'template':
      return `must be a text of at most ${spec.maxLength} characters`;
    case 'asset':
      return 'is not a value this parameter accepts';
  }
}

/** Third pass: `enabledIf`, read after the variables are known (it reads parameters only). */
export function checkEnabledIf(context: PackContext, params: unknown): void {
  if (!Array.isArray(params)) return;
  params.forEach((param: unknown, index) => {
    if (!isPlainObject(param) || param.enabledIf === undefined) return;
    const path = `params[${index}].enabledIf`;
    if (typeof param.enabledIf !== 'string') {
      context.report(path, 'must be an expression');
      return;
    }
    const type = context.expression(path, param.enabledIf, context.scope({ paramsOnly: true }));
    if (type !== null && type !== 'boolean' && type !== 'null') {
      context.report(path, `is ${type}, where true or false is wanted`);
    }
  });
}
