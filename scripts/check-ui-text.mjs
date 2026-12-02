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
 * The text a person reads in the source of a program: each string and template string, with its
 * line. Comments are skipped (`blanked` keeps the quotes and empties what is between them).
 * @param {string} source
 * @returns {{ line: number, text: string }[]}
 */
export function stringsOf(source) {
  const code = blanked(source);
  const found = [];
  for (let i = 0; i < code.length; i++) {
    const quote = code[i];
    if (quote !== "'" && quote !== '"' && quote !== '`') continue;
    // The blanked contents hold no quote of any kind, so the next one closes the string.
    let end = i + 1;
    while (end < code.length && code[end] !== quote) end++;
    if (end >= code.length) break;
    found.push({
      line: source.slice(0, i).split('\n').length,
      text: source.slice(i + 1, end),
    });
    i = end;
  }
  return found;
}

/**
 * The places in `texts` (pieces of text with their line) that say a setting is shared: each
 * match, with its line and the piece it is in.
 * @param {{ line: number, text: string }[]} texts
 * @returns {{ line: number, phrase: string, text: string }[]}
 */
export function sharedWording(texts) {
  const found = [];
  for (const { line, text } of texts) {
    for (const pattern of SHARED_PHRASES) {
      const match = pattern.exec(text);
      if (match !== null) found.push({ line, phrase: match[0], text });
    }
  }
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
 * Sorts the hits of one file into the ones an allowlist entry covers and those it does not; the
 * entries that cover no hit are reported as stale. An entry covers a hit when its words are in
 * the hit's text and the matched phrase is inside them.
 * @param {{ line: number, phrase: string, text: string }[]} hits
 * @param {{ file: string, text: string, reason: string }[]} entries the entries of this file
 */
export function applyAllowlist(hits, entries) {
  const used = new Set();
  const covers = (entry, hit) => {
    const at = hit.text.indexOf(entry.text);
    return at !== -1 && entry.text.toLowerCase().includes(hit.phrase.toLowerCase());
  };
  const open = hits.filter((hit) => {
    const entry = entries.find((candidate) => covers(candidate, hit));
    if (entry === undefined) return true;
    used.add(entry);
    return false;
  });
  return { open, stale: entries.filter((entry) => !used.has(entry)) };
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
  for (const file of files) {
    const source = readFileSync(path.join(root, file), 'utf8');
    const hits = sharedWording(file.endsWith('.md') ? linesOf(source) : stringsOf(source));
    const { open } = applyAllowlist(
      hits,
      allowlist.filter((entry) => entry.file === file),
    );
    for (const hit of open) {
      problems.push(
        `${file}:${hit.line}: says "${hit.phrase}" in: ${hit.text.trim().slice(0, 100)}`,
      );
    }
  }
  const stale = [];
  for (const entry of allowlist) {
    if (!files.includes(entry.file)) {
      stale.push(`${entry.file}: the file is gone (entry "${entry.text}")`);
      continue;
    }
    const source = readFileSync(path.join(root, entry.file), 'utf8');
    const hits = sharedWording(entry.file.endsWith('.md') ? linesOf(source) : stringsOf(source));
    if (applyAllowlist(hits, [entry]).stale.length > 0) {
      stale.push(`${entry.file}: "${entry.text}" is not said there any more; delete its entry`);
    }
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
