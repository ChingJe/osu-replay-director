// What a run of the end-to-end tests with more than one worker needs (`ORD_E2E_WORKERS=2 npm run
// test:e2e`, see `scripts/test-e2e.mjs`): which files must run alone, which virtual display a
// worker uses, and a wait for free memory before a worker starts a file. A run with one worker
// uses none of it.
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { until } from './timing.ts';

/** How many workers the run asked for (`ORD_E2E_WORKERS`; 1 when it is not set or not a count). */
export function workerCount(env: Readonly<Record<string, string | undefined>>): number {
  const count = Math.floor(Number(env.ORD_E2E_WORKERS));
  return Number.isFinite(count) && count > 1 ? count : 1;
}

/** One file that runs alone, after the files that run in parallel, and why. */
export interface SerialFile {
  readonly file: string;
  readonly why: string;
}

/** The files that run alone in a run with several workers (`e2e/serial-lane.json`), by path from the repository's root. */
export function serialLane(
  list: string = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    'e2e',
    'serial-lane.json',
  ),
): SerialFile[] {
  return JSON.parse(readFileSync(list, 'utf8')) as SerialFile[];
}

/** Which part of the files a run takes: all of them (no lane), the parallel part or the serial lane. */
export type Lane = 'parallel' | 'serial';

/** The lane `ORD_E2E_LANE` names, or null for all files. */
export function laneOf(env: Readonly<Record<string, string | undefined>>): Lane | null {
  return env.ORD_E2E_LANE === 'parallel' || env.ORD_E2E_LANE === 'serial' ? env.ORD_E2E_LANE : null;
}

/**
 * The virtual display worker `poolId` (1 to the number of workers, as Vitest numbers them) draws
 * on: one display each, so that the windows of two apps never share a focus. `displays` is the
 * comma separated list `ORD_E2E_DISPLAYS` holds; null when it is empty.
 */
export function displayOfWorker(
  displays: string | undefined,
  poolId: string | undefined,
): string | null {
  const list = (displays ?? '').split(',').filter((display) => display !== '');
  if (list.length === 0) return null;
  const index = Math.max(1, Math.floor(Number(poolId)) || 1) - 1;
  return list[index % list.length]!;
}

/** The `MemAvailable` line of `/proc/meminfo`, in kB; null when there is none (not Linux). */
export function memAvailableKb(meminfo: string): number | null {
  const match = /^MemAvailable:\s+(\d+) kB/m.exec(meminfo);
  return match === null ? null : Number(match[1]);
}

/**
 * Waits until at least `minGb` GB of memory are available (a worker that starts a file with less
 * would take the machine down with the other worker's app). `available` reads the kB available
 * now, null where that cannot be read, which ends the wait at once. Fails with how much there was
 * when `timeoutMs` pass first.
 */
export async function waitForMemory(
  minGb: number,
  available: () => number | null,
  { timeoutMs = 20 * 60_000, intervalMs = 5000 } = {},
): Promise<void> {
  const wantedKb = minGb * 1024 * 1024;
  let last: number | null = null;
  try {
    await until(
      () => {
        last = available();
        return last === null || last >= wantedKb;
      },
      { timeoutMs, intervalMs },
    );
  } catch (error) {
    throw new Error(
      `Waited ${Math.round(timeoutMs / 1000)} s for ${minGb} GB of free memory before starting a ` +
        `test file; ${((last ?? 0) / 1024 / 1024).toFixed(1)} GB were available`,
      { cause: error },
    );
  }
}

/**
 * The kB of memory available now: `MemAvailable` on Linux; elsewhere what the system says is
 * available (on Windows the available physical memory, standby pages included). Null when it
 * cannot be read, which does not hold a worker back.
 */
export function availableMemoryKb(): number | null {
  if (process.platform !== 'linux') {
    const bytes = os.freemem();
    return bytes > 0 ? Math.floor(bytes / 1024) : null;
  }
  try {
    return memAvailableKb(readFileSync('/proc/meminfo', 'utf8'));
  } catch {
    return null;
  }
}
