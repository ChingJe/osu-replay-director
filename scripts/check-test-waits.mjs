// Fails when a test (packages/*/test, scripts/test, test-support, e2e) waits by a fixed time of its own: it
// imports or calls `sleep`, calls Playwright's `waitForTimeout`, builds a promise around
// `setTimeout`, or uses the promise form of `node:timers`. A fixed time is a guess that a busy
// machine can prove wrong. A unit test waits for the thing itself with `until`, lets the event
// loop turn with `nextTurn`, and keeps `quietFor` for a stretch in which nothing may happen; all
// three live in test-support/timing.ts, the one file that may use timers. An end-to-end test
// waits with Playwright's own waiting or with `untilValue` and `waitForStableLayout`, and lets real
// time pass only through the named helpers of e2e/timing.ts (`quietFor`, `playFor`, `letTimePass`,
// `spacedBy`, `sampleEvery`, and the polling helper `untilValue`); none of them owns a timer (they
// share the one in test-support/timing.ts); the deadline in e2e/layout.ts is the only e2e file
// that may use one. The files are .ts, .tsx, .mts, .js,
// .mjs and .cjs. Comments and the contents of string literals are not read, so a script that runs
// inside a page (as text) and a test of this check are not mistaken for waits.
import { readFileSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { root } from './lib.mjs';
import { blanked, closing } from './source-text.mjs';

const ADVICE =
  'Wait for the thing itself with `until`, let the event loop turn with `nextTurn`, or use `quietFor` for a time in which nothing may happen (all in test-support/timing.ts). In e2e/, wait with Playwright (`expect.poll`, `waitForFunction`, `waitFor`), `untilValue` from e2e/timing.ts or `waitForStableLayout`; real time only through the helpers of e2e/timing.ts.';

/** The files allowed to use timers: the unit-test timing helpers, and the e2e ones (helpers, a poll loop, a deadline). */
const TIMER_FILES = new Set(['test-support/timing.ts', 'e2e/layout.ts']);

/** Position of the `(` of `new Promise<...>(`, after the type arguments when there are any; -1 if none. */
function openOfConstructor(text, from) {
  let i = from;
  while (/\s/.test(text[i] ?? '')) i++;
  if (text[i] === '<') {
    let depth = 0;
    for (; i < text.length; i++) {
      if (text[i] === '<') depth++;
      // The `>` of an arrow type is not a closing bracket.
      else if (text[i] === '>' && text[i - 1] !== '=' && --depth === 0) {
        i++;
        break;
      }
    }
    while (/\s/.test(text[i] ?? '')) i++;
  }
  return text[i] === '(' ? i : -1;
}

/**
 * The fixed waits in a test file's text, as `{ line, problem }`.
 * @param {string} text
 * @returns {{ line: number, problem: string }[]}
 */
export function findFixedWaits(text) {
  const code = blanked(text);
  const lineOf = (index) => text.slice(0, index).split('\n').length;
  const found = [];
  const add = (index, problem) => found.push({ line: lineOf(index), problem });

  // `sleep(...)` called by its bare name (a method such as `clock.sleep(...)` is not this).
  for (const match of code.matchAll(/(?<![.\w$])sleep\s*\(/g)) {
    add(match.index, 'calls `sleep`.');
  }
  // Playwright's `waitForTimeout`, as a method or by its bare name.
  for (const match of code.matchAll(/(?<![\w$])waitForTimeout\s*\(/g)) {
    add(match.index, 'calls `waitForTimeout`.');
  }
  // `sleep` imported by name.
  for (const match of code.matchAll(/^\s*import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*['"]/gm)) {
    if (/(?<![\w$])sleep(?![\w$])/.test(match[1])) add(match.index, 'imports `sleep`.');
  }
  // The promise form of the timers.
  for (const match of text.matchAll(
    /^\s*import\b[^;]*?from\s*['"](?:node:)?timers\/promises['"]/gm,
  )) {
    add(match.index, 'imports the promise form of the timers.');
  }
  // The promise form of the timers, imported late or required.
  for (const match of text.matchAll(
    /\b(?:import|require)\s*\(\s*['"](?:node:)?timers\/promises['"]\s*\)/g,
  )) {
    // Not inside a comment or a string: the same place of the blanked text still has the call.
    if (/^(?:import|require)\s*\(/.test(code.slice(match.index))) {
      add(match.index, 'imports the promise form of the timers.');
    }
  }
  // A promise that a timer resolves. A timer that only rejects (a deadline on something that
  // should end by itself) is not a wait.
  for (const match of code.matchAll(/new\s+Promise\b/g)) {
    const open = openOfConstructor(code, match.index + match[0].length);
    if (open === -1) continue;
    const body = code.slice(open, closing(code, open));
    const resolver = /^\(\s*(?:async\s*)?(?:function\b[^(]*)?\(?\s*([A-Za-z_$][\w$]*)/.exec(
      body,
    )?.[1];
    if (resolver === undefined) continue;
    for (const timer of body.matchAll(/(?<![.\w$])setTimeout\s*\(/g)) {
      const start = timer.index + timer[0].length - 1;
      const call = body.slice(start, closing(body, start));
      if (new RegExp(`(?<![\\w$])${resolver}(?![\\w$])`).test(call)) {
        add(open + timer.index, 'builds a promise that a `setTimeout` resolves.');
      }
    }
  }
  return found.sort((a, b) => a.line - b.line);
}

// `fixtures` hold programs the tests start (a worker that is slow to start on purpose, say): what
// they wait for is not a test's wait.
const SKIPPED_FOLDERS = new Set(['node_modules', 'dist', 'bin', 'obj', 'artifacts', 'fixtures']);

/** The test files under `dir` (relative to the repo root), as relative POSIX paths. */
async function filesUnder(dir, wanted) {
  const found = [];
  const entries = await readdir(path.join(root, dir), { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const relative = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_FOLDERS.has(entry.name)) found.push(...(await filesUnder(relative, wanted)));
    } else if (/\.(ts|tsx|mts|js|mjs|cjs)$/.test(entry.name) && wanted(relative)) {
      found.push(relative);
    }
  }
  return found;
}

async function main() {
  const packages = (await readdir(path.join(root, 'packages'), { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  const files = [
    ...(
      await Promise.all(packages.map((name) => filesUnder(`packages/${name}/test`, () => true)))
    ).flat(),
    ...(await filesUnder('scripts/test', () => true)),
    ...(await filesUnder('test-support', (file) => !TIMER_FILES.has(file))),
    ...(await filesUnder('e2e', (file) => !TIMER_FILES.has(file))),
  ];
  const problems = [];
  for (const file of files) {
    const text = readFileSync(path.join(root, file), 'utf8');
    for (const { line, problem } of findFixedWaits(text)) {
      problems.push(`${file}:${line}: the test ${problem}`);
    }
  }
  if (problems.length > 0) {
    console.error(`${problems.join('\n')}\n${ADVICE}`);
    process.exit(1);
  }
  console.log(`No fixed waits in ${files.length} test files.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
