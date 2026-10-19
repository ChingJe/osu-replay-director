// Fails when a source file is longer than the line limit of its folder.
// Limits and the list of allowed exceptions live in file-size.config.json.
// An exception must name an existing file that is still over the limit, so
// the list shrinks as files are split.
import { readFileSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { root } from './lib.mjs';

const CODE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.mjs',
  '.cjs',
  '.css',
  '.cs',
]);
/** Folders of installed packages and build output, never checked. */
const SKIPPED_FOLDERS = new Set(['node_modules', 'bin', 'obj', 'artifacts', 'dist']);

const config = JSON.parse(readFileSync(path.join(root, 'file-size.config.json'), 'utf8'));

/** Folders matching a limit pattern, where `*` stands for one path segment. */
async function expand(pattern) {
  let dirs = [''];
  for (const segment of pattern.split('/')) {
    const next = [];
    for (const dir of dirs) {
      if (segment !== '*') {
        next.push(path.posix.join(dir, segment));
        continue;
      }
      const entries = await readdir(path.join(root, dir), { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (entry.isDirectory()) next.push(path.posix.join(dir, entry.name));
      }
    }
    dirs = next;
  }
  return dirs;
}

/** Code files under `dir` (repository-relative, `/`-separated). */
async function codeFiles(dir) {
  const entries = await readdir(path.join(root, dir), {
    recursive: true,
    withFileTypes: true,
  }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile() && CODE_EXTENSIONS.has(path.extname(entry.name)))
    .map((entry) =>
      path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'),
    )
    .filter((file) => !file.split('/').some((segment) => SKIPPED_FOLDERS.has(segment)));
}

function lineCount(file) {
  const text = readFileSync(path.join(root, file), 'utf8');
  if (text === '') return 0;
  const newlines = text.split('\n').length - 1;
  return text.endsWith('\n') ? newlines : newlines + 1;
}

const problems = [];
const checked = new Set();
for (const [pattern, limit] of Object.entries(config.limits)) {
  for (const dir of await expand(pattern)) {
    for (const file of await codeFiles(dir)) {
      checked.add(file);
      const lines = lineCount(file);
      const allowed = Object.hasOwn(config.allow, file);
      if (lines > limit && !allowed) {
        problems.push(
          `${file}: ${lines} lines (limit ${limit}). Split it, or add it to "allow" in file-size.config.json with a reason.`,
        );
      } else if (lines <= limit && allowed) {
        problems.push(
          `${file}: ${lines} lines is within the limit of ${limit}; remove it from "allow" in file-size.config.json.`,
        );
      }
    }
  }
}
for (const [file, reason] of Object.entries(config.allow)) {
  if (!checked.has(file)) {
    problems.push(`${file}: listed in "allow" but not found under any limited folder.`);
  }
  if (typeof reason !== 'string' || reason.trim() === '') {
    problems.push(`${file}: an "allow" entry needs a reason.`);
  }
}

if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exitCode = 1;
} else {
  console.log(`File sizes OK (${checked.size} files checked).`);
}
