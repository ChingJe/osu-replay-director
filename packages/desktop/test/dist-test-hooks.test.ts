/**
 * The packaging script refuses to package a build that was made with the test hooks, and the
 * builds leave the marker it looks for (`scripts/test-hooks-marker.mjs`). Everything is built or
 * checked in a temporary folder, never in the repository's own `dist`.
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

let temp = '';
afterEach(async () => {
  await rm(temp, { recursive: true, force: true });
});

/** Runs the desktop build into `out`, with the test hooks or without. */
function build(out: string, testHooks: boolean): void {
  const env: NodeJS.ProcessEnv = { ...process.env, ORD_DESKTOP_OUT_DIR: out };
  if (testHooks) env.ORD_TEST_HOOKS = '1';
  else delete env.ORD_TEST_HOOKS;
  const result = spawnSync(process.execPath, ['build.mjs'], {
    cwd: path.join(repo, 'packages', 'desktop'),
    env,
    encoding: 'utf8',
    windowsHide: true,
  });
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
}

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

  it('is written by the desktop build with the variable and removed without it', async () => {
    temp = await mkdtemp(path.join(os.tmpdir(), 'ord-marker-'));
    const out = path.join(temp, 'dist');
    build(out, true);
    expect(marker.testHookBuilds([out])).toEqual([out]);
    build(out, false);
    expect(marker.testHookBuilds([out])).toEqual([]);
  }, 120_000);
});

describe('npm run dist', () => {
  it('refuses to package a desktop build that carries the marker', async () => {
    temp = await mkdtemp(path.join(os.tmpdir(), 'ord-marker-'));
    const out = path.join(temp, 'dist');
    await mkdir(out);
    await writeFile(path.join(out, marker.TEST_HOOKS_MARKER), '');
    const result = spawnSync(process.execPath, ['scripts/dist.mjs', '--skip-build', '--dir'], {
      cwd: repo,
      env: { ...process.env, ORD_DESKTOP_DIST: out },
      encoding: 'utf8',
      timeout: 60_000,
      windowsHide: true,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Refusing to package');
  });
});
