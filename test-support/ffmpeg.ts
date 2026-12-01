/**
 * Access to a real ffmpeg (and ffprobe) for the tests that run it. The application never ships
 * ffmpeg, so these tests use the one on PATH; `ORD_FFMPEG_PATH` and `ORD_FFPROBE_PATH` name
 * other executables.
 *
 * Suites that need it are skipped when either program does not answer `-version`, unless
 * `ORD_REQUIRE_FFMPEG=1` is set, in which case they fail instead.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'vitest';
import { noteSkipped } from './local-data.ts';

const REQUIRE_FFMPEG = process.env.ORD_REQUIRE_FFMPEG === '1';

/** The executable named by `variable`, else the first `name` on PATH (absolute), or `name`. */
function program(variable: string, name: string): string {
  const chosen = process.env[variable];
  if (chosen) return path.resolve(chosen);
  const file = process.platform === 'win32' ? `${name}.exe` : name;
  for (const folder of (process.env.PATH ?? '').split(path.delimiter)) {
    if (folder === '' || !path.isAbsolute(folder)) continue;
    const candidate = path.join(folder.replace(/^"(.*)"$/, '$1'), file);
    if (existsSync(candidate)) return candidate;
  }
  return name;
}

/** The ffmpeg the tests run. */
export const FFMPEG = program('ORD_FFMPEG_PATH', 'ffmpeg');
/** The ffprobe the tests check ffmpeg's files with. */
export const FFPROBE = program('ORD_FFPROBE_PATH', 'ffprobe');

function answers(file: string): boolean {
  if (!path.isAbsolute(file)) return false;
  const result = spawnSync(file, ['-version'], {
    stdio: 'ignore',
    timeout: 10_000,
    windowsHide: true,
  });
  return result.error === undefined && result.status === 0;
}

/**
 * `describe` for suites that run ffmpeg and ffprobe: skipped when either is missing, or failing
 * with `ORD_REQUIRE_FFMPEG=1`.
 */
export function describeWithFfmpeg(name: string, suite: () => void): void {
  const missing = [FFMPEG, FFPROBE].filter((file) => !answers(file));
  if (missing.length === 0) {
    describe(name, suite);
    return;
  }
  const list = missing.join(' and ');
  if (REQUIRE_FFMPEG) {
    describe(name, () => {
      it('has ffmpeg and ffprobe', () => {
        throw new Error(`${list} not found or not working (ORD_REQUIRE_FFMPEG=1)`);
      });
    });
    return;
  }
  console.warn(
    `Skipping "${name}": ${list} not found. Install ffmpeg, or set ORD_FFMPEG_PATH and ` +
      'ORD_FFPROBE_PATH; set ORD_REQUIRE_FFMPEG=1 to make this a failure.',
  );
  noteSkipped({ name, missing: `${list} (ORD_REQUIRE_FFMPEG=1 makes this fail)` });
  // The suite body is not run: it may read the missing files while collecting its tests.
  describe.skip(name, () => {
    it('is skipped', () => {});
  });
}
