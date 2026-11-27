/**
 * The building blocks of request validation, shared by the dispatcher's checks of every
 * channel: plain objects with exact keys, paths, library ids, counts and byte buffers. The
 * renderer is not trusted, so each check accepts only the plain data the contract describes
 * (no class instances, no inherited or extra keys).
 */
import { ASSET_KEY, SHA256_HEX, isPlainObject, isSettingValue, parseLibraryId } from '@ord/core';

/** Longest id accepted in a request; real ids are far shorter. */
export const MAX_ID_LENGTH = 512;
/** Longest dialog title accepted in a request. */
export const MAX_TITLE_LENGTH = 200;
/** Longest path accepted in a request. */
export const MAX_PATH_LENGTH = 32_767;
/** Most settings accepted per mod; real mods have far fewer. */
const MAX_MOD_SETTINGS = 16;

/** A plain object whose own keys are exactly `keys`. */
export function hasExactKeys(
  value: unknown,
  keys: readonly string[],
): value is Record<string, unknown> {
  if (!isPlainObject(value)) return false;
  const own = Reflect.ownKeys(value);
  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

/** A SHA-256 as lower-case hex. */
export function isSha256(value: unknown): value is string {
  return typeof value === 'string' && SHA256_HEX.test(value);
}

/** The key of a file of the library: the SHA-256 of a copy, or the key of a linked file. */
export function isAssetKey(value: unknown): value is string {
  return typeof value === 'string' && ASSET_KEY.test(value);
}

export function isEmptyRequest(value: unknown): boolean {
  return hasExactKeys(value, []);
}

/** A validator for `{ id }` whose id passes `isId`. */
export function idRequest(isId: (id: unknown) => boolean): (value: unknown) => boolean {
  return (value) => hasExactKeys(value, ['id']) && isId(value.id);
}

export function isPath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_PATH_LENGTH &&
    !value.includes('\0')
  );
}

/** A library id (`<source>:<id>`, a known source) of an accepted length. */
export function isLibraryId(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length <= MAX_ID_LENGTH && parseLibraryId(value) !== null
  );
}

/** An `AppliedMod`: an acronym of letters and digits, and optional settings of plain values. */
export function isMod(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  const keys = Reflect.ownKeys(value);
  if (!keys.every((key) => key === 'acronym' || key === 'settings')) return false;
  if (typeof value.acronym !== 'string' || !/^[A-Za-z0-9]{1,4}$/.test(value.acronym)) return false;
  if (!Object.hasOwn(value, 'settings')) return true;
  const { settings } = value;
  if (!isPlainObject(settings)) return false;
  const entries = Reflect.ownKeys(settings);
  return (
    entries.length <= MAX_MOD_SETTINGS &&
    entries.every((key) => typeof key === 'string' && isSettingValue(settings[key]))
  );
}

/** A non-negative safe integer. */
export function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** A safe integer from `min` to `max`. */
export function isIntegerIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

/** Text of 1 to `maxLength` characters without NUL. */
export function isText(value: unknown, maxLength: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maxLength &&
    !value.includes('\0')
  );
}

/**
 * Bytes sent by the page: an `ArrayBuffer` (what the contract types), or the `Uint8Array` the
 * IPC layer may turn it into, of 1 to `maxBytes` bytes.
 */
export function isBytes(value: unknown, maxBytes: number): value is ArrayBuffer | Uint8Array {
  const length =
    value instanceof ArrayBuffer
      ? value.byteLength
      : value instanceof Uint8Array
        ? value.length
        : 0;
  return length > 0 && length <= maxBytes;
}

/** Deepest nesting of a plain JSON value accepted. */
const MAX_JSON_DEPTH = 64;

function isPlainJson(value: unknown, depth: number): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (depth >= MAX_JSON_DEPTH) return false;
  if (Array.isArray(value)) return value.every((item) => isPlainJson(item, depth + 1));
  if (!isPlainObject(value)) return false;
  return Reflect.ownKeys(value).every(
    (key) => typeof key === 'string' && isPlainJson(value[key], depth + 1),
  );
}

/**
 * A plain JSON object (strings, finite numbers, booleans, null, arrays and plain objects, nested
 * at most {@link MAX_JSON_DEPTH} deep) whose JSON text is at most `maxBytes` long.
 */
export function isJsonObject(value: unknown, maxBytes: number): value is Record<string, unknown> {
  if (!isPlainObject(value) || !isPlainJson(value, 0)) return false;
  return Buffer.byteLength(JSON.stringify(value), 'utf-8') <= maxBytes;
}
