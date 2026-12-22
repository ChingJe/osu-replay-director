// Checks of what a run of the end-to-end tests with several workers relies on (see
// `test-support/e2e-parallel.ts`): the serial lane's list, a display for each worker, the wait for
// free memory and the worker's own cache of the beatmap index.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  MAX_WORKERS,
  filesOfList,
  gateMarkerPath,
  lanesToRun,
  listArgs,
  reportArgs,
  workersAsked,
} from '../scripts/e2e-workers.mjs';
import { defaultCachePath } from '../test-support/beatmap-index.ts';
import {
  availableMemoryKb,
  displayOfWorker,
  holdUntilMemory,
  laneOf,
  memAvailableKb,
  serialLane,
  waitForMemory,
  workerCount,
} from '../test-support/e2e-parallel.ts';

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

describe('the lanes of the configuration', () => {
  /** The files Vitest lists for the configuration in `lane` (every file without one). */
  function listed(lane: string | null): string[] {
    const vitest = path.join(root, 'node_modules', 'vitest', 'vitest.mjs');
    const env = { ...process.env };
    delete env.ORD_E2E_LANE;
    if (lane !== null) env.ORD_E2E_LANE = lane;
    const result = spawnSync(
      process.execPath,
      [vitest, 'list', '--config', 'vitest.e2e.config.ts', '--filesOnly'],
      { cwd: root, env, encoding: 'utf8', windowsHide: true },
    );
    expect(result.status, result.stderr).toBe(0);
    return filesOfList(result.stdout);
  }

  it('together take every end-to-end file once', () => {
    const all = listed(null);
    const parallel = listed('parallel');
    const serial = listed('serial');
    expect(all.length).toBeGreaterThan(100);
    expect([...parallel, ...serial].sort()).toEqual([...all].sort());
    expect(serial.sort()).toEqual(
      serialLane()
        .map((entry) => entry.file)
        .sort(),
    );
  });
});

