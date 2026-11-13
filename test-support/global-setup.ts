import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TestProject } from 'vitest/node';
import { REQUIRE_HELPER } from './helper.ts';
import { LOCAL_DIR, REQUIRE_LOCAL_DATA, readSkippedSuites } from './local-data.ts';

/**
 * Vitest global setup: gives the test workers a file to note the suites they
 * skip for missing data in (real-data suites, and suites that need the built
 * helper), lists them at the end of the run, and reminds that real-data
 * suites skip unless forced. It also builds the media workers the tests start.
 */
export default async function setup(project: TestProject): Promise<() => void> {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ord-skipped-'));
  const log = path.join(dir, 'skipped.jsonl');
  project.provide('ordSkippedSuitesLog', log);
  // The media workers, bundled (see `media-workers.ts`); removed with the folder at the end.
  const { buildMediaWorkers } = (await import(
    new URL('../packages/desktop/build.mjs', import.meta.url).href
  )) as { buildMediaWorkers(folder: string): Promise<{ inspect: string; index: string }> };
  try {
    project.provide('ordMediaWorkers', await buildMediaWorkers(path.join(dir, 'workers')));
  } catch (error) {
    // No teardown is returned for a setup that fails: the folder goes here.
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  return () => {
    const skipped = readSkippedSuites(log);
    rmSync(dir, { recursive: true, force: true });
    if (!REQUIRE_LOCAL_DATA) {
      console.info(
        `Real-data suites read from ${LOCAL_DIR} and are skipped when their files are missing; ` +
          'set ORD_REQUIRE_LOCAL_DATA=1 to make missing data a failure.',
      );
    }
    if (!REQUIRE_HELPER) {
      console.info(
        'Suites that need the .NET helper skip when it is not built (real-data ones fail with ' +
          'ORD_REQUIRE_LOCAL_DATA=1); set ORD_REQUIRE_HELPER=1 to make a missing helper a failure.',
      );
    }
    if (skipped.length === 0) return;
    // With ORD_REQUIRE_LOCAL_DATA=1 only optional real-data suites can be here, besides the
    // suites that need the built helper: those that read no real data (unless
    // ORD_REQUIRE_HELPER=1), and real-data ones only with ORD_ALLOW_MISSING_HELPER=1.
    console.info(
      `Suites skipped (local data in ${LOCAL_DIR}, or the helper build, missing):\n` +
        skipped.map((suite) => `  - ${suite.name}: ${suite.missing}`).join('\n'),
    );
  };
}
