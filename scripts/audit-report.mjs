// What `npm audit --json` says, judged: which findings fail the check, and whether the registry
// could not be reached. Kept apart from `audit.mjs`, which runs npm, so that tests can import it.

/** The severities that fail the check. */
const FAILING = ['high', 'critical'];

/**
 * What npm says when the registry could not be reached. An answer with an HTTP status (401, 403,
 * 429, 5xx...) is not this: the registry is there, and the audit failed.
 */
const OFFLINE =
  /ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|EPROXY|socket hang up|fetch failed/i;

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
  if (report?.error !== undefined || report?.message !== undefined) {
    const { code, summary, detail, statusCode: nested } = report.error ?? {};
    const status = report.statusCode ?? nested;
    const said = [report.message, code, summary, detail].filter(Boolean).join(' ');
    if (status !== undefined) {
      const lines = [`npm audit: the registry answered with HTTP ${status}: ${said}`];
      return { verdict: 'error', lines };
    }
    return { verdict: OFFLINE.test(said) ? 'offline' : 'error', lines: [`npm audit: ${said}`] };
  }
  const { vulnerabilities } = report ?? {};
  if (
    typeof vulnerabilities !== 'object' ||
    vulnerabilities === null ||
    Array.isArray(vulnerabilities)
  ) {
    return { verdict: 'error', lines: ['npm audit printed a report without its vulnerabilities.'] };
  }
  const found = Object.values(vulnerabilities).filter((entry) => FAILING.includes(entry.severity));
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
