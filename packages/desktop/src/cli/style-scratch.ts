/**
 * The scratch folder of a style command: Chromium keeps its caches and logs of the run in a folder
 * of its own (the command must not use the application's), which is removed when the command
 * ends. Removing it must never decide the command's result: on Windows a file that another
 * process still holds cannot be removed, and that is no reason to fail a command that worked.
 */

import { spawn } from 'node:child_process';
import { readdirSync, rmSync, statSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/** The folder every scratch folder is made in, under the system's temporary folder. */
const PARENT = 'ord-style-run';

/** A scratch folder older than this was left by a run that did not end properly. */
const STALE_MS = 24 * 60 * 60 * 1000;

/** The path a run uses (the folder is made by Chromium when it needs it, not here). */
export function scratchPath(): string {
  return path.join(os.tmpdir(), PARENT, `${process.pid}-${Date.now().toString(36)}`);
}

export interface RemoveOptions {
  /** Removes the folder; throws when it cannot. */
  remove?: (folder: string) => Promise<void>;
  /** How many times removing is tried. */
  tries?: number;
  /** How long to wait between tries, ms. */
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

/** Removes `folder` at once, without waiting (for the moment a signal ends the process). */
export function removeScratchNow(folder: string): void {
  try {
    rmSync(folder, { recursive: true, force: true });
  } catch {
    // Left for the next run to sweep.
  }
}

/** What the process that finishes the removal runs: waits for `pid` to end, then removes `folder`. */
const FINISH_REMOVAL = `
const [pid, folder] = process.argv.slice(1);
const alive = () => { try { process.kill(Number(pid), 0); return true; } catch { return false; } };
let tries = 0;
const step = () => {
  tries += 1;
  if (alive() && tries < 80) return setTimeout(step, 250);
  try { require('node:fs').rmSync(folder, { recursive: true, force: true }); } catch {}
  let there = true;
  try { require('node:fs').statSync(folder); } catch { there = false; }
  if (there && tries < 120) setTimeout(step, 250);
};
step();
`;

/**
 * Chromium's own processes write their files (caches, network state) while the application shuts
 * down, after any removal the application itself can do. A small process of its own, started as
 * the application ends, waits for it to be gone and removes the folder then; it ends by itself
 * after a bounded time and holds nothing of the command (no output, no window).
 */
export function removeAfterExit(folder: string): void {
  try {
    const child = spawn(
      process.execPath,
      ['-e', FINISH_REMOVAL, '--', String(process.pid), folder],
      {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env: { ELECTRON_RUN_AS_NODE: '1', PATH: process.env.PATH ?? '' },
      },
    );
    child.unref();
  } catch {
    // Left for the next run to sweep.
  }
}

/** Removes the scratch folders under `parent` that are older than a day. Never throws. */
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
