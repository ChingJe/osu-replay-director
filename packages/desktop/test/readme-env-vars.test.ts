/**
 * The README's "Environment variables" section lists every `ORD_*` variable the repository reads,
 * once. A variable that code starts to read without a row there, or a row left behind after the
 * last reader is gone, fails here, so a contributor who meets one in a test's output can look it up.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/** Places that hold code, scripts, tests and workflows (the README and the site are not code). */
const CODE_ROOTS = ['packages', 'e2e', 'scripts', 'test-support', 'helpers', '.github'];
const CODE_FILES = ['package.json', 'vitest.config.ts', 'vitest.e2e.config.ts'];
const CODE_EXTENSIONS = new Set(['.ts', '.mjs', '.js', '.cs', '.yml', '.json']);
const SKIPPED_FOLDERS = new Set([
  'node_modules',
  'dist',
  'bin',
  'obj',
  'test-results',
  'artifacts',
  '.git',
]);

/**
 * Names that look like variables but are test data, not something the code reads: a made-up
 * variable the environment-detection test checks is left alone.
 */
const NOT_VARIABLES = new Set(['ORD_OTHER']);

/** A name of the form `ORD_X…`, not part of a longer word (so `RECORD_BYTES` is not one). */
const VARIABLE = /(?<![A-Za-z0-9_])ORD_[A-Z][A-Z0-9_]*[A-Z0-9](?![A-Za-z0-9_])/g;

const THIS_FILE = fileURLToPath(import.meta.url);

function* codeFiles(folder: string): Generator<string> {
  for (const entry of readdirSync(folder)) {
    if (SKIPPED_FOLDERS.has(entry)) continue;
    const file = path.join(folder, entry);
    if (statSync(file).isDirectory()) yield* codeFiles(file);
    else if (CODE_EXTENSIONS.has(path.extname(file)) && file !== THIS_FILE) yield file;
  }
}

function variablesIn(text: string): string[] {
  return (text.match(VARIABLE) ?? []).filter((name) => !NOT_VARIABLES.has(name));
}

/** The variables the code reads, by the files that name them. */
function variablesInCode(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const files = [
    ...CODE_ROOTS.flatMap((folder) => [...codeFiles(path.join(ROOT, folder))]),
    ...CODE_FILES.map((file) => path.join(ROOT, file)),
  ];
  for (const file of files) {
    for (const name of new Set(variablesIn(readFileSync(file, 'utf8')))) {
      found.set(name, [...(found.get(name) ?? []), path.relative(ROOT, file)]);
    }
  }
  return found;
}

/** The README's "Environment variables" section, up to the next `## ` heading. */
function readmeSection(): string {
  const readme = readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const start = readme.indexOf('\n### Environment variables\n');
  expect(start, 'the "Environment variables" heading of the README').toBeGreaterThanOrEqual(0);
  const rest = readme.slice(start + 1);
  const end = rest.search(/\n## /);
  return end < 0 ? rest : rest.slice(0, end);
}

describe('the README environment variables', () => {
  const documented = new Set(variablesIn(readmeSection()));
  const used = variablesInCode();

  it('list every variable the code reads', () => {
    const missing = [...used].filter(([name]) => !documented.has(name));
    expect(
      missing.map(([name, files]) => `${name} (${files[0]})`),
      'add a row to the README table',
    ).toEqual([]);
  });

  it('list no variable that no code reads', () => {
    expect([...documented].filter((name) => !used.has(name))).toEqual([]);
  });

  it('give each variable in the table one row', () => {
    const rows = readmeSection()
      .split('\n')
      .map((line) => /^\| `(ORD_[A-Z0-9_]+)`/.exec(line)?.[1])
      .filter((name): name is string => name !== undefined);
    expect(rows.filter((name, index) => rows.indexOf(name) !== index)).toEqual([]);
  });
});
