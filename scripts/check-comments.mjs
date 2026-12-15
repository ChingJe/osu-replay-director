// Fails on two things in comments, so that the next contributor does not take them as precedent:
// a comment that uses one of the EXCUSES words to defend a shortcut, and a module header (the
// comment before the first statement of a source file) longer than HEADER_LINES. Only comments
// are read, never code or strings. The files that already break a rule are listed in
// comment-check.config.json with their current count; a count may only fall, and an entry that
// is no longer needed must go.
import { readFileSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { root } from './lib.mjs';
import { blanked } from './source-text.mjs';

const CONFIG = 'comment-check.config.json';

/** The longest module header, delimiters included. */
export const HEADER_LINES = 12;

const EXCUSE_ADVICE =
  'Fix the root cause, or leave the code as it is without an excuse and raise the problem separately. A workaround for an external bug or constraint is allowed when the same comment links its source (an https:// address with a host, anywhere in the comment).';
const HEADER_ADVICE =
  'A header says what the file is responsible for and what it leaves to others; the details of a behaviour belong at the function that enforces it.';

// Between two words of a phrase a comment may break the line, so the line marker is skipped too;
// a hyphen joins them as well. A phrase that is only the start or the end of a
// longer hyphenated word is another word.
const GAP = String.raw`(?:\s|\/\/|\*)+`;
const JOINED = String.raw`(?:\s|\/\/|\*|-)+`;
const PHRASE_START = String.raw`(?<![\w-])`;
const PHRASE_END = String.raw`(?![\w-])`;
/** The words that mark a shortcut being excused, as [what the message shows, pattern]. */
const EXCUSES = [
  ['workaround', String.raw`\bwork-?arounds?\b`],
  ['work around', String.raw`\bwork(?:s|ed|ing)?${GAP}around\b`],
  ['hack', String.raw`\bhack(?:s|y|ed|ing)?\b`],
  ['kludge', String.raw`\bkludg(?:e|es|y)\b`],
  ['stopgap', String.raw`\bstop-?gaps?\b`],
  ['band-aid', String.raw`\bband[-\s]?aids?\b`],
  ['quick fix', String.raw`\bquick[-\s]fix(?:es)?\b`],
  ['for now', String.raw`${PHRASE_START}for${JOINED}now${PHRASE_END}`],
  [
    'for the time being',
    String.raw`${PHRASE_START}for${JOINED}the${JOINED}time${JOINED}being${PHRASE_END}`,
  ],
].map(([word, pattern]) => ({ word, pattern: new RegExp(pattern, 'gi') }));

/** An external address: a host with a dot, not the bare scheme. */
const LINK = /https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+/i;

/** The extensions of the files that are read. */
const EXTENSIONS = /\.(?:ts|tsx|mts|cts|js|mjs|cjs)$/;
/** Folders of installed packages and build output, never read. */
const SKIPPED_FOLDERS = new Set(['node_modules', 'dist', 'bin', 'obj', 'artifacts']);

/**
 * The comments of `text` as groups: one block comment, or a run of `//` comments on consecutive
 * lines. Each group is `{ start, end }` into `text`.
 * @param {string} text
 */
function commentGroups(text) {
  const spans = [];
  blanked(text, (start, end) => spans.push({ start, end, line: text.startsWith('//', start) }));
  const groups = [];
  for (const span of spans) {
    const last = groups.at(-1);
    if (
      last?.line &&
      span.line &&
      /^\n[ \t]*$/.test(text.slice(last.end, span.start)) // the next line, nothing before it
    ) {
      last.end = span.end;
    } else {
      groups.push({ ...span });
    }
  }
  return groups;
}

const lineOf = (text, index) => text.slice(0, index).split('\n').length;

/**
 * The excusing words in the comments of a file, as `{ line, word }`. A comment that links its
 * source (an `https://` address) is an external constraint and is left alone.
 * @param {string} text
 * @returns {{ line: number, word: string }[]}
 */
export function findExcuses(text) {
  const found = [];
  for (const { start, end } of commentGroups(text)) {
    const comment = text.slice(start, end);
    if (LINK.test(comment)) continue;
    for (const { word, pattern } of EXCUSES) {
      for (const match of comment.matchAll(pattern)) {
        found.push({ at: start + match.index, line: lineOf(text, start + match.index), word });
      }
    }
  }
  return found.sort((a, b) => a.at - b.at).map(({ line, word }) => ({ line, word }));
}

/**
 * The number of lines of the comments before the first statement of a file, delimiters included
 * (blank lines between them are not counted). A shebang line is not a comment. When an earlier
 * comment is the header, a doc comment right above the first statement documents that statement
 * and is left out; a lone block comment there is the header, and so is one above an import.
 * @param {string} text
 */
export function headerLength(text) {
  const shebang = /^\uFEFF?#![^\n]*/.exec(text)?.[0].length ?? 0;
  const first = blanked(text).slice(shebang).search(/\S/);
  const statement = first === -1 ? text.length : shebang + first;
  const before = commentGroups(text).filter(({ end }) => end <= statement);
  const last = before.at(-1);
  if (
    before.length > 1 &&
    text.startsWith('/**', last.start) &&
    !/^import\b/.test(text.slice(statement)) &&
    text.slice(last.end, statement).split('\n').length <= 2
  ) {
    before.pop();
  }
  return before.reduce((sum, { start, end }) => sum + text.slice(start, end).split('\n').length, 0);
}

/**
 * The problems of the files against the allowed exceptions: `kind` says which advice goes with
 * a message (`config` ones need none).
 * @param {{ checked: Map<string, { text: string, header: boolean }> , config: { headers: Record<string, number>, words: Record<string, number> } }} input
 * @returns {{ kind: 'excuse' | 'header' | 'config', message: string }[]}
 */
export function checkComments({ checked, config }) {
  const problems = [];
  const add = (kind, message) => problems.push({ kind, message });
  const words = new Map();
  for (const [file, { text, header }] of checked) {
    const excuses = findExcuses(text);
    words.set(file, excuses.length);
    const listed = config.words[file] ?? 0;
    if (excuses.length > listed) {
      const where = excuses.map(({ line, word }) => `line ${line} "${word}"`).join(', ');
      add(
        'excuse',
        `${file}: ${excuses.length} excusing ${excuses.length === 1 ? 'word' : 'words'} (${where}); ${listed} allowed.`,
      );
    }
    if (header) {
      const lines = headerLength(text);
      const allowed = Math.max(HEADER_LINES, config.headers[file] ?? 0);
      if (lines > allowed) {
        add('header', `${file}: the header is ${lines} lines; ${allowed} allowed.`);
      }
    }
  }
  for (const [file, count] of Object.entries(config.words)) {
    const actual = words.get(file);
    if (actual === undefined) {
      add('config', `${file}: listed under "words" in ${CONFIG} but not checked.`);
    } else if (actual < count) {
      const fix = actual === 0 ? 'remove it from' : `lower it to ${actual} in`;
      add(
        'config',
        `${file}: has ${actual} excusing words, not ${count}; ${fix} "words" in ${CONFIG}.`,
      );
    }
  }
  for (const [file, count] of Object.entries(config.headers)) {
    const entry = checked.get(file);
    if (entry === undefined || !entry.header) {
      add('config', `${file}: listed under "headers" in ${CONFIG} but its header is not checked.`);
      continue;
    }
    const lines = headerLength(entry.text);
    if (count <= HEADER_LINES) {
      add(
        'config',
        `${file}: a header of ${HEADER_LINES} lines or fewer is within the limit; remove it from "headers" in ${CONFIG}.`,
      );
    } else if (lines < count) {
      const fix = lines <= HEADER_LINES ? 'remove it from' : `lower it to ${lines} in`;
      add(
        'config',
        `${file}: the header is ${lines} lines, not ${count}; ${fix} "headers" in ${CONFIG}.`,
      );
    }
  }
  return problems;
}

/** The files under `dir` (relative to the repo root) with a wanted extension. */
async function filesUnder(dir, header) {
  const entries = await readdir(path.join(root, dir), { withFileTypes: true }).catch(() => []);
  const found = [];
  for (const entry of entries) {
    const relative = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_FOLDERS.has(entry.name)) found.push(...(await filesUnder(relative, header)));
    } else if (EXTENSIONS.test(entry.name)) {
      found.push({ file: relative, header });
    }
  }
  return found;
}

