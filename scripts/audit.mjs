// Fails when the installed dependencies have a known vulnerability of high or critical severity
// (`npm audit --audit-level=high`). Without a connection to the registry, which an audit needs,
// it warns and passes, so that checking offline still works; with ORD_REQUIRE_AUDIT=1 it fails
// instead (for the release and the scheduled audit, where a skipped audit must not pass).
//
// Usage: node scripts/audit.mjs
import { readFileSync } from 'node:fs';
import { judgeAudit } from './audit-report.mjs';
import { captureNpm } from './lib.mjs';

/** Advisories that may be skipped for a while (see `audit-report.mjs`). */
const EXCEPTIONS = new URL('./audit-exceptions.json', import.meta.url);

/** The longest the audit may take before the registry counts as out of reach, ms (tests shorten it). */
const TIMEOUT_MS = Number(process.env.ORD_AUDIT_TIMEOUT_MS) || 60_000;

/** `1` makes an unreachable registry a failure instead of a warning. */
const REQUIRE_AUDIT = process.env.ORD_REQUIRE_AUDIT === '1';

async function main() {
  // The exit status says nothing the report does not.
  const { stdout, timedOut } = await captureNpm(
    ['audit', '--audit-level=high', '--json', '--fetch-retries=1'],
    { timeoutMs: TIMEOUT_MS },
  );
  let exceptions;
  try {
    exceptions = readFileSync(EXCEPTIONS, 'utf8');
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  const { verdict, lines, warnings } = timedOut
    ? {
        verdict: 'offline',
        lines: [`npm audit: no answer in ${TIMEOUT_MS / 1000} s`],
        warnings: [],
      }
    : judgeAudit(stdout, exceptions);
  for (const warning of warnings) console.warn(warning);
  if (verdict === 'pass') {
    console.log('npm audit: no high or critical vulnerabilities.');
    return 0;
  }
  if (verdict === 'offline') {
    if (REQUIRE_AUDIT) {
      console.error(
        `${lines.join('\n')}\nThe audit is required and the registry could not be reached.`,
      );
      return 1;
    }
    console.warn(`${lines.join('\n')}\nSkipped the audit: the registry could not be reached.`);
    return 0;
  }
  console.error(lines.join('\n'));
  if (verdict === 'fail') console.error('npm audit found high or critical vulnerabilities.');
  return 1;
}

process.exitCode = await main();
