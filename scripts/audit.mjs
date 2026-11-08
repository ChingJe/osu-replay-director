// Fails when the installed dependencies have a known vulnerability of high or critical severity
// (`npm audit --audit-level=high`). Without a connection to the registry, which an audit needs,
// it warns and passes, so that checking offline still works.
//
// Usage: node scripts/audit.mjs
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { root } from './lib.mjs';

/** The severities that fail the check. */
const FAILING = ['high', 'critical'];

/** What npm says when the registry could not be reached (or does not answer an audit). */
const OFFLINE =
  /ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|EPROXY|ENOAUDIT|socket hang up|fetch failed|audit endpoint returned an error/i;

/**
 * What to do with the output of `npm audit --json`: `pass`, `offline` (the registry could not be
 * reached: warn and pass), `fail` with what was found, or `error` for anything else npm said.
 *
 * @param {string} output the standard output of the audit
 * @returns {{ verdict: 'pass' | 'offline' | 'fail' | 'error'; lines: string[] }}
 */
export function judgeAudit(output) {
  let report;
  try {
    report = JSON.parse(output);
  } catch {
    return { verdict: 'error', lines: ['npm audit did not print a report.'] };
  }
  if (report.error !== undefined || report.message !== undefined) {
    const { code, summary, detail } = report.error ?? {};
    const said = [report.message, code, summary, detail].filter(Boolean).join(' ');
    return { verdict: OFFLINE.test(said) ? 'offline' : 'error', lines: [`npm audit: ${said}`] };
  }
  const found = Object.values(report.vulnerabilities ?? {}).filter((entry) =>
    FAILING.includes(entry.severity),
  );
  if (found.length === 0) return { verdict: 'pass', lines: [] };
  const lines = [];
  for (const entry of found) {
    const advisories = entry.via
      .filter((via) => typeof via === 'object')
      .map((via) => `${via.title} (${via.url})`);
    const fix = entry.fixAvailable;
    const advice =
      fix === false || fix === undefined
        ? 'no fix available yet'
        : fix === true
          ? 'a fix is available (npm audit fix)'
          : `fixed in ${fix.name}@${fix.version}${fix.isSemVerMajor ? ' (a major update)' : ''}`;
    lines.push(`${entry.severity}: ${entry.name} ${entry.range}`);
    for (const advisory of advisories) lines.push(`  ${advisory}`);
    lines.push(`  ${advice}`);
  }
  return { verdict: 'fail', lines };
}

/** The standard output of `npm audit --json` (the exit status says nothing the report does not). */
function audit() {
  const npmCli = process.env.npm_execpath;
  const useCli = npmCli?.endsWith('.js') === true;
  const command = useCli ? process.execPath : process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const args = [...(useCli ? [npmCli] : []), 'audit', '--audit-level=high', '--json'];
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: root,
      shell: !useCli && process.platform === 'win32',
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const chunks = [];
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.on('error', reject);
    child.on('close', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

async function main() {
  const { verdict, lines } = judgeAudit(await audit());
  if (verdict === 'pass') {
    console.log('npm audit: no high or critical vulnerabilities.');
    return 0;
  }
  if (verdict === 'offline') {
    console.warn(`${lines.join('\n')}\nSkipped the audit: the registry could not be reached.`);
    return 0;
  }
  console.error(lines.join('\n'));
  if (verdict === 'fail') console.error('npm audit found high or critical vulnerabilities.');
  return 1;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
