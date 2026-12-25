// Fails on comments that excuse a shortcut, module headers over HEADER_LINES and other comments over
// COMMENT_LINES; the files that already break a rule are listed in comment-check.config.json.
import { readFileSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'oxc-parser';
import { root } from './lib.mjs';
import { blanked } from './source-text.mjs';

const CONFIG = 'comment-check.config.json';

/** The longest module header, in lines of text (see `countedLines`). */
export const HEADER_LINES = 2;
/** The longest comment after the header, in lines of text. */
export const COMMENT_LINES = 3;
/** The longest comment after the header that links its external source. */
export const LINKED_LINES = 6;
/** The characters of a line of text that count as one line (the formatter's line width). */
const LINE_WIDTH = 100;
/** The longest reason after a tool directive that counts as no line. */
const DIRECTIVE_REASON = 60;

const EXCUSE_ADVICE =
  'Fix the root cause, or leave the code as it is without an excuse and raise the problem separately. A workaround for an external bug or constraint is allowed when the same comment links its source (an https:// address with a host, anywhere in the comment).';
const LENGTH_ADVICE = `By default code has no comments. A comment is kept only for an osu! rule or an odd behaviour of an external program (with its source), a place that breaks if changed or looks like a mistake, or a unit, range or meaning of null that names and types cannot say; a header says in at most ${HEADER_LINES} lines what the file is for. A comment that links its external source (an https:// address with a host) may have ${LINKED_LINES} lines; the lines of a licence notice are not counted. A file listed in ${CONFIG} may keep its count but not raise it.`;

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
/** A tool directive at the start of a line: the token, and for biome the rule it names. */
const DIRECTIVE =
  /^(?:@ts-[a-z-]+|biome-ignore(?:-all|-start|-end)?(?:\s+(?:lint|format|assist|syntax)(?:\/[\w-]+)*(?:\([^)]*\))?)*\s*:?|prettier-ignore\b|<reference\b[^>]*>)/;
/** A line of a C# doc comment that is only tags, such as `<summary>`. */
const TAGS_ONLY = /^(?:<\/?[a-z]+\s*\/?>\s*)+$/i;
/** A JSDoc tag that gives a type, which a line may hold with no words. */
const TYPE_TAG = /^@(?:param|returns?|type|typedef|template|property|satisfies)\b\s*/;
const COPYRIGHT = /\bcopyright\b/i;
const LICENCE = /\blicen[cs](?:e[ds]?|ing)\b/i;

/** The extensions of the files that are read. */
const EXTENSIONS = /\.(?:ts|tsx|mts|cts|js|mjs|cjs|cs)$/;
/** Folders of installed packages and build output, never read. */
const SKIPPED_FOLDERS = new Set(['node_modules', 'dist', 'bin', 'obj', 'artifacts']);

/**
 * Where the comments of a file are, as `{ start, end }` in source order: from the parser for
 * JavaScript and TypeScript, which knows regular expressions, and from `blanked` for C#.
 * @param {string} text
 * @param {string} file its name; the extension picks the language
 */
function commentSpans(text, file) {
  if (file.endsWith('.cs')) {
    const spans = [];
    blanked(text, (start, end) => spans.push({ start, end }), { csharp: true });
    return spans;
  }
  const { comments, errors } = parseSync(file, text);
  if (errors.length > 0) throw new Error(`${file} cannot be parsed: ${errors[0].message}`);
  return comments.map(({ start, end }) => ({ start, end }));
}

/** The file read last: each is asked about several times in a row, and parsing it is the slow part. */
let parsed = { text: '', file: '', runs: [] };

/**
 * The comments of a file as runs: one block comment, or `//` comments on consecutive lines with
 * nothing before them.
 */
function commentRuns(text, file) {
  if (parsed.text === text && parsed.file === file) return parsed.runs;
  const runs = [];
  for (const span of commentSpans(text, file)) {
    const line = text.startsWith('//', span.start);
    const last = runs.at(-1);
    if (last?.line && line && /^\r?\n[ \t]*$/.test(text.slice(last.end, span.start))) {
      last.end = span.end;
    } else {
      runs.push({ ...span, line });
    }
  }
  parsed = { text, file, runs };
  return runs;
}

/**
 * Runs with only spaces and at most one line break between them, of any style, as one comment:
 * splitting a comment does not make it shorter. An empty line between keeps them apart.
 */
function merged(text, runs) {
  const groups = [];
  for (const { start, end } of runs) {
    const last = groups.at(-1);
    if (last && /^[ \t]*(?:\r?\n)?[ \t]*$/.test(text.slice(last.end, start))) last.end = end;
    else groups.push({ start, end });
  }
  return groups;
}

const lineOf = (text, index) => text.slice(0, index).split('\n').length;

