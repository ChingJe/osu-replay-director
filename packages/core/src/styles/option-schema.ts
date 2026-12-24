/**
 * The options of a style, declared as data. Each style lists its options (a number with a range
 * and a step, a colour, a choice, a switch, a text, a font, a text template); the inspector is
 * made from the list, so a new style needs no interface code, and stored values are checked and
 * completed against it (see {@link resolveOptions}).
 *
 * Values are plain JSON values (numbers, texts, true or false), so that layouts, export jobs and
 * layout presets store them as they are.
 */

import { ASSET_KEY } from '../asset-refs.ts';
import type { AssetType } from '../asset-refs.ts';
import { fail, isPlainObject } from '../field-checks.ts';
import { TEXT_PURPOSES } from '../text-template.ts';
import type { TextPurpose } from '../text-template.ts';
import { FONT_IDS, FONT_ROLES, isColourValue } from '../theme/theme.ts';
import type { ColourValue, FontId, FontRole } from '../theme/theme.ts';
import { isKeptKey } from './kept-options.ts';

/** An option's key: what values are stored under. */
export const OPTION_KEY = /^[a-z][a-zA-Z0-9]{0,31}$/;
/** Most options a style may have, and a stored set of values may hold. */
export const MAX_OPTIONS = 32;
/** Longest text or template option value, characters (a YouTube description fits). */
const MAX_OPTION_TEXT = 10_000;

interface OptionBase {
  key: string;
  /** What the inspector calls it, in English. */
  label: string;
  /** The inspector's section title for it; none: the style's own section. */
  group?: string;
  /** A hint shown on the label. */
  help?: string;
  /**
   * An expression of the style's options only (`var(--avatar)`, see the style pack format); the
   * row is greyed out while it is false.
   */
  enabledIf?: string;
  /** Stored only once somebody chooses it; what draws it decides what stands in until then. */
  unset?: true;
}

/**
 * A font option's value: a role of the theme (follows it), or one shipped font. A style pack's
 * font option also accepts the ids of the pack's own fonts (see `packFonts`).
 */
export type FontValue = FontRole | FontId;

/**
 * One option of a style.
 * - `number`: from `min` to `max` in steps of `step` from `min`; `unit` is shown after it (`px`,
 *   `%`, `ms`).
 * - `colour`: a {@link ColourValue}: a role of the theme or a fixed `#rrggbb` or `#rrggbbaa`.
 * - `enum`: one of `choices`.
 * - `boolean`: a switch.
 * - `text`: plain text of at most `maxLength` characters (no tokens).
 * - `font`: a {@link FontValue}.
 * - `packFont`: a {@link FontValue}, or one of the fonts of the style's own pack (`packFonts`, by
 *   id).
 * - `image`: one of the style pack's pictures (`choices`, by id).
 * - `template`: text with tokens (see `formatTemplate`) for `purpose`.
 * - `asset`: a file of the library (a picture, a video) by the SHA-256 of its content, of one of
 *   the `types` (empty: none chosen yet). Layout presets pack the files their asset options
 *   name.
 */
export type OptionSpec =
  | (OptionBase & {
      kind: 'number';
      default: number;
      min: number;
      max: number;
      step: number;
      unit?: string;
    })
  | (OptionBase & { kind: 'colour'; default: ColourValue })
  | (OptionBase & {
      kind: 'enum';
      default: string;
      choices: readonly { value: string; label: string }[];
    })
  | (OptionBase & { kind: 'boolean'; default: boolean })
  | (OptionBase & { kind: 'text'; default: string; maxLength: number })
  | (OptionBase & { kind: 'font'; default: FontValue })
  | (OptionBase & { kind: 'packFont'; default: string; packFonts: readonly string[] })
  | (OptionBase & { kind: 'image'; default: string; choices: readonly string[] })
  | (OptionBase & { kind: 'template'; default: string; maxLength: number; purpose: TextPurpose })
  | (OptionBase & { kind: 'asset'; default: ''; types: readonly AssetType[] });

