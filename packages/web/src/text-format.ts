/**
 * Text for counts and sizes shared by every screen, kept at the top of `src` (it imports no
 * folder) so that the lowest folders, such as `library/`, can use it too.
 */

import { formatWholeNumber } from '@ord/core';

/**
 * `1,234`: a number with thousands separators. A whole number is written by the core's one
 * formatter; one with decimals (a frame rate of 59.94) keeps them, up to three.
 */
export function formatCount(value: number): string {
  return Number.isInteger(value) ? formatWholeNumber(value) : value.toLocaleString('en-US');
}

/**
 * `1,234 sets`, `1 set`: a count with thousands separators and its noun (`many` defaults to
 * `one` plus an `s`).
 */
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${formatCount(count)} ${count === 1 ? one : many}`;
}

/** `1.5 GB`, `320 KB`, `12 bytes`: a size for people, in powers of 1,024. */
export function formatBytes(bytes: number): string {
  const text = (value: number): string =>
    value >= 10 ? String(Math.round(value)) : value.toFixed(1);
  if (!Number.isFinite(bytes) || Math.round(bytes) < 1024) {
    const whole = Math.max(0, Math.round(bytes || 0));
    return `${whole} byte${whole === 1 ? '' : 's'}`;
  }
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  // The unit is chosen on the rounded text, so that 1,023.96 KB reads as 1.0 MB, not 1024 KB.
  while (Number(text(value)) >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${text(value)} ${units[unit]}`;
}

/** The notices that are there as one text: after one that ends its sentence the next begins a new one. */
export function joinNotices(notices: readonly (string | null)[]): string | null {
  const told = notices.filter((notice) => notice !== null);
  if (told.length === 0) return null;
  return told.reduce((text, notice) => `${text}${/[.!?]$/.test(text) ? '' : ';'} ${notice}`);
}