/** Whether a JSDoc line only gives a type: the tag, a `{type}` and at most a name. */
function onlyType(line) {
  const tag = TYPE_TAG.exec(line);
  if (!tag) return false;
  let rest = line.slice(tag[0].length);
  if (rest.startsWith('{')) {
    let depth = 0;
    let end = 0;
    while (end < rest.length && (end === 0 || depth > 0)) {
      if (rest[end] === '{') depth++;
      else if (rest[end] === '}') depth--;
      end++;
    }
    rest = rest.slice(end).trim();
  }
  return /^(?:\[?[\w$.]+(?:=[^\s\]]*)?\]?)?$/.test(rest);
}

/**
 * The words of one line of a comment, or '' for a line without any: delimiters, an empty line,
 * C# doc tags alone, a JSDoc line that only gives a type, or a tool directive with a short reason.
 */
function wordsOf(raw) {
  const line = raw
    .trim()
    .replace(/\*\/$/, '')
    .replace(/^(?:\/\/\/?|\/\*+|\*)/, '')
    .trim();
  const directive = DIRECTIVE.exec(line);
  if (directive) {
    const reason = line.slice(directive[0].length).replace(/^[\s:-]+/, '');
    return reason.length > DIRECTIVE_REASON ? reason : '';
  }
  return TAGS_ONLY.test(line) || onlyType(line) ? '' : line;
}

/**
 * The lines of text of a comment: each line with words counts once for every LINE_WIDTH
 * characters. In a notice that names a copyright and a licence, the lines naming them are free.
 * @param {string} comment
 */
function countedLines(comment) {
  const notice = COPYRIGHT.test(comment) && LICENCE.test(comment);
  let count = 0;
  for (const raw of comment.split('\n')) {
    const words = wordsOf(raw);
    if (words === '' || (notice && (COPYRIGHT.test(words) || LICENCE.test(words)))) continue;
    count += Math.ceil(words.length / LINE_WIDTH);
  }
  return count;
}

/**
 * The excusing words in the comments of a file, as `{ line, word }`. A comment that links its
 * source (an `https://` address) is an external constraint and is left alone.
 * @param {string} text
 * @param {string} [file] its name; the extension picks the language
 * @returns {{ line: number, word: string }[]}
 */