export type OptionSchema = readonly OptionSpec[];
export type OptionValue = number | string | boolean;
/** A style's option values by key. */
export type OptionValues = Readonly<Record<string, OptionValue>>;

/** Why a stored value was not used: no such option, or a value the option does not accept. */
export interface OptionIssue {
  key: string;
  problem: 'unknown' | 'invalid';
}

const STEP_TOLERANCE = 1e-9;

/** Whether `value` is one the option accepts. */
export function acceptsValue(spec: OptionSpec, value: unknown): boolean {
  switch (spec.kind) {
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return false;
      if (value < spec.min || value > spec.max) return false;
      const steps = (value - spec.min) / spec.step;
      return Math.abs(steps - Math.round(steps)) < STEP_TOLERANCE * Math.max(1, Math.abs(steps));
    }
    case 'colour':
      return isColourValue(value);
    case 'enum':
      return spec.choices.some((choice) => choice.value === value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'text':
    case 'template':
      return typeof value === 'string' && value.length <= spec.maxLength && !value.includes('\0');
    case 'asset':
      return value === '' || (typeof value === 'string' && ASSET_KEY.test(value));
    case 'font':
      return (
        typeof value === 'string' &&
        ((FONT_ROLES as readonly string[]).includes(value) ||
          (FONT_IDS as readonly string[]).includes(value))
      );
    case 'packFont':
      return (
        typeof value === 'string' &&
        ((FONT_ROLES as readonly string[]).includes(value) ||
          (FONT_IDS as readonly string[]).includes(value) ||
          spec.packFonts.includes(value))
      );
    case 'image':
      return typeof value === 'string' && spec.choices.includes(value);
  }
}

/** Every option at its default, but those that wait to be chosen (`OptionBase.unset`). */
export function defaultOptions(schema: OptionSchema): Record<string, OptionValue> {
  return Object.fromEntries(
    schema.filter((spec) => spec.unset !== true).map((spec) => [spec.key, spec.default]),
  );
}

/** The defaults of the options that {@link defaultOptions} leaves out. */
export function unsetOptions(schema: OptionSchema): Record<string, OptionValue> {
  return Object.fromEntries(
    schema.filter((spec) => spec.unset === true).map((spec) => [spec.key, spec.default]),
  );
}

/**
 * `values` checked against `schema` and completed: an option without a valid value takes its
 * default, or none (`OptionBase.unset`); values of options the schema does not have are dropped. Each value not used is
 * reported, so that a stored layout made by another version (or for another style) still
 * loads, and the user is told what changed. `values` that is not an object counts as empty.
 */
export function resolveOptions(
  schema: OptionSchema,
  values: unknown,
): { values: OptionValues; issues: OptionIssue[] } {
  const given = isPlainObject(values) ? values : {};
  const issues: OptionIssue[] = [];
  const resolved = defaultOptions(schema);
  for (const [key, value] of Object.entries(given)) {
    const spec = schema.find((entry) => entry.key === key);
    if (spec === undefined) {
      // What a clip keeps for another version of its style is not a value that was lost.
      if (!isKeptKey(key)) issues.push({ key, problem: 'unknown' });
    } else if (acceptsValue(spec, value)) resolved[key] = value as OptionValue;
    else issues.push({ key, problem: 'invalid' });
  }
  return { values: resolved, issues };
}

/**
 * Throws `Invalid` unless `value` holds exactly the options of `schema`, each valid (strict, for
 * resolved data such as export jobs). Every option must be given: a job carries its values, so
 * that a later version changing a style's defaults does not change how a queued job renders.
 */
export function checkOptionValues(schema: OptionSchema, value: unknown, path: string): void {
  checkOptionShape(value, path);
  const values = value as Record<string, unknown>;
  for (const [key, entry] of Object.entries(values)) {
    const spec = schema.find((option) => option.key === key);
    if (spec === undefined) fail(`${path}.${key}`, 'an option of the style');
    if (!acceptsValue(spec, entry)) fail(`${path}.${key}`, `a valid ${spec.kind} option`);
  }
  for (const spec of schema) {
    if (!Object.hasOwn(values, spec.key)) fail(`${path}.${spec.key}`, 'present');
  }
}

