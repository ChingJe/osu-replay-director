// Removing a style command's scratch folder never decides its result: on Windows a file that
// another process still holds cannot be removed.

import { readdirSync, rmSync, statSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const PARENT = 'ord-style-run';

const STALE_MS = 24 * 60 * 60 * 1000;

/** The path a run uses (the folder is made by Chromium when it needs it, not here). */
export function scratchPath(): string {
  return path.join(os.tmpdir(), PARENT, `${process.pid}-${Date.now().toString(36)}`);
}

export interface RemoveOptions {
  /** Removes the folder; throws when it cannot. */
  remove?: (folder: string) => Promise<void>;
  tries?: number;
  waitMs?: number;
}

/**
 * Removes `folder`: a few tries, a short wait between them, then it is left where it is (the next
 * run removes it when it is a day old). Never throws; says whether the folder is gone.
 */
export async function removeScratch(folder: string, options: RemoveOptions = {}): Promise<boolean> {
  const { tries = 5, waitMs = 200 } = options;
  const remove =
    options.remove ??
    ((target: string) =>
      rm(target, { recursive: true, force: true, maxRetries: 2, retryDelay: 50 }));
  for (let attempt = 1; attempt <= tries; attempt += 1) {
    try {
      await remove(folder);
      return true;
    } catch {
      if (attempt < tries) await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
  return false;
}

export function removeScratchNow(folder: string): void {
  try {
    rmSync(folder, { recursive: true, force: true });
  } catch {
    // Left for the next run to sweep.
  }
}

/**
 * Removes the scratch folders under `parent` that are older than a day. Never throws. No process
 * is started for it: a packaged executable cannot run as plain Node (its `RunAsNode` fuse is off).
 */
export function sweepStaleScratch(
  parent: string = path.join(os.tmpdir(), PARENT),
  now: number = Date.now(),
): void {
  let names: string[];
  try {
    names = readdirSync(parent);
  } catch {
    return;
  }
  for (const name of names) {
    const folder = path.join(parent, name);
    try {
      if (now - statSync(folder).mtimeMs > STALE_MS) removeScratchNow(folder);
    } catch {
      // Gone already, or not ours to read.
    }
  }
}
