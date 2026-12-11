import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_BASE,
  DEFAULT_MAX_MINUTES,
  DEFAULT_RUNS,
  changedFiles,
  isUnitTestFile,
  parseArguments,
  repeat,
  selectTestFiles,
} from '../repeat-changed-tests.mjs';

describe('the arguments of the repeat script', () => {
  it('default to 20 runs, 15 minutes and origin/main', () => {
    expect(parseArguments([], {})).toEqual({
      runs: DEFAULT_RUNS,
      maxMinutes: DEFAULT_MAX_MINUTES,
      base: DEFAULT_BASE,
      all: false,
    });
    expect([DEFAULT_RUNS, DEFAULT_MAX_MINUTES, DEFAULT_BASE]).toEqual([20, 15, 'origin/main']);
  });

  it('take the runs, the budget and the base from the command line, the base also from the environment', () => {
    expect(
      parseArguments(['--runs', '3', '--budget-minutes', '2.5', '--base', 'upstream/main'], {}),
    ).toEqual({ runs: 3, maxMinutes: 2.5, base: 'upstream/main', all: false });
    expect(parseArguments([], { REPEAT_BASE_REF: 'origin/next' }).base).toBe('origin/next');
    expect(parseArguments(['--base', 'a'], { REPEAT_BASE_REF: 'b' }).base).toBe('a');
  });

  it('can ask for the whole suite', () => {
    expect(parseArguments(['--all', '--runs', '5'], {})).toMatchObject({ all: true, runs: 5 });
  });

  it('refuse what is not a count or not known', () => {
    for (const bad of [
      ['--runs'],
      ['--runs', 'x'],
      ['--runs', '0'],
      ['--budget-minutes', '-1'],
      ['--oops'],
    ]) {
      expect(() => parseArguments(bad, {})).toThrow();
    }
  });
});

describe('the unit-test files picked from the changed files', () => {
  it('are the files vitest.config.ts includes', () => {
    expect(
      selectTestFiles([
        'packages/web/test/b.test.ts',
        'packages/server/test/sub/a.test.ts',
        'test-support/x.test.ts',
        'e2e/nested/more.test.ts',
        'packages/web/test/b.test.ts',
        'packages/web/test/fake-thing.ts',
        'packages/web/src/b.test.ts',
        'e2e/studio.e2e.ts',
        'e2e/process-helpers.test.ts',
        'scripts/lib.mjs',
        'packages\\desktop\\test\\win.test.ts',
        'README.md',
      ]),
    ).toEqual([
      'e2e/nested/more.test.ts',
      'e2e/process-helpers.test.ts',
      'packages/desktop/test/win.test.ts',
      'packages/server/test/sub/a.test.ts',
      'packages/web/test/b.test.ts',
    ]);
  });

  it('leave out the tests that need real data', () => {
    expect(isUnitTestFile('packages/server/test/convert-real.test.ts')).toBe(false);
    expect(isUnitTestFile('packages/web/test/replay-real-data.test.ts')).toBe(false);
    expect(isUnitTestFile('packages/web/test/realm.test.ts')).toBe(true);
    expect(isUnitTestFile('scripts/test/pr-title.test.ts')).toBe(true);
  });

  it('are none when nothing changed', () => {
    expect(selectTestFiles([])).toEqual([]);
  });
});

describe('repeating the runs', () => {
  const minute = 60_000;
  /** A clock that moves by `cost` minutes at every run. */
  function plan(results: boolean[], cost: number, runs: number, budgetMinutes: number) {
    let time = 0;
    const log: string[] = [];
    const calls: number[] = [];
    return {
      log,
      calls,
      go: () =>
        repeat({
          runs,
          budgetMs: budgetMinutes * minute,
          now: () => time,
          log: (message) => log.push(message),
          runOnce: async () => {
            calls.push(calls.length + 1);
            time += cost * minute;
            return results[calls.length - 1] ?? true;
          },
        }),
    };
  }

  it('does every run when they pass and fit', async () => {
    const run = plan([], 1, 5, 15);
    expect(await run.go()).toEqual({ ok: true, done: 5, stoppedEarly: false });
    expect(run.calls).toHaveLength(5);
    expect(run.log.at(-1)).toBe('All 5 runs passed.');
  });

  it('stops at the first failure and says which run it was', async () => {
    const run = plan([true, true, false], 1, 20, 100);
    expect(await run.go()).toEqual({ ok: false, done: 3, stoppedEarly: false });
    expect(run.calls).toHaveLength(3);
    expect(run.log.at(-1)).toBe('Run 3 of 20 FAILED.');
  });

  it('stops early without failing when another run would pass the time budget', async () => {
    const run = plan([], 4, 20, 15);
    const result = await run.go();
    expect(result).toEqual({ ok: true, done: 3, stoppedEarly: true });
    expect(run.calls).toHaveLength(3);
    expect(run.log.at(-1)).toContain('Stopped after 3 of 20 runs');
  });

  it('always makes the first run, however long the budget', async () => {
    const run = plan([], 30, 20, 1);
    expect(await run.go()).toEqual({ ok: true, done: 1, stoppedEarly: true });
  });
});

describe('the files a branch changed', () => {
  let folder: string | null = null;
  afterEach(async () => {
    if (folder !== null) await rm(folder, { recursive: true, force: true });
    folder = null;
  });

  const git = (cwd: string, ...args: string[]) => {
    const done = spawnSync(
      'git',
      ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args],
      { cwd, encoding: 'utf8', windowsHide: true },
    );
    if (done.status !== 0) throw new Error(`git ${args.join(' ')}: ${done.stderr}`);
  };

  it('are the added, modified and renamed ones, not the deleted ones, since the merge base', async () => {
    folder = await mkdtemp(path.join(os.tmpdir(), 'ord-changed-'));
    const put = async (name: string, text: string) => {
      await mkdir(path.dirname(path.join(folder!, name)), { recursive: true });
      await writeFile(path.join(folder!, name), text);
    };
    git(folder, 'init', '-q', '-b', 'main');
    await put('packages/a/test/kept.test.ts', 'one\n'.repeat(20));
    await put('packages/a/test/edited.test.ts', 'one\n'.repeat(20));
    await put('packages/a/test/gone.test.ts', 'one\n'.repeat(20));
    await put('packages/a/test/moved.test.ts', 'one\n'.repeat(20));
    git(folder, 'add', '.');
    git(folder, 'commit', '-q', '-m', 'base');
    git(folder, 'switch', '-q', '-c', 'branch');
    await put('packages/a/test/edited.test.ts', 'two\n'.repeat(20));
    await put('packages/a/test/added.test.ts', 'new\n');
    await rm(path.join(folder, 'packages/a/test/gone.test.ts'));
    await rename(
      path.join(folder, 'packages/a/test/moved.test.ts'),
      path.join(folder, 'packages/a/test/renamed.test.ts'),
    );
    git(folder, 'add', '-A');
    git(folder, 'commit', '-q', '-m', 'change');
    expect(changedFiles('main', folder).sort()).toEqual([
      'packages/a/test/added.test.ts',
      'packages/a/test/edited.test.ts',
      'packages/a/test/renamed.test.ts',
    ]);
  });

  it('are refused with a hint when the base is not known', async () => {
    folder = await mkdtemp(path.join(os.tmpdir(), 'ord-changed-'));
    git(folder, 'init', '-q', '-b', 'main');
    git(folder, 'commit', '-q', '--allow-empty', '-m', 'base');
    expect(() => changedFiles('origin/none', folder!)).toThrow(/fetch-depth/);
  });
});