/**
 * Throws `Invalid` when `values` (already of the shape `checkOptionShape` accepts) gives an
 * option of `schema` a value it does not accept. Options the schema does not have are let pass
 * (a style from another version: they are dropped when the values are resolved); with no schema
 * (a style this version does not have) every value passes.
 */
export function checkKnownOptionValues(
  schema: OptionSchema | undefined,
  values: Readonly<Record<string, unknown>>,
  path: string,
): void {
  if (schema === undefined) return;
  for (const [key, entry] of Object.entries(values)) {
    const spec = schema.find((option) => option.key === key);
    if (spec !== undefined && !acceptsValue(spec, entry)) {
      fail(`${path}.${key}`, `a valid ${spec.kind} option`);
    }
  }
}

/**
 * Throws `Invalid` unless `value` is a set of option values of any style: at most
 * {@link MAX_OPTIONS} keys of the option key form, each a finite number, true or false, or a
 * text of at most {@link MAX_OPTION_TEXT} characters (for stored data whose style may be one
 * this version does not have; see {@link resolveOptions}).
 */
export function checkOptionShape(value: unknown, path: string): void {
  if (!isPlainObject(value) || Reflect.ownKeys(value).length > MAX_OPTIONS) {
    fail(path, `an object of at most ${MAX_OPTIONS} options`);
  }
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || !OPTION_KEY.test(key)) fail(path, 'keyed by option keys');
    const entry = value[key];
    const ok =
      typeof entry === 'boolean' ||
      (typeof entry === 'number' && Number.isFinite(entry)) ||
      (typeof entry === 'string' && entry.length <= MAX_OPTION_TEXT && !entry.includes('\0'));
    if (!ok) fail(`${path}.${key}`, 'a number, true, false or a text');
  }
}

/**
 * What is wrong with a schema itself (a programming error of a style, found by the registry's
 * tests): keys not unique or not of the key form, a range or step that makes no sense, a default
 * the option does not accept, choices not unique. Null when it is sound.
 */
export function schemaProblem(schema: OptionSchema): string | null {
  if (schema.length > MAX_OPTIONS) return `more than ${MAX_OPTIONS} options`;
  const keys = new Set<string>();
  for (const spec of schema) {
    if (!OPTION_KEY.test(spec.key)) return `option key ${spec.key} is not of the key form`;
    if (keys.has(spec.key)) return `option ${spec.key} is listed twice`;
    keys.add(spec.key);
    if (
      spec.kind === 'number' &&
      !(
        Number.isFinite(spec.min) &&
        Number.isFinite(spec.max) &&
        Number.isFinite(spec.step) &&
        spec.min < spec.max &&
        spec.step > 0
      )
    ) {
      return `option ${spec.key} has no range`;
    }
    if (spec.kind === 'enum') {
      const values = spec.choices.map((choice) => choice.value);
      if (values.length < 2 || new Set(values).size !== values.length) {
        return `option ${spec.key} needs two or more different choices`;
      }
    }
    if ((spec.kind === 'text' || spec.kind === 'template') && spec.maxLength > MAX_OPTION_TEXT) {
      return `option ${spec.key} allows texts longer than ${MAX_OPTION_TEXT}`;
    }
    if (spec.kind === 'template' && !TEXT_PURPOSES.includes(spec.purpose)) {
      return `option ${spec.key} has no purpose`;
    }
    if (spec.kind === 'image' && spec.choices.length === 0) {
      return `option ${spec.key} offers no picture`;
    }
    if (spec.kind === 'asset' && spec.types.length === 0) {
      return `option ${spec.key} accepts no kind of file`;
    }
    if (!acceptsValue(spec, spec.default)) return `option ${spec.key} has an invalid default`;
  }
  return null;
}