export function findExcuses(text, file = 'file.ts') {
  const found = [];
  for (const { start, end } of merged(text, commentRuns(text, file))) {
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

// The header is every comment before the first statement (a shebang is none). After an earlier
// comment, a doc comment right above the statement documents it and is not part of the header,
// unless the statement is an import or a `using`.
function splitHeader(text, file) {
  const runs = commentRuns(text, file);
  let statement = /^\uFEFF?(?:#![^\n]*)?/.exec(text)[0].length;
  let before = 0;
  for (;;) {
    while (statement < text.length && /\s/.test(text[statement])) statement++;
    if (runs[before]?.start !== statement) break;
    statement = runs[before].end;
    before++;
  }
  const header = runs.slice(0, before);
  const last = header.at(-1);
  if (
    header.length > 1 &&
    /^(?:\/\*\*|\/\/\/(?!\s*<reference\b))/.test(text.slice(last.start)) &&
    !/^(?:import|using)\b/.test(text.slice(statement)) &&
    text.slice(last.end, statement).split('\n').length <= 2
  ) {
    header.pop();
  }
  return {
    header: merged(text, header),
    rest: merged(text, runs.slice(header.length)),
  };
}

/**
 * The lines of text of the comments before the first statement of a file.
 * @param {string} text
 * @param {string} [file] its name; the extension picks the language
 */
export function headerLength(text, file = 'file.ts') {
  return splitHeader(text, file).header.reduce(
    (sum, { start, end }) => sum + countedLines(text.slice(start, end)),
    0,
  );
}

/**
 * The comments after the header over their limit, as `{ line, lines }`: where each starts and
 * its lines of text. The limit is COMMENT_LINES, or LINKED_LINES for one that links its source.
 * @param {string} text
 * @param {string} [file] its name; the extension picks the language
 * @returns {{ line: number, lines: number }[]}
 */
export function longComments(text, file = 'file.ts') {
  return splitHeader(text, file)
    .rest.map(({ start, end }) => {
      const comment = text.slice(start, end);
      return {
        line: lineOf(text, start),
        lines: countedLines(comment),
        limit: LINK.test(comment) ? LINKED_LINES : COMMENT_LINES,
      };
    })
    .filter(({ lines, limit }) => lines > limit)
    .map(({ line, lines }) => ({ line, lines }));
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/**
 * The problems of the files against the allowed exceptions; `kind` picks the advice (`config`
 * needs none). A file with `limited` false (a test) is read for excusing words only.
 * @param {{ checked: Map<string, { text: string, limited: boolean }>, config: { headers: Record<string, number>, comments: Record<string, number>, words: Record<string, number> } }} input
 * @returns {{ kind: 'excuse' | 'length' | 'config', message: string }[]}
 */
export function checkComments({ checked, config }) {
  const problems = [];
  const add = (kind, message) => problems.push({ kind, message });
  const words = new Map();
  const counts = new Map();
  for (const [file, { text, limited }] of checked) {
    const excuses = findExcuses(text, file);
    words.set(file, excuses.length);
    const listed = config.words[file] ?? 0;
    if (excuses.length > listed) {
      const where = excuses.map(({ line, word }) => `line ${line} "${word}"`).join(', ');
      add(
        'excuse',
        `${file}: ${excuses.length} excusing ${excuses.length === 1 ? 'word' : 'words'} (${where}); ${listed} allowed.`,
      );
    }
    if (!limited) continue;
    const lines = headerLength(text, file);
    const allowed = Math.max(HEADER_LINES, config.headers[file] ?? 0);
    if (lines > allowed) {
      add('length', `${file}: the header is ${lines} lines; ${allowed} allowed.`);
    }
    const long = longComments(text, file);
    const total = long.reduce((sum, comment) => sum + comment.lines, 0);
    counts.set(file, { header: lines, long: total });
    const allowedLong = config.comments[file] ?? 0;
    if (total > allowedLong) {
      const where = long.map(({ line, lines }) => `line ${line}: ${lines}`).join(', ');
      add(
        'length',
        `${file}: ${plural(long.length, 'comment')} over the limit (${where}), ${total} lines in all; ${allowedLong} allowed.`,
      );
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
  const countsOf = (file, section) => {
    const found = counts.get(file);
    if (found) return found;
    add(
      'config',
      checked.has(file)
        ? `${file}: listed under "${section}" in ${CONFIG} but its comments are not limited.`
        : `${file}: no such file is checked; remove it from "${section}" in ${CONFIG}, or give its entry the file's new name.`,
    );
    return undefined;
  };
  for (const [file, count] of Object.entries(config.headers)) {
    const lines = countsOf(file, 'headers')?.header;
    if (lines === undefined) continue;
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
  for (const [file, count] of Object.entries(config.comments)) {
    const total = countsOf(file, 'comments')?.long;
    if (total === undefined) continue;
    if (total < count) {
      const fix = total === 0 ? 'remove it from' : `lower it to ${total} in`;
      add(
        'config',
        `${file}: its comments over the limit have ${total} lines in all, not ${count}; ${fix} "comments" in ${CONFIG}.`,
      );
    }
  }
  return problems;
}

/** The files under `dir` (relative to `base`) with a wanted extension. */
async function filesUnder(base, dir, limited) {
  const entries = await readdir(path.join(base, dir), { withFileTypes: true }).catch(() => []);
  const found = [];
  for (const entry of entries) {
    const relative = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_FOLDERS.has(entry.name)) {
        found.push(...(await filesUnder(base, relative, limited)));
      }
    } else if (EXTENSIONS.test(entry.name)) {
      found.push({ file: relative, limited });
    }
  }
  return found;
}

/** The files of the `sources` and `tests` folders of each folder right under `parent`. */
async function filesOfEach(base, parent, sources, tests) {
  const entries = await readdir(path.join(base, parent), { withFileTypes: true }).catch(() => []);
  const names = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  const lists = await Promise.all(
    names.flatMap((name) => [
      ...sources.map((folder) => filesUnder(base, `${parent}/${name}/${folder}`, true)),
      ...tests.map((folder) => filesUnder(base, `${parent}/${name}/${folder}`, false)),
    ]),
  );
  return lists.flat();
}

/**
 * The files the check reads under `base`, as `{ file, limited }`; tests are not limited.
 * @param {string} [base]
 * @returns {Promise<{ file: string, limited: boolean }[]>}
 */
export async function listFiles(base = root) {
  const scripts = (await filesUnder(base, 'scripts', true)).map((entry) => ({
    ...entry,
    limited: !entry.file.startsWith('scripts/test/'),
  }));
  return [
    ...(await filesOfEach(base, 'packages', ['src'], ['test'])),
    ...(await filesOfEach(base, 'helpers', ['src', 'tools'], ['tests'])),
    ...scripts,
    ...(await filesUnder(base, 'e2e', false)),
    ...(await filesUnder(base, 'test-support', false)),
  ];
}

async function main() {
  const checked = new Map(
    (await listFiles()).map(({ file, limited }) => [
      file,
      { text: readFileSync(path.join(root, file), 'utf8'), limited },
    ]),
  );
  const config = JSON.parse(readFileSync(path.join(root, CONFIG), 'utf8'));
  const problems = checkComments({
    checked,
    config: { headers: {}, comments: {}, words: {}, ...config },
  });
  if (problems.length > 0) {
    console.error(problems.map(({ message }) => message).join('\n'));
    if (problems.some(({ kind }) => kind === 'excuse')) console.error(EXCUSE_ADVICE);
    if (problems.some(({ kind }) => kind === 'length')) console.error(LENGTH_ADVICE);
    process.exitCode = 1;
  } else {
    console.log(`Comments OK (${checked.size} files checked).`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
