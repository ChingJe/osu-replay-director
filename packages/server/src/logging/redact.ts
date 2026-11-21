/**
 * Takes what must never reach the log out of a line before it is written: credentials of the
 * osu! API and anything else that looks like a secret. The log is a file on this computer that a
 * user may attach to a report, so a line is cleaned even when nothing should have put a secret in it.
 */

const HIDDEN = '<hidden>';

/** Patterns and what to keep of a match: the part before the secret stays, so the line still reads. */
const SECRETS: readonly (readonly [RegExp, string])[] = [
  // An Authorization header or a bearer token. A header goes to the end of the line: its value
  // may hold spaces, commas and semicolons (a digest's parameters, several schemes). A quoted
  // value (a JSON one-liner) ends at its closing quote, so that the rest of the line stays.
  [/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi, `$1 ${HIDDEN}`],
  [/(authorization["']?\s*[:=]\s*)(["'])(?:(?!\2)[^\\]|\\.)*\2/gi, `$1$2${HIDDEN}$2`],
  [/(authorization["']?\s*[:=]\s*)(?!["'])[^\r\n]*/gi, `$1${HIDDEN}`],
  // Cookies: every one of them may be a session.
  [/(\b(?:set-)?cookie["']?\s*[:=]\s*)(["'])(?:(?!\2)[^\\]|\\.)*\2/gi, `$1$2${HIDDEN}$2`],
  [/(\b(?:set-)?cookie["']?\s*[:=]\s*)(?!["'])[^\r\n]*/gi, `$1${HIDDEN}`],
  // The authorization code of an OAuth redirect: in a query string or at the very start of a
  // string (a bare query), or a JSON value; `code` anywhere else is a common word (`exit code=1`).
  [/((?:^|[?&#])code=)[^\s&#"']+/gi, `$1${HIDDEN}`],
  [/(["']code["']\s*:\s*)(["'])(?:(?!\2)[^\\]|\\.)*\2/gi, `$1$2${HIDDEN}$2`],
  // `client_secret=...`, `"access_token": "..."`, `x-api-key: ...`, `password: ...` and the like.
  [
    /((?:client[_-]?secret|secret|(?:access|refresh|id|api|auth)[_-]?token|token|(?:x-)?api[_-]?key|password|passwd|pwd)["']?\s*[:=]\s*["']?)[^\s"',;&}]+/gi,
    `$1${HIDDEN}`,
  ],
];

/** `text` without the secrets it holds. */
export function redact(text: string): string {
  let clean = text;
  for (const [pattern, replacement] of SECRETS) clean = clean.replace(pattern, replacement);
  return clean;
}

function escapeForPattern(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A function that writes the user's home folder as `~` in a text, so that a log sent with a report
 * does not carry the account name that is part of every path under it. The folder is found as the
 * system spells it, with `/` for `\`, and as a JSON string holds it (`\\` for `\`); on Windows in
 * any letter case. Only a whole folder name matches (`/home/ann` is not `/home/anna`). The
 * pattern is made once, for the folder given.
 */
export function homeFolderHider(home: string, ignoreCase: boolean): (text: string) => string {
  const folder = home.replace(/[\\/]+$/, '');
  if (folder === '') return (text) => text;
  const spellings = new Set([
    folder,
    folder.replaceAll('\\', '/'),
    folder.replaceAll('\\', '\\\\'),
  ]);
  const alternatives = [...spellings].map(escapeForPattern).join('|');
  const pattern = new RegExp(
    `(?:${alternatives})(?=$|[\\s\\\\/"'<>()\\[\\]{},;:])`,
    ignoreCase ? 'gi' : 'g',
  );
  return (text) => text.replace(pattern, '~');
}
