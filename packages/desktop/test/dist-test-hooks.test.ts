/**
 * The packaging script refuses to package a build that was made with the test hooks, and the
 * builds leave the marker it looks for (`scripts/test-hooks-marker.mjs`).
 */
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const marker = await import(
  new URL('../../../scripts/test-hooks-marker.mjs', import.meta.url).href
);
const desktopDist = path.join(repo, 'packages', 'desktop', 'dist');

let temp = '';
afterEach(async () => {
  await rm(temp, { recursive: true, force: true });
});

describe('the marker of a test-hooks build', () => {
  it('is found in the folders that have it', async () => {
    temp = await mkdtemp(path.join(os.tmpdir(), 'ord-marker-'));
    const flagged = path.join(temp, 'flagged');
    const plain = path.join(temp, 'plain');
    await mkdir(flagged);
    await mkdir(plain);
    await writeFile(path.join(flagged, marker.TEST_HOOKS_MARKER), '');
    expect(marker.testHookBuilds([flagged, plain])).toEqual([flagged]);
  });

  it('is written by the desktop build with the variable and removed without it', () => {
    const build = (testHooks: boolean): void => {
      const env = { ...process.env };
      if (testHooks) env.ORD_TEST_HOOKS = '1';
      else delete env.ORD_TEST_HOOKS;
      const result = spawnSync(process.execPath, ['build.mjs'], {
        cwd: path.join(repo, 'packages', 'desktop'),
        env,
        encoding: 'utf8',
      });
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
    };
    try {
      build(true);
      expect(marker.testHookBuilds([desktopDist])).toEqual([desktopDist]);
    } finally {
      build(false);
    }
    expect(marker.testHookBuilds([desktopDist])).toEqual([]);
  }, 120_000);
});

describe('npm run dist', () => {
  it('refuses to package a desktop build that carries the marker', async () => {
    const file = path.join(desktopDist, marker.TEST_HOOKS_MARKER);
    await mkdir(desktopDist, { recursive: true });
    await writeFile(file, '');
    try {
      const result = spawnSync(process.execPath, ['scripts/dist.mjs', '--skip-build', '--dir'], {
        cwd: repo,
        encoding: 'utf8',
        timeout: 60_000,
      });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('Refusing to package');
    } finally {
      await rm(file, { force: true });
    }
  });
});
