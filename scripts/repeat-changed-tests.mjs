// Runs the unit-test files a branch adds or changes again and again, to catch a test that passes
// by luck of timing before it reaches the main branch: a test that fails once in twenty runs
// fails here, not on the maintainer's next unrelated pull request.
//
//   node scripts/repeat-changed-tests.mjs [--runs 20] [--budget-minutes 15] [--base origin/main] [--all]
//
// The files are those that vitest.config.ts includes (`packages/*/test/**/*.test.ts`,
// `scripts/test/**/*.test.ts` and `e2e/**/*.test.ts`), without the ones that need real data, that differ between the
// merge base with the base branch and HEAD (the base also comes from REPEAT_BASE_REF). The run
// stops at the first failure and says which run it was (exit 1). A run that would not fit the
// time budget (judged by the longest run so far) is not started: the script then says how many
// runs were done, adds a GitHub warning annotation, and exits 0. The first run always runs. With no
// changed test file it says so and exits 0. With `--all` it repeats the whole suite instead (the
// weekly run), whatever changed.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { root, runNpm } from './lib.mjs';

export const DEFAULT_RUNS = 20;
export const DEFAULT_MAX_MINUTES = 15;
export const DEFAULT_BASE = 'origin/main';

/**
 * The options from the command line and environment.
 * @param {string[]} argv the arguments after the script's name
 * @param {Record<string, string | undefined>} env
 * @returns {{ runs: number, maxMinutes: number, base: string, all: boolean }}
 */
export function parseArguments(argv, env = {}) {
  const options = {
    runs: DEFAULT_RUNS,
    maxMinutes: DEFAULT_MAX_MINUTES,
    base: env.REPEAT_BASE_REF || DEFAULT_BASE,
    all: false,
  };
  const count = (name, text) => {
    const value = Number(text);
    if (text === undefined || !Number.isFinite(value) || value <= 0) {
      throw new Error(`${name} needs a number above zero (got ${JSON.stringify(text)}).`);
    }
    return value;
  };
  for (let i = 0; i < argv.length; i++) {
    const argument = argv[i];
    // The flag's name without its two dashes.
    const flag = argument.startsWith('--') ? argument.slice(2) : '';
    if (flag === 'runs') options.runs = Math.floor(count(argument, argv[++i]));
    else if (flag === 'budget-minutes') options.maxMinutes = count(argument, argv[++i]);
    else if (flag === 'all') options.all = true;
    else if (flag === 'base' && argv[i + 1]) options.base = argv[++i];
    else throw new Error(`Unknown or incomplete argument: ${argument}`);
  }
  if (options.runs < 1) throw new Error('--runs needs at least 1.');
  return options;
}

/** Whether a changed path is a unit-test file that runs without real data. */
export function isUnitTestFile(file) {
  const name = file.replaceAll('\\', '/');
  // The same files as `include` in vitest.config.ts.
  if (!/^(packages\/[^/]+\/test|scripts\/test|e2e)\/.*\.test\.ts$/.test(name)) return false;
  return !/-real(-data)?\.test\.ts$/.test(name);
}

/** The unit-test files among `changed` (paths relative to the repository root, sorted). */
export function selectTestFiles(changed) {
  return [
    ...new Set(changed.map((file) => file.replaceAll('\\', '/')).filter(isUnitTestFile)),
  ].sort();
}

/**
 * Runs `runOnce` up to `runs` times.
 * @param {object} plan
 * @param {() => Promise<boolean>} plan.runOnce one run of the files; whether it passed
 * @param {number} plan.runs
 * @param {number} plan.budgetMs the most time all the runs may take together
 * @param {() => number} plan.now the clock, in milliseconds
 * @param {(message: string) => void} plan.log
 * @returns {Promise<{ ok: boolean, done: number, stoppedEarly: boolean }>}
 */
export async function repeat({ runOnce, runs, budgetMs, now, log }) {
  const started = now();
  let longest = 0;
  for (let run = 1; run <= runs; run++) {
    // The next run is expected to take as long as the longest so far.
    if (run > 1 && now() - started + longest > budgetMs) {
      log(
        `Stopped after ${run - 1} of ${runs} runs: another would pass the time budget of ${Math.round(budgetMs / 60_000)} minutes. All ${run - 1} runs passed.`,
      );
      return { ok: true, done: run - 1, stoppedEarly: true };
    }
    log(`Run ${run} of ${runs}`);
    const runStarted = now();
    if (!(await runOnce())) {
      log(`Run ${run} of ${runs} FAILED.`);
      return { ok: false, done: run, stoppedEarly: false };
    }
    longest = Math.max(longest, now() - runStarted);
  }
  log(`All ${runs} runs passed.`);
  return { ok: true, done: runs, stoppedEarly: false };
}

/** The files `base` and HEAD differ in since their merge base (added, copied, modified, renamed). */
export function changedFiles(base, cwd = root) {
  const git = (args) => spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  const mergeBase = git(['merge-base', base, 'HEAD']);
  if (mergeBase.status !== 0) {
    throw new Error(
      `No merge base with ${base}: ${mergeBase.stderr.trim() || 'git failed'}\nThe checkout needs the history of the base branch (fetch-depth: 0 in CI).`,
    );
  }
  const diff = git([
    'diff',
    '--name-only',
    '--diff-filter=ACMR',
    `${mergeBase.stdout.trim()}...HEAD`,
  ]);
  if (diff.status !== 0) throw new Error(`git diff failed: ${diff.stderr.trim()}`);
  return diff.stdout.split('\n').filter(Boolean);
}

async function main() {
  const options = parseArguments(process.argv.slice(2), process.env);
  const files = options.all
    ? []
    : selectTestFiles(changedFiles(options.base)).filter((file) =>
        existsSync(path.join(root, file)),
      );
  if (!options.all && files.length === 0) {
    console.log(
      `No unit-test file is added or changed against ${options.base}; nothing to repeat.`,
    );
    return;
  }
  if (options.all) {
    console.log(`Repeating the whole unit-test suite up to ${options.runs} times.`);
  } else {
    console.log(`Repeating ${files.length} unit-test file(s) up to ${options.runs} times:`);
    for (const file of files) console.log(`  ${file}`);
  }
  const result = await repeat({
    runs: options.runs,
    budgetMs: options.maxMinutes * 60_000,
    now: Date.now,
    log: (message) => console.log(message),
    runOnce: async () =>
      (await runNpm(['exec', '--', 'vitest', 'run', ...files], { cwd: root })) === 0,
  });
  if (result.stoppedEarly && process.env.GITHUB_ACTIONS === 'true') {
    // Shows on the summary of the run, where a quiet pass would hide that it was cut short.
    console.log(`::warning::Stopped after ${result.done} of ${options.runs} runs (time budget)`);
  }
  if (!result.ok) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
