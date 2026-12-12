/**
 * The dependency audit (`scripts/audit.mjs`, `npm run audit:deps`): what it makes of the report of
 * `npm audit --json`. A high or critical vulnerability fails, a registry that cannot be reached
 * only warns (unless the audit is required), and anything else npm says fails.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

interface Judged {
  verdict: 'pass' | 'offline' | 'fail' | 'error';
  lines: string[];
  warnings: string[];
}
const { judgeAudit } = (await import(new URL('../audit-report.mjs', import.meta.url).href)) as {
  judgeAudit: (output: string, exceptions?: string, now?: Date) => Judged;
};

const vulnerability = (severity: string, extra: object = {}) => ({
  name: 'left-pad',
  severity,
  range: '<2.0.0',
  via: [{ title: 'Pads too far', url: 'https://example.test/advisory', severity }],
  fixAvailable: { name: 'left-pad', version: '2.0.1', isSemVerMajor: false },
  ...extra,
});

describe('judgeAudit', () => {
  it('passes a report without vulnerabilities, or with only low and moderate ones', () => {
    expect(judgeAudit(JSON.stringify({ vulnerabilities: {} })).verdict).toBe('pass');
    const mild = { vulnerabilities: { a: vulnerability('low'), b: vulnerability('moderate') } };
    expect(judgeAudit(JSON.stringify(mild)).verdict).toBe('pass');
  });

  it('fails on a high or critical vulnerability and says which package, why and what fixes it', () => {
    for (const severity of ['high', 'critical']) {
      const judged = judgeAudit(
        JSON.stringify({ vulnerabilities: { x: vulnerability(severity) } }),
      );
      expect(judged.verdict).toBe('fail');
      expect(judged.lines).toEqual([
        `${severity}: left-pad <2.0.0`,
        '  Pads too far (https://example.test/advisory)',
        '  fixed in left-pad@2.0.1',
      ]);
    }
  });

  it('says when the fix is a major update, or there is none', () => {
    const major = vulnerability('high', {
      fixAvailable: { name: 'left-pad', version: '3.0.0', isSemVerMajor: true },
    });
    expect(judgeAudit(JSON.stringify({ vulnerabilities: { x: major } })).lines.at(-1)).toBe(
      '  fixed in left-pad@3.0.0 (a major update)',
    );
    const none = vulnerability('high', { fixAvailable: false });
    expect(judgeAudit(JSON.stringify({ vulnerabilities: { x: none } })).lines.at(-1)).toBe(
      '  no fix available yet',
    );
  });

  it('only warns when the registry cannot be reached', () => {
    const refused = {
      message: 'request to https://registry.example/audit failed, reason: connect ECONNREFUSED',
      error: { summary: '', detail: '' },
    };
    expect(judgeAudit(JSON.stringify(refused)).verdict).toBe('offline');
    const lookup = { error: { code: 'ENOTFOUND', summary: 'getaddrinfo ENOTFOUND', detail: '' } };
    expect(judgeAudit(JSON.stringify(lookup)).verdict).toBe('offline');
    // The codes of npm's fetch layer (make-fetch-happen, @npmcli/agent) for no connection or no
    // answer in time.
    for (const code of [
      'ECONNRESET',
      'ETIMEDOUT',
      'ECONNECTIONTIMEOUT',
      'EIDLETIMEOUT',
      'ERESPONSETIMEOUT',
      'ETRANSFERTIMEOUT',
    ]) {
      const coded = { error: { code, summary: `request failed: ${code}`, detail: '' } };
      expect(judgeAudit(JSON.stringify(coded)).verdict, code).toBe('offline');
    }
    const noCode = {
      error: { summary: 'network timeout at: https://registry.example/', detail: '' },
    };
    expect(judgeAudit(JSON.stringify(noCode)).verdict).toBe('offline');
    const certificate = {
      error: { code: 'CERT_HAS_EXPIRED', summary: 'certificate has expired', detail: '' },
    };
    expect(judgeAudit(JSON.stringify(certificate)).verdict).toBe('error');
  });

  it('fails when the registry answers with an error, whatever it says', () => {
    for (const statusCode of [401, 403, 429, 500, 503]) {
      const answered = {
        statusCode,
        error: { summary: 'audit endpoint returned an error', detail: '' },
      };
      const judged = judgeAudit(JSON.stringify(answered));
      expect(judged.verdict, String(statusCode)).toBe('error');
      expect(judged.lines[0]).toContain(`HTTP ${statusCode}`);
    }
    // Npm's own wording of an endpoint error is no sign of being offline.
    const said = { error: { summary: 'audit endpoint returned an error', detail: '' } };
    expect(judgeAudit(JSON.stringify(said)).verdict).toBe('error');
  });

  it('fails on a report without its vulnerabilities, whatever else it is', () => {
    for (const output of [
      '{}',
      '[]',
      'null',
      '5',
      '{"vulnerabilities":null}',
      '{"vulnerabilities":[]}',
    ]) {
      expect(judgeAudit(output).verdict, output).toBe('error');
    }
  });

  it('fails on any other error, and on output that is not a report', () => {
    const other = {
      error: { code: 'ENOLOCK', summary: 'requires an existing lockfile', detail: '' },
    };
    expect(judgeAudit(JSON.stringify(other)).verdict).toBe('error');
    expect(judgeAudit('not json').verdict).toBe('error');
  });
});

describe('judgeAudit exceptions', () => {
  const id = 'GHSA-aaaa-bbbb-cccc';
  const advisory = (extra: object = {}) => ({
    name: 'glob',
    title: 'Slow glob',
    url: `https://github.com/advisories/${id}`,
    severity: 'high',
    ...extra,
  });
  const exception = (extra: object = {}) => ({
    advisory: id,
    package: 'glob',
    reason: 'no fix exists',
    until: '2026-12-18',
    ...extra,
  });
  const today = new Date('2026-11-18T12:00:00Z');
  const judge = (vulnerabilities: object, list: unknown = [exception()]) =>
    judgeAudit(JSON.stringify({ vulnerabilities }), JSON.stringify(list), today);
  const glob = { name: 'glob', severity: 'high', range: '<=1', via: [advisory()] };

  it('skips a listed advisory and warns with the reason and the date', () => {
    const judged = judge({ glob });
    expect(judged.verdict).toBe('pass');
    expect(judged.warnings).toEqual([
      `npm audit: skipped ${id} (glob) until 2026-12-18: no fix exists`,
    ]);
  });

  it('skips a package that only passes the skipped advisory on', () => {
    const vite = { name: 'vite', severity: 'high', range: '*', via: ['glob'] };
    expect(judge({ glob, vite }).verdict).toBe('pass');
  });

  it('still fails a package with another high advisory', () => {
    const other = advisory({ url: 'https://github.com/advisories/GHSA-dddd-eeee-ffff' });
    const both = { ...glob, via: [advisory(), other] };
    expect(judge({ glob: both }).verdict).toBe('fail');
    const vite = { name: 'vite', severity: 'high', range: '*', via: ['glob', other] };
    const judged = judge({ glob, vite });
    expect(judged.verdict).toBe('fail');
    expect(judged.lines[0]).toBe('high: vite *');
  });

  it('fails again once the exception has expired, and says so', () => {
    const judged = judge({ glob }, [exception({ until: '2026-11-17' })]);
    expect(judged.verdict).toBe('fail');
    expect(judged.warnings[0]).toContain('expired on 2026-11-17');
    expect(judge({ glob }, [exception({ until: '2026-11-18' })]).verdict).toBe('pass');
  });

  it('warns when the listed package is not the one npm reports', () => {
    const judged = judge({ glob }, [exception({ package: 'blog' })]);
    expect(judged.verdict).toBe('pass');
    expect(judged.warnings).toContain(
      `npm audit: ${id} is listed for blog, but npm reports it for glob.`,
    );
    expect(judge({ glob }).warnings.some((line) => line.includes('is listed for'))).toBe(false);
  });

  it('warns about an exception that npm no longer reports', () => {
    const judged = judge({}, [exception()]);
    expect(judged.verdict).toBe('pass');
    expect(judged.warnings[0]).toContain('remove this exception');
  });

  it('fails with a clear message on a malformed list', () => {
    const bad: [unknown, string][] = [
      [{}, 'must be an array'],
      [[exception({ reason: '' })], 'needs a non-empty "reason"'],
      [[{ advisory: id, package: 'glob', reason: 'x' }], 'needs a non-empty "until"'],
      [[exception({ until: '2026-02-30' })], 'YYYY-MM-DD'],
      [[exception({ advisory: 'CVE-1' })], 'not a GHSA'],
      [['x'], 'must be an object'],
    ];
    for (const [list, message] of bad) {
      const judged = judge({}, list);
      expect(judged.verdict, message).toBe('error');
      expect(judged.lines[0]).toContain(message);
    }
    const text = judgeAudit('{"vulnerabilities":{}}', 'not json', today);
    expect(text.verdict).toBe('error');
    expect(text.lines[0]).toContain('not valid JSON');
  });
});

/**
 * The environment with `npm_execpath` pointing at `npm`. On Windows variable names are
 * case-insensitive, and a test runner started by npm may carry the name in capitals; a copy with
 * both spellings would let the old one win.
 */
