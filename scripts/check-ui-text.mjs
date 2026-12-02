// Fails when text a person reads says that a setting is shared between clips or elements. Every
// clip keeps its own settings, so "shared by every leaderboard", "all clips" or "follows the first"
// would tell something the application does not do (or will not, once the last shared setting has
// moved to its clip). The text is the strings and template strings of `packages/web/src` and
// `packages/core/src` (comments are not read) and the manual's Markdown pages under `site/`. A
// phrase that is right where it stands (a selection command that selects every clip, say) is
// listed in `scripts/ui-text-allowlist.json` with its file, the exact words and the reason; so is
// a phrase that is still true of a setting that has not moved yet, with a reason that starts with
// "Known;". An entry whose words are no longer found in its file fails too, so the list never
// keeps an exception that has gone.
import { readFileSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { root } from './lib.mjs';
import { blanked } from './source-text.mjs';

/** The phrases that say a setting is shared, matched without regard to case. */
export const SHARED_PHRASES = [
  /shared (?:by|with)/i,
  /every clip/i,
  /all clips/i,
  /project[- ]wide/i,
  /every leaderboard/i,
  /all leaderboards/i,
  /follows? the first/i,
  /all follow/i,
  /for every (?:clip|element|card)/i,
];

/**
 * The text a person reads in the source of a program: each string, and each piece of a template
 * string between its `${…}` (what is inside those is code again, and is read the same way, so a
 * template nested in a template is found), with its line. Comments are skipped, and so are
 * regular expressions (a quote in one is no string).
 * @param {string} source
 * @returns {{ line: number, text: string }[]}
 */
export function stringsOf(source) {
  const found = [];
  const lineStarts = [0];
  for (let k = 0; k < source.length; k++) if (source[k] === '\n') lineStarts.push(k + 1);
  const lineOf = (index) => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (lineStarts[mid] <= index) low = mid;
      else high = mid - 1;
    }
    return low + 1;
  };
  let i = 0;
  let last = '';
  const push = (from, to) => found.push({ line: lineOf(from), text: source.slice(from, to) });

  /** Reads a template string whose opening backtick is at `i - 1`; leaves `i` after the closing one. */
  const template = () => {
    let from = i;
    while (i < source.length) {
      const here = source[i];
      if (here === '\\') i += 2;
      else if (here === '`') {
        push(from, i);
        i++;
        return;
      } else if (here === '$' && source[i + 1] === '{') {
        push(from, i);
        i += 2;
        code(true);
        from = i;
      } else i++;
    }
  };

  /** Reads code up to the end of the text, or, inside `${`, up to the `}` that closes it. */
  const code = (inTemplate) => {
    let depth = 0;
    while (i < source.length) {
      const here = source[i];
      const next = source[i + 1];
      if (here === '/' && next === '/') {
        while (i < source.length && source[i] !== '\n') i++;
      } else if (here === '/' && next === '*') {
        const end = source.indexOf('*/', i + 2);
        i = end === -1 ? source.length : end + 2;
      } else if (here === "'" || here === '"') {
        const from = ++i;
        // A plain string ends at the end of its line, so a stray quote costs one line at most.
        while (i < source.length && source[i] !== here && source[i] !== '\n') {
          i += source[i] === '\\' ? 2 : 1;
        }
        push(from, Math.min(i, source.length));
        i++;
        last = here;
      } else if (here === '`') {
        i++;
        template();
        last = here;
      } else if (here === '/' && (last === '' || '(,=:[!&|?{};'.includes(last))) {
        // A regular expression: up to the `/` that is not escaped or in a class.
        i++;
        let inClass = false;
        while (i < source.length && source[i] !== '\n' && (inClass || source[i] !== '/')) {
          if (source[i] === '\\') i++;
          else if (source[i] === '[') inClass = true;
          else if (source[i] === ']') inClass = false;
          i++;
        }
        i++;
        last = '/';
      } else if (here === '{') {
        depth++;
        i++;
        last = here;
      } else if (here === '}') {
        i++;
        if (inTemplate && depth === 0) return;
        depth--;
        last = here;
      } else {
        if (!/\s/.test(here)) last = here;
        i++;
      }
    }
  };

  code(false);
  return found;
}

/**
 * Every place in `texts` (pieces of text with their line) that says a setting is shared: each
 * match of each phrase, with its line, the piece it is in (`piece`, the index in `texts`) and where
 * in it (`index`).
 * @param {{ line: number, text: string }[]} texts
 * @returns {{ line: number, phrase: string, text: string, piece: number, index: number }[]}
 */
