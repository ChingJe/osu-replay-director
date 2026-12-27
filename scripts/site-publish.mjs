// Publishes the manual site: builds it locally (its pictures come from the running app, so the
// build cannot happen on a server) and force-pushes the built folder to the `gh-pages` branch of
// the `origin` remote, a branch that holds nothing but the built site.
//
// Usage:
//   node scripts/site-publish.mjs           dry run: checks the pictures, builds the site and
//                                           prints what a push would do
//   node scripts/site-publish.mjs --push    also pushes (replaces the whole gh-pages branch)
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { root, runNpm } from './lib.mjs';

export const REMOTE = 'origin';
export const BRANCH = 'gh-pages';
const DIST = path.join(root, 'site', '.vitepress', 'dist');

/**
 * Reads the command line.
 * @param {readonly string[]} argv the arguments after the script name
 * @returns {{ push: boolean } | { error: string }}
 */
export function parseArgs(argv) {
  let push = false;
  for (const arg of argv) {
    if (arg === '--push') push = true;
    else return { error: `Unknown argument "${arg}". The only option is --push.` };
  }
  return { push };
}

/**
 * Why publishing must not go on, from the result of `node scripts/site-shots.mjs` (which lists
 * the pictures the pages mark but the folder lacks and exits 1 then), or null when it may.
 * @param {{ code: number | null, output: string }} shots
 * @returns {string | null}
 */
export function picturesRefusal(shots) {
  if (shots.code === 0) return null;
  return `${shots.output.trim()}\nThe manual's pictures are missing, so the site is not published. Run \`npm run site:shots\` first.`;
}

/**
 * `text` with the credentials of any URL in it removed (`https://user:token@host/...` becomes
 * `https://host/...`), so that nothing printed carries a password or a token.
 * @param {string} text
 * @returns {string}
 */
export function withoutCredentials(text) {
  return text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/]*@/gi, '$1');
}

/** The lines a dry run prints: what a push would do and where the built site is. */
export function dryRunReport(distDir, remoteUrl) {
  return [
    `Built site: ${distDir}`,
    `Dry run: nothing was pushed. With --push this would force-push the built site, as the only`,
    `content of the "${BRANCH}" branch, to the "${REMOTE}" remote (${withoutCredentials(remoteUrl)}).`,
    'Run `npm run site:publish -- --push` to do it.',
  ];
}

/**
 * Why the commit identity may not be published, or null when it may. The pushed commit is public,
 * so the email must be GitHub's anonymous one.
 * @param {{ name: string, email: string }} identity the configured `user.name` and `user.email`
 * @returns {string | null}
 */
export function identityRefusal({ name, email }) {
  if (name.trim() === '') return 'git config user.name is not set. Set it, then run again.';
  if (name.includes('@')) {
    return `git config user.name must be a name, not an address ("${name.trim()}"): the pushed commit is public. Fix it, then run again.`;
  }
  if (!email.trim().endsWith('@users.noreply.github.com')) {
    return `git config user.email must be a GitHub anonymous address (ending with @users.noreply.github.com), not "${email.trim() || 'unset'}": the pushed commit is public. Fix it, then run again.`;
  }
  return null;
}

function gitConfig(key) {
  const result = spawnSync('git', ['config', key], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  });
  return result.status === 0 ? result.stdout.trim() : '';
}

function git(args, cwd) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) {
    throw new Error(
      `git ${args[0]} failed: ${withoutCredentials((result.stderr || result.stdout).trim())}`,
    );
  }
  return result.stdout.trim();
}

/** Puts all of the built site `dist` into a commit of a new repository in the empty folder `work`. */
export function commitSite(dist, work, { name, email }) {
  cpSync(dist, work, { recursive: true });
  // Without this file Pages would run the folder through Jekyll, which hides names that start
  // with an underscore.
  writeFileSync(path.join(work, '.nojekyll'), '');
  git(['init', '-q', '-b', BRANCH], work);
  git(['add', '--all', '--force'], work);
  const identity = ['-c', `user.name=${name}`, '-c', `user.email=${email}`];
  git([...identity, 'commit', '-q', '-m', 'Publish the manual site'], work);
}

/** Commits a copy of the built site in a throwaway repository and force-pushes it. */
function pushSite(remoteUrl) {
  const author = { name: gitConfig('user.name'), email: gitConfig('user.email') };
  const work = mkdtempSync(path.join(tmpdir(), 'ord-site-'));
  try {
    commitSite(DIST, work, author);
    git(['push', '--force', remoteUrl, `${BRANCH}:${BRANCH}`], work);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if ('error' in args) {
    console.error(args.error);
    return 2;
  }
  if (args.push) {
    const refusal = identityRefusal({
      name: gitConfig('user.name'),
      email: gitConfig('user.email'),
    });
    if (refusal !== null) {
      console.error(refusal);
      return 1;
    }
  }
  const shots = spawnSync(process.execPath, [path.join(root, 'scripts', 'site-shots.mjs')], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  });
  const refusal = picturesRefusal({ code: shots.status, output: shots.stdout ?? '' });
  if (refusal !== null) {
    console.error(refusal);
    return 1;
  }
  const built = await runNpm(['run', 'site:build'], { cwd: root });
  if (built !== 0 || !existsSync(DIST) || readdirSync(DIST).length === 0) {
    console.error('The site build failed.');
    return 1;
  }
  const remoteUrl = git(['remote', 'get-url', REMOTE], root);
  if (!args.push) {
    for (const line of dryRunReport(DIST, remoteUrl)) console.log(line);
    return 0;
  }
  pushSite(remoteUrl);
  console.log(`Pushed the site to the "${BRANCH}" branch of "${REMOTE}".`);
  return 0;
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = await main();
}
