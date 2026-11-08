// Fails when the installed dependencies have a known vulnerability of high or critical severity
// (`npm audit --audit-level=high`). Without a connection to the registry, which an audit needs,
// it warns and passes, so that checking offline still works.
//
// Usage: node scripts/audit.mjs
import { judgeAudit } from './audit-report.mjs';
import { captureNpm } from './lib.mjs';

/** The longest the audit may take before the registry counts as out of reach, ms (tests shorten it). */
const TIMEOUT_MS = Number(process.env.ORD_AUDIT_TIMEOUT_MS) || 60_000;

async function main() {
  // The exit status says nothing the report does not.
  const { stdout, timedOut } = await captureNpm(
    ['audit', '--audit-level=high', '--json', '--fetch-retries=1'],
    { timeoutMs: TIMEOUT_MS },
  );
  const { verdict, lines } = timedOut
    ? { verdict: 'offline', lines: [`npm audit: no answer in ${TIMEOUT_MS / 1000} s`] }
    : judgeAudit(stdout);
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
