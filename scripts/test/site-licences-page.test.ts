import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const PAGE = fileURLToPath(
  new URL('../../site/reference/third-party-licences.md', import.meta.url),
);
const CONFIG = fileURLToPath(new URL('../../site/.vitepress/config.ts', import.meta.url));
const GENERATOR = fileURLToPath(new URL('../generate-site-licences.mjs', import.meta.url));

function run(...args: string[]) {
  return spawnSync(process.execPath, [GENERATOR, ...args], { encoding: 'utf8', windowsHide: true });
}

describe('the third-party licences page of the site', () => {
  const text = readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n');

  it('is what the installed packages give (run `npm run generate:site-licences` after a change)', () => {
    const result = run('--check');
    expect(result.stderr).not.toContain('out of date');
    expect(result.status).toBe(0);
  });

  it('fails for a page that is out of date', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'site-licences-'));
    try {
      const stale = path.join(folder, 'page.md');
      writeFileSync(stale, `${text}\nA hand-written line.\n`);
      const result = run('--check', '--file', stale);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('out of date');
      writeFileSync(stale, text);
      expect(run('--check', '--file', stale).status).toBe(0);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  // The generator's list is kept by hand; this builds the site and compares it with what ends up
  // in the scripts, so a new bundled package (after a VitePress update) fails here.
  it('lists exactly the packages that the built site contains', () => {
    const result = run('--audit-bundle');
    // The build prints source map warnings of its own to the error stream; the verdict is the status.
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('matches the built site');
  }, 120_000);

  it('gives the licence of every listed package and of the fonts', () => {
    const fonts = ['Inter', 'Saira Semi Condensed', 'JetBrains Mono'];
    for (const name of ['vitepress', '@vue/runtime-dom', 'minisearch', 'Lucide', ...fonts]) {
      expect(text).toContain(name);
    }
    expect(text).toContain('SIL OPEN FONT LICENSE');
    expect(text).toContain('Permission is hereby granted');
  });

  it('is linked from the footer', () => {
    expect(readFileSync(CONFIG, 'utf8')).toMatch(/footer:[\s\S]*reference\/third-party-licences/);
  });
});