function withNpmExecpath(npm: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(process.env))
    if (name.toLowerCase() !== 'npm_execpath') env[name] = value;
  env.npm_execpath = npm;
  return env;
}

describe('scripts/audit.mjs', () => {
  const scratch = mkdtempSync(path.join(os.tmpdir(), 'ord-audit-'));
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));
  const script = fileURLToPath(new URL('../audit.mjs', import.meta.url));

  /** Runs the script with an "npm" that prints `report`, started through `entry`. */
  function run(report: object, entry: string = script) {
    const fake = path.join(scratch, 'fake-npm.js');
    writeFileSync(fake, `process.stdout.write(${JSON.stringify(JSON.stringify(report))});`);
    return spawnSync(process.execPath, [entry], {
      encoding: 'utf8',
      env: withNpmExecpath(fake),
      windowsHide: true,
    });
  }

  it('fails on a high vulnerability and passes a clean report', () => {
    const bad = run({ vulnerabilities: { x: vulnerability('high') } });
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('high: left-pad <2.0.0');
    const clean = run({ vulnerabilities: {} });
    expect(clean.status).toBe(0);
    expect(clean.stdout).toContain('no high or critical vulnerabilities');
  });

  it('passes with a warning when npm does not answer in time', () => {
    const fake = path.join(scratch, 'slow-npm.js');
    writeFileSync(fake, 'setTimeout(() => {}, 30000);');
    const slow = spawnSync(process.execPath, [script], {
      encoding: 'utf8',
      env: { ...withNpmExecpath(fake), ORD_AUDIT_TIMEOUT_MS: '300' },
      windowsHide: true,
    });
    expect(slow.status).toBe(0);
    expect(slow.stderr).toContain('no answer');
    expect(slow.stderr).toContain('Skipped the audit');
  });

  it('fails when the registry is out of reach and the audit is required', () => {
    const fake = path.join(scratch, 'slow-required-npm.js');
    writeFileSync(fake, 'setTimeout(() => {}, 30000);');
    const slow = spawnSync(process.execPath, [script], {
      encoding: 'utf8',
      env: { ...withNpmExecpath(fake), ORD_AUDIT_TIMEOUT_MS: '300', ORD_REQUIRE_AUDIT: '1' },
      windowsHide: true,
    });
    expect(slow.status).toBe(1);
    expect(slow.stderr).toContain('required');
    expect(slow.stderr).not.toContain('Skipped');
  });

  it('asks npm for the audit with one retry', () => {
    const fake = path.join(scratch, 'echo-npm.js');
    writeFileSync(
      fake,
      'process.stderr.write(process.argv.slice(2).join(" ")); process.stdout.write("{}");',
    );
    const asked = spawnSync(process.execPath, [script], {
      encoding: 'utf8',
      env: withNpmExecpath(fake),
      windowsHide: true,
    });
    expect(asked.stderr).toContain('audit --audit-level=high --json --fetch-retries=1');
  });

  it('runs the audit when it is started through a link to it, too', () => {
    const link = path.join(scratch, 'linked-audit.mjs');
    try {
      symlinkSync(script, link);
    } catch {
      // A link needs a privilege on some systems: the direct run above covers the rest.
      return;
    }
    const bad = run({ vulnerabilities: { x: vulnerability('critical') } }, link);
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('critical: left-pad');
  });
});
