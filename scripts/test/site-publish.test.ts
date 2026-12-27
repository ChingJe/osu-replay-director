/** The manual site's publishing command (`scripts/site-publish.mjs`), up to the push. */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const {
  parseArgs,
  picturesRefusal,
  dryRunReport,
  identityRefusal,
  withoutCredentials,
  commitSite,
} = (await import(new URL('../site-publish.mjs', import.meta.url).href)) as {
  parseArgs: (argv: string[]) => { push: boolean } | { error: string };
  picturesRefusal: (shots: { code: number | null; output: string }) => string | null;
  identityRefusal: (identity: { name: string; email: string }) => string | null;
  withoutCredentials: (text: string) => string;
  dryRunReport: (distDir: string, remoteUrl: string) => string[];
  commitSite: (dist: string, work: string, author: { name: string; email: string }) => void;
};

describe('site publish command', () => {
  it('is a dry run unless --push is given', () => {
    expect(parseArgs([])).toEqual({ push: false });
    expect(parseArgs(['--push'])).toEqual({ push: true });
  });

  it('rejects an unknown argument', () => {
    expect(parseArgs(['--force'])).toEqual({ error: expect.stringContaining('--force') });
  });

  it('refuses while pictures are missing and names the command that takes them', () => {
    const refusal = picturesRefusal({
      code: 1,
      output: 'guide/playback.md: playback\n1 screenshot(s) missing.\n',
    });
    expect(refusal).toContain('guide/playback.md: playback');
    expect(refusal).toContain('npm run site:shots');
    // A crash of the check (no exit code) must not read as "all pictures present".
    expect(picturesRefusal({ code: null, output: '' })).not.toBeNull();
  });

  it('goes on when no picture is missing', () => {
    expect(picturesRefusal({ code: 0, output: '0 screenshot(s) missing.' })).toBeNull();
  });

  it('reports the built folder and the target of a dry run', () => {
    const text = dryRunReport('/site/dist', 'https://example.test/r.git').join('\n');
    expect(text).toContain('/site/dist');
    expect(text).toContain('gh-pages');
    expect(text).toContain('https://example.test/r.git');
    expect(text).toContain('Dry run');
  });

  it('publishes only under a name and an anonymous GitHub address', () => {
    const ok = { name: 'Someone', email: '1+Someone@users.noreply.github.com' };
    expect(identityRefusal(ok)).toBeNull();
    expect(identityRefusal({ ...ok, email: 'real.person@example.com' })).toContain('user.email');
    expect(identityRefusal({ ...ok, email: '' })).toContain('unset');
    expect(identityRefusal({ ...ok, name: ' ' })).toContain('user.name');
    expect(identityRefusal({ ...ok, name: 'real.person@example.com' })).toContain('user.name');
  });

  it('never prints the credentials of a remote address', () => {
    expect(withoutCredentials('https://user:secret@example.test/r.git')).toBe(
      'https://example.test/r.git',
    );
    expect(withoutCredentials('https://ghp_token@example.test/r.git')).toBe(
      'https://example.test/r.git',
    );
    expect(withoutCredentials('fatal: unable to access https://u:p@h.test/x/: 403')).toBe(
      'fatal: unable to access https://h.test/x/: 403',
    );
    expect(withoutCredentials('https://u:p@w@example.test/r.git')).toBe(
      'https://example.test/r.git',
    );
    expect(withoutCredentials('git@example.test:me/r.git')).toBe('git@example.test:me/r.git');
    expect(withoutCredentials('https://example.test/a@b')).toBe('https://example.test/a@b');
    const report = dryRunReport('/d', 'https://u:secret@example.test/r.git').join('\n');
    expect(report).not.toContain('secret');
    expect(report).toContain('https://example.test/r.git');
  });
});

describe('the commit of the built site', () => {
  let folder = '';
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  it('has every built file, also one that an ignore list in the site names', () => {
    folder = mkdtempSync(path.join(tmpdir(), 'ord-site-commit-'));
    const dist = path.join(folder, 'dist');
    const work = path.join(folder, 'work');
    mkdirSync(path.join(dist, 'guide'), { recursive: true });
    mkdirSync(work);
    writeFileSync(path.join(dist, '.gitignore'), 'preview.png\n');
    writeFileSync(path.join(dist, 'preview.png'), 'picture');
    writeFileSync(path.join(dist, 'guide', 'page.html'), 'page');
    commitSite(dist, work, { name: 'Tester', email: 'tester@users.noreply.github.com' });
    const listed = spawnSync('git', ['ls-tree', '-r', '--name-only', 'HEAD'], {
      cwd: work,
      encoding: 'utf8',
      windowsHide: true,
    });
    expect(listed.stdout.trim().split('\n')).toEqual([
      '.gitignore',
      '.nojekyll',
      'guide/page.html',
      'preview.png',
    ]);
  });
});