describe('the arguments of a run with several workers', () => {
  it('asks for a number of workers, at most the most there are', () => {
    expect(workersAsked('2')).toEqual({ count: 2, capped: false });
    expect(workersAsked(String(MAX_WORKERS + 3))).toEqual({ count: MAX_WORKERS, capped: true });
    for (const asked of [undefined, '', '1', '0', '-2', 'many']) {
      expect(workersAsked(asked), `asked ${String(asked)}`).toEqual({ count: 1, capped: false });
    }
  });

  it('lists the files of the arguments of the run as they are, whatever the form of the options', () => {
    const run = ['vitest.mjs', 'run', '--config', 'c.ts'];
    for (const options of [
      ['--reporter', 'dot', '--retry', '2', '--bail=1', '--testTimeout', '5000'],
      ['--reporter=default', '--reporter=/x/reporter.mjs'],
      [],
    ]) {
      for (const filters of [[], ['e2e/hud.e2e.ts', 'e2e/preview']]) {
        const args = [...run, ...options, ...filters];
        expect(listArgs(args)).toEqual(['vitest.mjs', 'list', '--filesOnly', ...args.slice(2)]);
      }
    }
  });

  it('writes a JSON report of the test times beside the console output, a file for each lane', () => {
    const outputDir = path.join(root, 'out');
    const reportOf = (userArgs: string[], where: { reportPath?: string; lane?: string } = {}) =>
      reportArgs(userArgs, { outputDir, ...where });
    expect(reportOf([])).toEqual([
      '--reporter=default',
      '--reporter=json',
      `--reporter=${path.join(root, 'scripts', 'e2e-times-reporter.mjs')}`,
      `--outputFile.json=${path.join(outputDir, 'e2e-report.json')}`,
    ]);
    expect(reportOf(['e2e/hud.e2e.ts'], { lane: 'serial' }).at(-1)).toBe(
      `--outputFile.json=${path.join(outputDir, 'e2e-report-serial.json')}`,
    );
    const given = path.join(root, 'times', 'run.json');
    expect(reportOf([], { reportPath: given }).at(-1)).toBe(`--outputFile.json=${given}`);
    expect(reportOf([], { reportPath: given, lane: 'parallel' }).at(-1)).toBe(
      `--outputFile.json=${path.join(root, 'times', 'run-parallel.json')}`,
    );
    // A reporter or output file the user asked for is theirs.
    for (const own of [['--reporter=dot'], ['--reporter', 'dot'], ['--outputFile.json=x.json']]) {
      expect(reportOf(own), own.join(' ')).toEqual([]);
    }
  });

  it('reads the files from what the listing prints, and nothing else', () => {
    expect(
      filesOfList(
        'Some notice\r\ne2e\\a-b.e2e.ts\r\n  e2e/c.e2e.ts  \n\ndot\nnot e2e/d.e2e.ts\ne2e/e.test.ts\n',
      ),
    ).toEqual(['e2e/a-b.e2e.ts', 'e2e/c.e2e.ts']);
  });

  it('never leaves a lane out because of a count it could not read, or when every lane is empty', () => {
    expect(lanesToRun([140, 22])).toEqual([0, 1]);
    expect(lanesToRun([0, 3])).toEqual([1]);
    expect(lanesToRun([3, 0])).toEqual([0]);
    expect(lanesToRun([0, 0])).toEqual([0]);
    expect(lanesToRun([null, null])).toEqual([0, 1]);
    expect(lanesToRun([0, null])).toEqual([1]);
    expect(lanesToRun([null, 0])).toEqual([0]);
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
  const gb = (count: number): number => count * 1024 * 1024;
  /** A reader of the memory available that gives `readings` in turn, the last one for good. */
  function reading(readings: (number | null)[]): {
    read: () => number | null;
    reads: () => number;
  } {
    let reads = 0;
    return {
      read: () => readings[Math.min(reads++, readings.length - 1)]!,
      reads: () => reads,
    };
  }
  const quick = { timeoutMs: 2000, intervalMs: 1 };

  it('does not wait when enough is free, or when the memory cannot be read', async () => {
    const enough = reading([gb(4)]);
    await waitForMemory(3.5, enough.read, quick);
    expect(enough.reads()).toBe(1);
    const unknown = reading([null]);
    await waitForMemory(3.5, unknown.read, quick);
    expect(unknown.reads()).toBe(1);
  });

  it('waits until enough is free', async () => {
    const memory = reading([gb(1), gb(2), gb(3.4), gb(3.5)]);
    await waitForMemory(3.5, memory.read, quick);
    expect(memory.reads()).toBe(4);
  });

  it('fails, with what was free, when it stays short', async () => {
    const memory = reading([gb(2)]);
    await expect(waitForMemory(3.5, memory.read, { timeoutMs: 30, intervalMs: 1 })).rejects.toThrow(
      /3\.5 GB of free memory.*2\.0 GB were available/,
    );
    expect(memory.reads()).toBeGreaterThan(1);
  });

  it('reads the memory available here', () => {
    // Linux and Windows both say; a number of kB, not the bytes of os.freemem.
    const kb = availableMemoryKb();
    expect(kb).not.toBeNull();
    expect(kb!).toBeGreaterThan(64 * 1024);
    expect(kb!).toBeLessThan(os.totalmem() / 1024 + 1);
  });

  it('reads MemAvailable from the lines of /proc/meminfo', () => {
    expect(memAvailableKb('MemTotal:  9999 kB\nMemAvailable:    123456 kB\nBuffers: 1 kB\n')).toBe(
      123456,
    );
    expect(memAvailableKb('MemTotal: 1 kB\n')).toBeNull();
  });
});

describe('the memory gate of a worker', () => {
  const gb = (count: number): number => count * 1024 * 1024;
  const runId = `test-${process.pid}-${process.hrtime.bigint()}`;
  afterAll(() => rmSync(gateMarkerPath(runId), { force: true }));

  it('lets a worker through without looking at the memory when the run has no gate', async () => {
    let reads = 0;
    await holdUntilMemory({}, () => {
      reads++;
      return 0;
    });
    expect(reads).toBe(0);
  });

  it('stops the whole run when one worker has waited for nothing: the next files fail at once', async () => {
    // 0.0005 minutes: 30 ms.
    const env = {
      ORD_E2E_MEM_GATE_GB: '3.5',
      ORD_E2E_MEM_GATE_MINUTES: '0.0005',
      ORD_E2E_RUN_ID: runId,
    };
    await expect(holdUntilMemory(env, () => gb(1), { intervalMs: 1 })).rejects.toThrow(
      /3\.5 GB of free memory.*1\.0 GB were available.*run stops here/,
    );
    expect(existsSync(gateMarkerPath(runId))).toBe(true);
    let reads = 0;
    await expect(
      holdUntilMemory(
        env,
        () => {
          reads++;
          return gb(8);
        },
        { intervalMs: 1 },
      ),
    ).rejects.toThrow(/run stops here/);
    expect(reads, 'the second file does not even look').toBe(0);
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
