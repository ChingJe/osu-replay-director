// Checks of what a run of the end-to-end tests with several workers relies on (see
// `test-support/e2e-parallel.ts`): the serial lane's list, a display for each worker, the wait for
// free memory and the worker's own cache of the beatmap index.
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultCachePath } from '../test-support/beatmap-index.ts';
import {
  displayOfWorker,
  laneOf,
  memAvailableKb,
  serialLane,
  waitForMemory,
  workerCount,
} from '../test-support/e2e-parallel.ts';
import type { MemoryProbe } from '../test-support/e2e-parallel.ts';

const root = path.resolve(import.meta.dirname, '..');

describe('the serial lane', () => {
  const lane = serialLane();

  it('names end-to-end test files that exist, each once, with a reason', () => {
    const files = lane.map((entry) => entry.file);
    expect(new Set(files).size).toBe(files.length);
    const everyTestFile = readdirSync(path.join(root, 'e2e')).filter((name) =>
      name.endsWith('.e2e.ts'),
    );
    expect(everyTestFile.length).toBeGreaterThan(lane.length);
    for (const entry of lane) {
      expect(entry.file, 'a path from the root to an end-to-end test file').toMatch(
        /^e2e\/[^/]+\.e2e\.ts$/,
      );
      expect(existsSync(path.join(root, entry.file)), `${entry.file} exists`).toBe(true);
      expect(entry.why.length, `why ${entry.file} runs alone`).toBeGreaterThan(20);
    }
  });
});

describe('the run and its lane', () => {
  it('counts the workers asked for, and one for anything else', () => {
    expect(workerCount({ ORD_E2E_WORKERS: '2' })).toBe(2);
    expect(workerCount({ ORD_E2E_WORKERS: '3.7' })).toBe(3);
    for (const asked of [undefined, '', '1', '0', '-2', 'many']) {
      expect(workerCount({ ORD_E2E_WORKERS: asked }), `asked ${String(asked)}`).toBe(1);
    }
  });

  it('knows the two lanes, and all files without one', () => {
    expect(laneOf({ ORD_E2E_LANE: 'parallel' })).toBe('parallel');
    expect(laneOf({ ORD_E2E_LANE: 'serial' })).toBe('serial');
    expect(laneOf({ ORD_E2E_LANE: 'other' })).toBeNull();
    expect(laneOf({})).toBeNull();
  });
});

describe('the display of a worker', () => {
  it('is its own, by the number Vitest gives the worker', () => {
    expect(displayOfWorker(':101,:102', '1')).toBe(':101');
    expect(displayOfWorker(':101,:102', '2')).toBe(':102');
    // More workers than displays: they share, in turns, rather than fail.
    expect(displayOfWorker(':101,:102', '3')).toBe(':101');
  });

  it('is none without displays, and the first one without a worker number', () => {
    expect(displayOfWorker(undefined, '1')).toBeNull();
    expect(displayOfWorker('', '1')).toBeNull();
    expect(displayOfWorker(':101,:102', undefined)).toBe(':101');
  });
});

describe('the wait for free memory', () => {
  /** A probe whose memory reads `readings` in turn (the last one for good), and whose clock only moves when it sleeps. */
  function probeOf(readings: (number | null)[]): MemoryProbe & { slept: number } {
    let clock = 0;
    let read = 0;
    const probe = {
      slept: 0,
      available: () => readings[Math.min(read++, readings.length - 1)]!,
      sleep: async (ms: number) => {
        clock += ms;
        probe.slept += ms;
      },
      now: () => clock,
    };
    return probe;
  }
  const gb = (count: number): number => count * 1024 * 1024;

  it('does not wait when enough is free, or when the memory cannot be read', async () => {
    const enough = probeOf([gb(4)]);
    await waitForMemory(3.5, enough);
    expect(enough.slept).toBe(0);
    const unknown = probeOf([null]);
    await waitForMemory(3.5, unknown);
    expect(unknown.slept).toBe(0);
  });

  it('waits until enough is free', async () => {
    const probe = probeOf([gb(1), gb(2), gb(3.5)]);
    await waitForMemory(3.5, probe, { intervalMs: 1000 });
    expect(probe.slept).toBe(2000);
  });

  it('fails, with what was free, when it stays short', async () => {
    const probe = probeOf([gb(2)]);
    await expect(waitForMemory(3.5, probe, { timeoutMs: 3000, intervalMs: 1000 })).rejects.toThrow(
      /3\.5 GB of free memory.*2\.0 GB were available/,
    );
    expect(probe.slept).toBe(3000);
  });

  it('reads MemAvailable from the lines of /proc/meminfo', () => {
    expect(memAvailableKb('MemTotal:  9999 kB\nMemAvailable:    123456 kB\nBuffers: 1 kB\n')).toBe(
      123456,
    );
    expect(memAvailableKb('MemTotal: 1 kB\n')).toBeNull();
  });
});

describe('the cache of the beatmap index', () => {
  it('is shared by one worker and not by the workers of a run with several', () => {
    const songs = path.join(root, 'songs');
    const alone = defaultCachePath(songs, {});
    expect(defaultCachePath(songs, { ORD_E2E_WORKERS: '1', VITEST_POOL_ID: '2' })).toBe(alone);
    const first = defaultCachePath(songs, { ORD_E2E_WORKERS: '2', VITEST_POOL_ID: '1' });
    const second = defaultCachePath(songs, { ORD_E2E_WORKERS: '2', VITEST_POOL_ID: '2' });
    expect(new Set([alone, first, second]).size).toBe(3);
  });
});
