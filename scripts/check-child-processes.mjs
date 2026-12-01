// Fails when a program is started through `node:child_process` without `windowsHide`. On Windows,
// a console program (ffmpeg, cmd.exe, PowerShell, reg.exe, Node itself) started by a process that
// has no console of its own (the Electron app, or anything it starts) gets a new console window,
// which flashes on the desktop unless `windowsHide` is set. Whether the parent has a console
// depends on who started it, so every call passes the option, in the app, the tests and the
// scripts alike. With `windowsHide`, a child that inherits a standard stream still shares the
// parent's console; one whose streams are all pipes gets a console of its own that is never shown.
//
// A call must set `windowsHide: true` or `windowsHide: false` in its own arguments
// (`{ ...options, windowsHide: true }` is fine). `false` is for a program with windows of its own
// (the app), whose first window the option would hide, and needs a comment on the same line or
// the line before that says why. Options built elsewhere cannot be checked, and neither can the
// function passed on (`const run = promisify(execFile)`), so both are reported. A function that is
// called the moment it is picked (`(custom ?? spawn)(…)`, `promisify(execFile)(…)`,
// `require('node:child_process').spawn(…)`) is checked in that call. `typeof spawn` in a type is
// not a use. Comments and strings are not read. The files are .ts, .tsx, .mts, .js, .mjs and .cjs
// under the repo root.
import { readFileSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { root } from './lib.mjs';
import { blanked, closing } from './source-text.mjs';

const ADVICE =
  'Pass `windowsHide: true` in the call itself (for example `{ stdio: "inherit", windowsHide: true }`), so that the program opens no console window on Windows; only a program with windows of its own (the app) takes `windowsHide: false`, with a comment that says why.';

/** The functions of `node:child_process` that start a program. */
const STARTERS = new Set([
  'spawn',
  'spawnSync',
  'exec',
  'execSync',
  'execFile',
  'execFileSync',
  'fork',
]);

/** The names a file gives the starters, and the names it gives the whole module. */
function importedNames(text, code) {
  const starters = new Map(); // local name → function name
  const modules = new Set();
  const declarations = []; // [start, end) of the imports, which are not uses
  const isCode = (index, word) => code.startsWith(word, index);
  const specifier = String.raw`['"](?:node:)?child_process['"]`;
  for (const match of text.matchAll(
    new RegExp(
      String.raw`\bimport\s+(type\s+)?(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*${specifier}`,
      'g',
    ),
  )) {
    if (match[1] !== undefined || !isCode(match.index, 'import')) continue;
    declarations.push([match.index, match.index + match[0].length]);
    for (const part of match[2].split(',')) {
      const named = /^\s*(type\s+)?([\w$]+)(?:\s+as\s+([\w$]+))?\s*$/.exec(part);
      if (named && named[1] === undefined && STARTERS.has(named[2])) {
        starters.set(named[3] ?? named[2], named[2]);
      }
    }
  }
  for (const match of text.matchAll(
    new RegExp(
      String.raw`\bimport\s+(?:\*\s+as\s+)?([\w$]+)\s*(?:,\s*\{[^}]*\})?\s*from\s*${specifier}`,
      'g',
    ),
  )) {
    if (isCode(match.index, 'import') && match[1] !== 'type') modules.add(match[1]);
  }
  for (const match of text.matchAll(
    new RegExp(
      String.raw`\b(?:const|let|var)\s+(\{[^}]*\}|[\w$]+)\s*=\s*(?:await\s+import|require)\s*\(\s*${specifier}\s*\)`,
      'g',
    ),
  )) {
    if (!isCode(match.index, match[0].slice(0, 3))) continue;
    declarations.push([match.index, match.index + match[0].length]);
    if (!match[1].startsWith('{')) {
      modules.add(match[1]);
      continue;
    }
    for (const part of match[1].slice(1, -1).split(',')) {
      const named = /^\s*([\w$]+)(?:\s*:\s*([\w$]+))?\s*$/.exec(part);
      if (named && STARTERS.has(named[1])) starters.set(named[2] ?? named[1], named[1]);
    }
  }
  // The module loaded and used in one go: `require('node:child_process').spawn(…)`.
  const inline = [];
  for (const match of text.matchAll(
    new RegExp(
      String.raw`(?:\brequire\s*\(\s*${specifier}\s*\)|\(\s*await\s+import\s*\(\s*${specifier}\s*\)\s*\))\s*\.\s*([\w$]+)`,
      'g',
    ),
  )) {
    if ((isCode(match.index, 'require') || isCode(match.index, '(')) && STARTERS.has(match[1])) {
      inline.push({ index: match.index, end: match.index + match[0].length, name: match[1] });
    }
  }
  return { starters, modules, declarations, inline };
}

/**
 * The places in a file's text that start a program without `windowsHide`, as `{ line, problem }`.
 * @param {string} text
 * @returns {{ line: number, problem: string }[]}
 */
export function findUnhiddenChildren(text) {
  const commentLines = new Set();
  const lineOf = (index) => text.slice(0, index).split('\n').length;
  const code = blanked(text, (start, end) => {
    for (let line = lineOf(start); line <= lineOf(end); line++) commentLines.add(line);
  });
  const { starters, modules, declarations, inline } = importedNames(text, code);
  if (starters.size === 0 && modules.size === 0 && inline.length === 0) return [];
  const found = [];
  const checkUse = (index, end, name) => {
    let open = end;
    while (/\s/.test(code[open] ?? '')) open++;
    // The last thing in brackets that are called at once (`(options.spawn ?? spawn)(…)`,
    // `promisify(execFile)(…)`): that next call is the one that starts the program.
    const calledAfter = /^\)\s*\(/.exec(code.slice(open));
    if (calledAfter) open += calledAfter[0].length - 1;
    if (code[open] !== '(') {
      found.push({
        line: lineOf(index),
        problem: `passes \`${name}\` on, so its options cannot be checked.`,
      });
      return;
    }
    const call = code.slice(open, closing(code, open));
    const option = /(?<![\w$])windowsHide(?![\w$])(\s*:\s*(?:(true|false)(?![\w$]))?)?/.exec(call);
    if (option === null) {
      found.push({ line: lineOf(index), problem: `calls \`${name}\` without \`windowsHide\`.` });
    } else if (option[2] === undefined) {
      found.push({
        line: lineOf(open + option.index),
        problem: `calls \`${name}\` with a \`windowsHide\` that is not \`true\` or \`false\`.`,
      });
    } else if (option[2] === 'false') {
      const line = lineOf(open + option.index);
      if (!commentLines.has(line) && !commentLines.has(line - 1)) {
        found.push({
          line,
          problem: `calls \`${name}\` with \`windowsHide: false\` and no comment that says why.`,
        });
      }
    }
  };
  // Not a use: the import itself, a key of the same name (`{ spawn: … }`), a type (`typeof spawn`).
  const isUse = (index, word) =>
    !declarations.some(([start, end]) => index >= start && index < end) &&
    !/\btypeof\s+$/.test(code.slice(Math.max(0, index - 20), index)) &&
    !/^\s*:(?!:)/.test(code.slice(index + word.length, index + word.length + 20));
  for (const [local, name] of starters) {
    // A method of the same name (`worker.spawn()`) is not this one.
    for (const match of code.matchAll(
      new RegExp(String.raw`(?<![.\w$])${local.replace('$', '\\$')}(?![\w$])`, 'g'),
    )) {
      if (isUse(match.index, local)) checkUse(match.index, match.index + local.length, name);
    }
  }
  for (const module of modules) {
    for (const match of code.matchAll(
      new RegExp(String.raw`(?<![.\w$])${module.replace('$', '\\$')}\s*\.\s*([\w$]+)`, 'g'),
    )) {
      if (
        STARTERS.has(match[1]) &&
        !/\btypeof\s+$/.test(code.slice(Math.max(0, match.index - 20), match.index))
      ) {
        checkUse(match.index, match.index + match[0].length, match[1]);
      }
    }
  }
  for (const { index, end, name } of inline) checkUse(index, end, name);
  return found.sort((a, b) => a.line - b.line);
}

const SKIPPED_FOLDERS = new Set([
  'node_modules',
  'dist',
  'out',
  'bin',
  'obj',
  'artifacts',
  'cache',
  '.git',
  '.vitepress-cache',
]);

/** The source files under `dir` (relative to the repo root), as relative POSIX paths. */
async function sourcesUnder(dir) {
  const found = [];
  for (const entry of await readdir(path.join(root, dir), { withFileTypes: true })) {
    const relative = dir === '' ? entry.name : path.posix.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_FOLDERS.has(entry.name)) found.push(...(await sourcesUnder(relative)));
    } else if (/\.(ts|tsx|mts|js|mjs|cjs)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      found.push(relative);
    }
  }
  return found;
}

async function main() {
  const files = await sourcesUnder('');
  const problems = [];
  for (const file of files) {
    for (const { line, problem } of findUnhiddenChildren(
      readFileSync(path.join(root, file), 'utf8'),
    )) {
      problems.push(`${file}:${line}: ${problem}`);
    }
  }
  if (problems.length > 0) {
    console.error(`${problems.join('\n')}\n${ADVICE}`);
    process.exit(1);
  }
  console.log(`Every child process is started with windowsHide (${files.length} files).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