async function main() {
  const packages = (await readdir(path.join(root, 'packages'), { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  const scripts = (await filesUnder('scripts', true)).map((entry) => ({
    ...entry,
    // The tests of the scripts are tests: their headers are not limited.
    header: !entry.file.startsWith('scripts/test/'),
  }));
  const listed = [
    ...(
      await Promise.all(
        packages.flatMap((name) => [
          filesUnder(`packages/${name}/src`, true),
          filesUnder(`packages/${name}/test`, false),
        ]),
      )
    ).flat(),
    ...scripts,
    ...(await filesUnder('e2e', false)),
    ...(await filesUnder('test-support', false)),
  ];
  const checked = new Map(
    listed.map(({ file, header }) => [
      file,
      { text: readFileSync(path.join(root, file), 'utf8'), header },
    ]),
  );
  const config = JSON.parse(readFileSync(path.join(root, CONFIG), 'utf8'));
  const problems = checkComments({ checked, config });
  if (problems.length > 0) {
    console.error(problems.map(({ message }) => message).join('\n'));
    if (problems.some(({ kind }) => kind === 'excuse')) console.error(EXCUSE_ADVICE);
    if (problems.some(({ kind }) => kind === 'header')) console.error(HEADER_ADVICE);
    process.exitCode = 1;
  } else {
    console.log(`Comments OK (${checked.size} files checked).`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
