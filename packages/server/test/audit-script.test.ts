/**
 * The dependency audit of `npm run check` (`scripts/audit.mjs`): what it makes of the report of
 * `npm audit --json`. A high or critical vulnerability fails, a registry that cannot be reached
 * only warns, and anything else npm says fails.
 */
import { describe, expect, it } from 'vitest';

interface Judged {
  verdict: 'pass' | 'offline' | 'fail' | 'error';
  lines: string[];
}
const { judgeAudit } = (await import(
  new URL('../../../scripts/audit.mjs', import.meta.url).href
)) as {
  judgeAudit: (output: string) => Judged;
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
  });

  it('fails on any other error, and on output that is not a report', () => {
    const other = {
      error: { code: 'ENOLOCK', summary: 'requires an existing lockfile', detail: '' },
    };
    expect(judgeAudit(JSON.stringify(other)).verdict).toBe('error');
    expect(judgeAudit('not json').verdict).toBe('error');
  });
});
