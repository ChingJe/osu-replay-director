import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkPrTitle } from '../../../scripts/check-pr-title.mjs';

const script = path.resolve(__dirname, '../../../scripts/check-pr-title.mjs');

describe('pull request title check', () => {
  it('accepts Conventional Commits titles', () => {
    for (const title of [
      'feat(web): add a thing',
      'fix: keep the volume',
      'fix: x',
      'Revert "feat(web): add a thing"',
      'chore(core,server)!: drop the old format',
      'docs(repo): explain `npm run check`',
    ]) {
      expect(checkPrTitle(title), title).toBeNull();
    }
  });

  it('rejects a wrong type or scope, a capital, a final period and a long title', () => {
    for (const title of [
      'Add a thing',
      'update(web): add a thing',
      'feat(other): add a thing',
      'feat(web): Add a thing',
      'feat(web): add a thing.',
      'feat web: add a thing',
      `feat(web): ${'a'.repeat(70)}`,
      '',
    ]) {
      expect(checkPrTitle(title), title).not.toBeNull();
    }
  });

  it('reads the title from the environment, and a hostile title is only data', () => {
    const run = (title: string) =>
      spawnSync(process.execPath, [script], {
        env: { ...process.env, PR_TITLE: title },
        encoding: 'utf8',
        windowsHide: true,
      });
    expect(run('fix(web): keep the volume').status).toBe(0);
    const bad = run('fix: $(touch /tmp/pr-title-injected) `id`');
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('Conventional Commits');
  });
});
