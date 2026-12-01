// The parts of `scripts/test-e2e.mjs` that decide how a run with several workers is split, kept
// apart so that a test can check them (`e2e/e2e-parallel.test.ts`).
import os from 'node:os';
import path from 'node:path';

/** The most workers a run takes: more apps than this on one machine only slow each other down. */
export const MAX_WORKERS = 4;

/**
 * The workers `value` (the text of `ORD_E2E_WORKERS`) asks for: its whole number when that is 2 or
 * more, at most `MAX_WORKERS` (`capped` says it was more), else 1.
 * @param {string | undefined} value
 * @returns {{ count: number; capped: boolean }}
 */
export function workersAsked(value) {
  const asked = Math.floor(Number(value));
  if (!(asked > 1)) return { count: 1, capped: false };
  return { count: Math.min(asked, MAX_WORKERS), capped: asked > MAX_WORKERS };
}

/**
 * The command line that lists the files a run of `args` (Vitest's, as `test-e2e.mjs` builds them:
 * the program, `run`, then the configuration and what the user passed) would take. What the user
 * passed stays as it is, so that the list is the one the run would make, whatever the form of
 * their options (`--retry 2` as much as `--retry=2`).
 * @param {string[]} args
 * @returns {string[]}
 */
export function listArgs(args) {
  const [program, , ...rest] = args;
  return [program, 'list', '--filesOnly', ...rest];
}

/**
 * The test files `vitest list --filesOnly` printed: its lines that are paths of end-to-end test
 * files (the rest is whatever else Vitest says).
 * @param {string} output
 * @returns {string[]}
 */
export function filesOfList(output) {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim().replaceAll('\\', '/'))
    .filter((line) => /^e2e\/.+\.e2e\.ts$/.test(line));
}

/**
 * Which of the lanes to run, by their index, given how many files each has (null: Vitest could not
 * say, so it is run and left to say). A lane with no file is left out only when another has
 * some (a filter that names files of one lane only); when every lane is empty the first runs,
 * so that Vitest itself says there is nothing to run.
 * @param {(number | null)[]} counts
 * @returns {number[]}
 */
export function lanesToRun(counts) {
  const some = counts.some((count) => count !== 0);
  return counts.flatMap((count, index) => (count !== 0 || (!some && index === 0) ? [index] : []));
}

/**
 * The file a worker leaves when it could not start a test file for want of memory, so that the
 * files after it fail at once instead of each waiting as long (`runId` names the run).
 * @param {string} runId
 * @returns {string}
 */
export function gateMarkerPath(runId) {
  return path.join(os.tmpdir(), `ord-e2e-gate-${runId}.txt`);
}
