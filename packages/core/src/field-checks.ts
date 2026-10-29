/**
 * The building blocks of the strict checks of data from outside (export jobs, style profiles,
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
