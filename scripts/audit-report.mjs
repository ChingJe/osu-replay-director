// What `npm audit --json` says, judged: which findings fail the check, and whether the registry
// could not be reached. Kept apart from `audit.mjs`, which runs npm, so that tests can import it.

/** The severities that fail the check. */
const FAILING = ['high', 'critical'];

/**
 * What npm says when the registry could not be reached. An answer with an HTTP status (401, 403,
 * 429, 5xx...) is not this: the registry is there, and the audit failed. A certificate error is
 * not this either. The codes of npm's fetch layer come from `make-fetch-happen` (`lib/remote.js`:
 * ECONNRESET, ECONNREFUSED, ETIMEDOUT, and the note that ENOTFOUND means a bad host name or no
 * connection) and from `@npmcli/agent` (`lib/errors.js`: ECONNECTIONTIMEOUT, EIDLETIMEOUT,
 * ERESPONSETIMEOUT, ETRANSFERTIMEOUT, all "no answer in time"). The request timeout of
 * `minipass-fetch` has no code and says "network timeout at: ...".
 */
const OFFLINE =
  /ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ECONNECTIONTIMEOUT|EIDLETIMEOUT|ERESPONSETIMEOUT|ETRANSFERTIMEOUT|network timeout|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|EPROXY|socket hang up|fetch failed/i;

/**
 * Reads the exception list: advisories that may be skipped until a date, because no fixed release
 * exists yet. Each entry names the advisory, the package, the reason and the last day it applies.
 *
 * @param {string | undefined} text the content of the list, or undefined when there is none
 * @returns {{ entries: Exception[] } | { problem: string }}
 */
export function parseExceptions(text) {
  if (text === undefined) return { entries: [] };
  let list;
  try {
    list = JSON.parse(text);
  } catch {
    return { problem: 'The audit exception list is not valid JSON.' };
  }
  if (!Array.isArray(list)) return { problem: 'The audit exception list must be an array.' };
  const entries = [];
  for (const [index, item] of list.entries()) {
    const at = `Audit exception ${index + 1}`;
    if (typeof item !== 'object' || item === null || Array.isArray(item))
      return { problem: `${at} must be an object.` };
    for (const key of ['advisory', 'package', 'reason', 'until']) {
      if (typeof item[key] !== 'string' || item[key].trim() === '')
        return { problem: `${at} needs a non-empty "${key}".` };
    }
    if (!/^GHSA(-[0-9a-z]{4}){3}$/.test(item.advisory))
      return { problem: `${at}: "${item.advisory}" is not a GHSA advisory id.` };
    const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(item.until);
    const real = day && new Date(Date.UTC(+day[1], +day[2] - 1, +day[3]));
    if (!real || real.toISOString().slice(0, 10) !== item.until)
      return { problem: `${at}: "until" must be a date as YYYY-MM-DD.` };
    entries.push({
      advisory: item.advisory,
      package: item.package,
      reason: item.reason,
      until: item.until,
    });
  }
  return { entries };
}

/**
 * @typedef {{ advisory: string; package: string; reason: string; until: string }} Exception
 */

/** The advisory id at the end of an advisory url, or undefined. */
const advisoryId = (url) =>
  typeof url === 'string' ? /GHSA(-[0-9a-z]{4}){3}$/.exec(url)?.[0] : undefined;

/**
 * What to do with the output of `npm audit --json`: `pass`, `offline` (the registry could not be
 * reached: warn and pass), `fail` with what was found, or `error` for anything else npm said.
 * `warnings` are lines to show whatever the verdict is: skipped advisories and exceptions to remove.
 *
 * An advisory on the exception list is skipped until its date. A package whose findings all come
 * from skipped advisories, directly or through other skipped packages, is skipped as well.
 *
 * @param {string} output the standard output of the audit
 * @param {string} [exceptionsText] the content of the exception list, if there is one
 * @param {Date} [now] today, for the dates of the exceptions
 * @returns {{ verdict: 'pass' | 'offline' | 'fail' | 'error'; lines: string[]; warnings: string[] }}
 */
export function judgeAudit(output, exceptionsText, now = new Date()) {
  const parsed = parseExceptions(exceptionsText);
  if ('problem' in parsed) return { verdict: 'error', lines: [parsed.problem], warnings: [] };
  const verdict = judgeReport(output, parsed.entries, now.toISOString().slice(0, 10));
  return { warnings: [], ...verdict };
}

function judgeReport(output, exceptions, today) {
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
  const warnings = [];
  const reported = new Map();
  for (const entry of Object.values(vulnerabilities))
    for (const via of entry.via ?? [])
      if (typeof via === 'object') reported.set(advisoryId(via.url), via.name);
  const active = new Map();
  for (const item of exceptions) {
    if (!reported.has(item.advisory)) {
      warnings.push(
        `npm audit: ${item.advisory} (${item.package}) is no longer reported: remove this exception.`,
      );
    } else if (item.until < today) {
      warnings.push(
        `npm audit: the exception for ${item.advisory} (${item.package}) expired on ${item.until}.`,
      );
    } else {
      active.set(item.advisory, item);
      const named = reported.get(item.advisory);
      if (typeof named === 'string' && named !== item.package) {
        warnings.push(
          `npm audit: ${item.advisory} is listed for ${item.package}, but npm reports it for ${named}.`,
        );
      }
    }
  }
  const skipped = skippedPackages(vulnerabilities, active);
  for (const item of active.values()) {
    warnings.push(
      `npm audit: skipped ${item.advisory} (${item.package}) until ${item.until}: ${item.reason}`,
    );
  }
  const found = Object.values(vulnerabilities).filter(
    (entry) => FAILING.includes(entry.severity) && !skipped.has(entry.name),
  );
  if (found.length === 0) return { verdict: 'pass', lines: [], warnings };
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
  return { verdict: 'fail', lines, warnings };
}

/**
 * The names of the packages with nothing left to report once the skipped advisories are set aside:
 * each of their failing advisories is skipped and each package they pass through is skipped too.
 */
function skippedPackages(vulnerabilities, active) {
  const skipped = new Set();
  const entries = Object.values(vulnerabilities);
  const blocks = (via) =>
    typeof via === 'object'
      ? FAILING.includes(via.severity) && !active.has(advisoryId(via.url))
      : !skipped.has(via) && FAILING.includes(vulnerabilities[via]?.severity);
  for (let grew = true; grew;) {
    grew = false;
    for (const entry of entries) {
      if (skipped.has(entry.name) || !FAILING.includes(entry.severity)) continue;
      const via = entry.via ?? [];
      const touches = via.some(
        (item) => typeof item === 'string' || active.has(advisoryId(item.url)),
      );
      if (touches && !via.some(blocks)) {
        skipped.add(entry.name);
        grew = true;
      }
    }
  }
  return skipped;
}
