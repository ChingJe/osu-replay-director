// Runs one set of the unit tests (see `test-sets.mjs`); further arguments go to Vitest.
// Usage: node scripts/run-tests.mjs early|rest|quick|real-data [vitest options]
import path from 'node:path';
import { resolveFrom, root, run } from './lib.mjs';
import { setArguments } from './test-sets.mjs';

const [set, ...options] = process.argv.slice(2);
const vitest = path.join(path.dirname(resolveFrom(root, 'vitest/package.json')), 'vitest.mjs');
process.exitCode = await run(process.execPath, [vitest, 'run', ...setArguments(set), ...options], {
  cwd: root,
});
