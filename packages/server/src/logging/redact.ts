/**
 * Takes what must never reach the log out of a line before it is written: credentials of the
 * osu! API and anything else that looks like a secret. The log is a file on this computer that a
 * user may attach to a report, so a line is cleaned even when nothing should have put a secret in it.
 */

const HIDDEN = '<hidden>';

/** Patterns and what to keep of a match: the part before the secret stays, so the line still reads. */
const SECRETS: readonly (readonly [RegExp, string])[] = [
  // An Authorization header or a bearer token.
  [/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi, `$1 ${HIDDEN}`],
  [/(authorization["']?\s*[:=]\s*["']?)[^\s"',;]+(?:\s+[^\s"',;]+)?/gi, `$1${HIDDEN}`],
  // `client_secret=...`, `"access_token": "..."`, `password: ...` and the like.
  [
    /((?:client[_-]?secret|secret|(?:access|refresh|api|auth)[_-]?token|token|password|passwd|pwd)["']?\s*[:=]\s*["']?)[^\s"',;&}]+/gi,
    `$1${HIDDEN}`,
  ],
];

/** `text` without the secrets it holds. */
export function redact(text: string): string {
  let clean = text;
  for (const [pattern, replacement] of SECRETS) clean = clean.replace(pattern, replacement);
  return clean;
}
