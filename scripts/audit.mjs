// Fails when the installed dependencies have a known vulnerability of high or critical severity
// (`npm audit --audit-level=high`). Without a connection to the registry, which an audit needs,
// it warns and passes, so that checking offline still works.
//
// Usage: node scripts/audit.mjs
import { spawn } from 'node:child_process';
import { judgeAudit } from './audit-report.mjs';
import { root } from './lib.mjs';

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

process.exitCode = await main();
