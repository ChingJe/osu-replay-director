/**
 * The building blocks of the strict checks of data from outside (export jobs, layout presets,
 * layouts): a value is accepted only with exactly the fields listed, each of the right kind and
 * in range; nothing is filled in or clamped. A check throws {@link Invalid} at the first wrong
 * field, with the field's path, and {@link firstProblem} turns that into the text the callers
 * report (`video.fps must be one of 30, 60, 120, 240`).
 */

/** Thrown inside a check; carries the path of the first field that is wrong. */
export class Invalid extends Error {}

export type Fields = Record<string, unknown>;

/**
 * A plain object: not null, not an array, and made by an object literal or `JSON.parse` (no class
 * instance), as the checks of data from outside accept.
 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * True for an MD5 digest as the library stores and compares them: 32
 * lower-case hexadecimal digits (`DifficultyInfo.md5`, `ReplayInfo.beatmapMd5`).
 */
export function isMd5Hex(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);
}

export function fail(path: string, expected: string): never {
  throw new Invalid(`${path} must be ${expected}`);
}

/**
 * Runs `check`; null when it passes, else the problem of the first wrong field. Errors other
 * than {@link Invalid} are not the data's fault and propagate.
 */
export function firstProblem(check: () => void): string | null {
  try {
    check();
    return null;
  } catch (error) {
    if (error instanceof Invalid) return error.message;
    throw error;
  }
}

/** `value` as an object with exactly `keys` (and `optional` ones if present). */
export function object(
  value: unknown,
  path: string,
  keys: readonly string[],
  optional: readonly string[] = [],
): Fields {
  if (!isPlainObject(value)) fail(path, 'an object');
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || (!keys.includes(key) && !optional.includes(key))) {
      fail(path, `an object with the fields ${keys.join(', ')}`);
    }
  }
  for (const key of keys) if (!Object.hasOwn(value, key)) fail(`${path}.${key}`, 'present');
  return value;
}

/**
 * `value` as a plain object of at most `maxEntries` entries whose keys match `keyPattern` (what
 * the keys are: `keys`, for the message); the values are the caller's to check.
 */
export function record(
  value: unknown,
  path: string,
  maxEntries: number,
  keyPattern: RegExp,
  keys: string,
): Fields {
  if (!isPlainObject(value) || Reflect.ownKeys(value).length > maxEntries) {
    fail(path, `an object of at most ${maxEntries} entries`);
  }
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || !keyPattern.test(key)) fail(path, `keyed by ${keys}`);
  }
  return value;
}

/** `value` as an array of at most `maxLength` entries. */
export function list(value: unknown, path: string, maxLength: number): unknown[] {
  if (!Array.isArray(value) || value.length > maxLength) {
    fail(path, `a list of at most ${maxLength} entries`);
  }
  return value;
}

export function number(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    fail(path, `a number from ${min} to ${max}`);
  }
  return value;
}

export function integer(value: unknown, path: string, min: number, max: number): number {
  if (!Number.isInteger(number(value, path, min, max))) fail(path, 'a whole number');
  return value as number;
}

export function boolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') fail(path, 'true or false');
  return value;
}

export function oneOf<T>(value: unknown, path: string, options: readonly T[]): T {
  if (!options.includes(value as T)) fail(path, `one of ${options.join(', ')}`);
  return value as T;
}

/** A text of `minLength` (1 unless given) to `maxLength` characters, without NUL characters. */
export function text(value: unknown, path: string, maxLength: number, minLength = 1): string {
  if (typeof value !== 'string' || value.length < minLength || value.length > maxLength) {
    fail(path, `a text of ${minLength} to ${maxLength} characters`);
  }
  if (value.includes('\0')) fail(path, 'a text without NUL characters');
  return value;
}

/** A colour as `#rrggbb` in lower case: the one way colours are written in data. */
export const HEX_COLOUR = /^#[0-9a-f]{6}$/;

/** A fixed colour of an option: `#rrggbb`, or `#rrggbbaa` with an opacity, in lower case. */
export const HEX_COLOUR_OPACITY = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/;

export function hexColour(value: unknown, path: string): string {
  return pattern(value, path, HEX_COLOUR, 'a colour #rrggbb in lower case');
}

/** A text matching `pattern` (which bounds its length). */
export function pattern(value: unknown, path: string, regex: RegExp, what: string): string {
  if (typeof value !== 'string' || !regex.test(value)) fail(path, what);
  return value;
}

/** A deep copy of plain JSON data (the data these checks accept), sharing nothing with it. */
export function copyData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
