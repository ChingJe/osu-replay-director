// The pixel size of the pictures a player's own avatar or cover can be, read from the file's bytes:
// the framing of a picture depends on how it overflows its frame.

import { probeImage } from '@ord/core';
import { assetBytes } from '../render/media/asset-bytes.ts';
import { onAssetContentChanged } from '../render/media/asset-content.ts';

/** How many sizes are kept (a project uses a handful of pictures). */
const KEPT = 64;
/** How long a picture that could not be read is not asked for again, ms: callers ask at every draw. */
const RETRY_AFTER_MS = 5000;

interface Reading {
  /** Null while it loads, or when it could not be read. */
  size: { w: number; h: number } | null;
  /** When it was found unreadable (`performance.now()`); null while it loads or once it is read. */
  failedAt: number | null;
  readonly askers: (() => void)[];
}

const readings = new Map<string, Reading>();

// A linked file's key stays when its original is replaced, goes away or comes back: read again.
onAssetContentChanged((key) => readings.delete(key));

async function read(sha256: string): Promise<{ w: number; h: number } | null> {
  const bytes = await assetBytes(sha256);
  if (bytes === null) return null;
  const probe = probeImage(bytes);
  return probe.ok ? { w: probe.info.width, h: probe.info.height } : null;
}

/**
 * The size of the picture `sha256`, or undefined while it loads or when it cannot be read
 * (`loaded` is called once it has loaded or failed; every caller that asked while it loaded is told).
 */
export function pictureSizeOf(
  sha256: string,
  loaded: () => void,
): { w: number; h: number } | undefined {
  const kept = readings.get(sha256);
  if (
    kept !== undefined &&
    (kept.failedAt === null || performance.now() - kept.failedAt < RETRY_AFTER_MS)
  ) {
    if (kept.size === null && kept.failedAt === null) kept.askers.push(loaded);
    return kept.size ?? undefined;
  }
  readings.delete(sha256);
  if (readings.size >= KEPT) readings.delete(readings.keys().next().value!);
  const reading: Reading = { size: null, failedAt: null, askers: [loaded] };
  readings.set(sha256, reading);
  void read(sha256)
    .catch(() => null)
    .then((size) => {
      if (size === null) reading.failedAt = performance.now();
      else reading.size = size;
      for (const asker of reading.askers.splice(0)) asker();
    });
  return undefined;
}
