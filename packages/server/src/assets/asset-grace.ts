/**
 * How long a file nothing refers to is kept: one added or used in the last minutes stays, so that
 * a file just brought into a project that is not saved yet is not taken for unused.
 */

import type { KeptAsset } from '@ord/core';

/** How long after it was added or last used a file is kept even when nothing refers to it, ms. */
const GRACE_MS = 10 * 60 * 1000;

/** A file something names (or whose age cannot be told, or that may be named, as `note` says): kept, with no end time. */
export function keptInUse(sha256: string, note?: string): KeptAsset {
  return {
    sha256,
    reason: 'used',
    sinceMs: null,
    untilMs: null,
    ...(note === undefined ? {} : { note }),
  };
}

/**
 * What becomes of a file nothing names that was added or last used at `sinceMs` (NaN when that
 * is not known), at `now`: null when it is old enough to be removed, else why it stays.
 */
export function keptByGrace(sha256: string, sinceMs: number, now: number): KeptAsset | null {
  if (sinceMs <= now - GRACE_MS) return null;
  if (!Number.isFinite(sinceMs)) return keptInUse(sha256);
  return { sha256, reason: 'recent', sinceMs, untilMs: sinceMs + GRACE_MS };
}