export function sharedWording(texts) {
  const found = [];
  texts.forEach(({ line, text }, piece) => {
    for (const pattern of SHARED_PHRASES) {
      const global = new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`);
      for (const match of text.matchAll(global)) {
        found.push({ line, phrase: match[0], text, piece, index: match.index });
      }
    }
  });
  return found;
}

/**
 * The lines of a Markdown page, as texts.
 * @param {string} markdown
 */
export function linesOf(markdown) {
  return markdown.split('\n').map((text, index) => ({ line: index + 1, text }));
}

/**
 * Sorts the hits of one file into the ones an allowlist entry covers and those it does not. An
 * entry names words; each place those words are found at that holds a hit is an occurrence, and an
 * entry allows `count` of them (one when it says nothing). An occurrence beyond that is not
 * allowed, however alike it is to the first, and an entry that allows more than it finds is stale.
 * @param {{ line: number, phrase: string, text: string, piece: number, index: number }[]} hits
 * @param {{ file: string, text: string, reason: string, count?: number }[]} entries the entries of this file
 */
export function applyAllowlist(hits, entries) {
  const open = new Set(hits);
  const stale = [];
  for (const entry of entries) {
    // The occurrences of the entry's words that hold a hit, in order, each with the hits in it.
    const occurrences = new Map();
    for (const hit of hits) {
      if (!open.has(hit)) continue;
      for (
        let at = hit.text.indexOf(entry.text);
        at !== -1;
        at = hit.text.indexOf(entry.text, at + 1)
      ) {
        if (at <= hit.index && hit.index + hit.phrase.length <= at + entry.text.length) {
          const key = `${hit.piece}:${at}`;
          occurrences.set(key, [...(occurrences.get(key) ?? []), hit]);
          break;
        }
      }
    }
    const allowed = entry.count ?? 1;
    [...occurrences.values()].forEach((covered, position) => {
      if (position < allowed) for (const hit of covered) open.delete(hit);
    });
    if (occurrences.size < allowed) stale.push({ entry, found: occurrences.size });
  }
  return { open: [...open], stale };
}

const SKIPPED_FOLDERS = new Set(['node_modules', 'dist', 'bin', 'obj', 'artifacts', '.vitepress']);

/** The files under `dir` (relative to the repo root) that `wanted` takes, as relative POSIX paths. */
async function filesUnder(dir, wanted) {
  const found = [];
  const entries = await readdir(path.join(root, dir), { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const relative = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_FOLDERS.has(entry.name)) found.push(...(await filesUnder(relative, wanted)));
    } else if (wanted(relative)) found.push(relative);
  }
  return found;
}

const isSource = (file) => /\.(ts|tsx|mts)$/.test(file) && !file.endsWith('.d.ts');

async function main() {
  const files = [
    ...(await filesUnder('packages/web/src', isSource)),
    ...(await filesUnder('packages/core/src', isSource)),
    ...(await filesUnder('site', (file) => file.endsWith('.md'))),
  ];
  const allowlist = JSON.parse(
    readFileSync(path.join(root, 'scripts', 'ui-text-allowlist.json'), 'utf8'),
  );
  const problems = [];
  const stale = [];
  for (const file of files) {
    const source = readFileSync(path.join(root, file), 'utf8');
    const hits = sharedWording(file.endsWith('.md') ? linesOf(source) : stringsOf(source));
    const result = applyAllowlist(
      hits,
      allowlist.filter((entry) => entry.file === file),
    );
    for (const hit of result.open) {
      problems.push(
        `${file}:${hit.line}: says "${hit.phrase}" in: ${hit.text.trim().slice(0, 100)}`,
      );
    }
    for (const { entry, found } of result.stale) {
      stale.push(
        `${file}: "${entry.text}" allows ${entry.count ?? 1} but is said ${found} times; fix its entry`,
      );
    }
  }
  for (const entry of allowlist) {
    if (!files.includes(entry.file))
      stale.push(`${entry.file}: the file is gone (entry "${entry.text}")`);
  }
  if (problems.length > 0 || stale.length > 0) {
    console.error(
      [
        ...problems,
        ...stale,
        'Every clip keeps its own settings: write what the setting does for the clip, not that it is shared. A phrase that is right where it stands goes in scripts/ui-text-allowlist.json with its reason.',
      ].join('\n'),
    );
    process.exit(1);
  }
  console.log(`No wording that says a setting is shared in ${files.length} files.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
