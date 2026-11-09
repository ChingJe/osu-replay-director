/**
 * Type guards for checking JSON this application did not just build: files it wrote earlier (and
 * may find damaged) and messages from its helper.
 */

import { isPlainObject } from '@ord/core';

/** A plain object: what a JSON file or message holds where an object belongs. */
export const isRecord: (value: unknown) => value is Record<string, unknown> = isPlainObject;

export function isString(value: unknown): value is string {
  return typeof value === 'string';
}

/** A number that JSON can hold exactly as written: not NaN or infinite. */
export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
