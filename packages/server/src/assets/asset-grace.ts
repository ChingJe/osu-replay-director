// A file nothing refers to stays for a while after it was added or used, so that a file just
// brought into a project that is not saved yet is not taken for unused.

import type { KeptAsset } from '@ord/core';

const GRACE_MS = 10 * 60 * 1000;

export function keptInUse(sha256: string, note?: string): KeptAsset {
  return {
    sha256,
    reason: 'used',
    sinceMs: null,
    untilMs: null,
    ...(note === undefined ? {} : { note }),
  };
}

/** `sinceMs` is NaN when it is not known; null when the file is old enough to be removed. */
export function keptByGrace(sha256: string, sinceMs: number, now: number): KeptAsset | null {
  if (sinceMs <= now - GRACE_MS) return null;
  if (!Number.isFinite(sinceMs)) return keptInUse(sha256);
  return { sha256, reason: 'recent', sinceMs, untilMs: sinceMs + GRACE_MS };
}
