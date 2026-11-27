// Checks a pull request title against the Conventional Commits rule of the project. A squash merge
// uses the title as the commit message, so it must follow the same format as every commit.
// Usage (CI): PR_TITLE="<title>" node scripts/check-pr-title.mjs
// The title arrives through an environment variable and is never placed into a shell command.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TYPES = [
  'feat',
  'fix',
  'refactor',
  'perf',
  'test',
  'docs',
  'build',
  'chore',
  'style',
  'revert',
];
export const SCOPES = [
  'core',
  'server',
  'desktop',
  'web',
  'builtin-skin',
  'scripts',
  'test-support',
  'e2e',
  'deps',
  'repo',
];
export const MAX_LENGTH = 72;

const scope = SCOPES.join('|');
const PATTERN = new RegExp(
  `^(${TYPES.join('|')})(\\((${scope})(,(${scope}))*\\))?!?: [a-z0-9\`](.*[^.])?$`,
);

/** Returns null when the title is valid, otherwise a message that says what is wrong. */
export function checkPrTitle(title) {
  // GitHub's own title for a revert pull request.
  if (/^Revert ".+"$/.test(title)) return null;
  if (!PATTERN.test(title)) {
    return [
      'The pull request title must follow Conventional Commits: <type>(<scope>): <subject>',
      `  types: ${TYPES.join(', ')}`,
      `  scopes (optional, several separated by commas): ${SCOPES.join(', ')}`,
      '  "!" before the colon marks a breaking change; the subject starts in lower case and has no final period',
    ].join('\n');
  }
  if ([...title].length > MAX_LENGTH)
    return `The pull request title is longer than ${MAX_LENGTH} characters.`;
  return null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const title = process.env.PR_TITLE ?? '';
  const problem = checkPrTitle(title);
  if (problem) {
    console.error(problem);
    // Printed as data on its own line; the title is never interpreted.
    console.error(`  got: ${JSON.stringify(title)}`);
    process.exit(1);
  }
  console.log('The pull request title is valid.');
}
