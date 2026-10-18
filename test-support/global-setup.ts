import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TestProject } from 'vitest/node';
import { LOCAL_DIR, REQUIRE_LOCAL_DATA, readSkippedSuites } from './local-data.ts';

/**
 * Vitest global setup: gives the test workers a file to note the real-data
 * suites they skip in, and at the end of the run lists them (with
 * `ORD_REQUIRE_LOCAL_DATA=1`, where only optional ones can be skipped) or
 * reminds that real-data suites skip unless forced.
 */
export default function setup(project: TestProject): () => void {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ord-skipped-'));
  const log = path.join(dir, 'skipped.jsonl');
  project.provide('ordSkippedSuitesLog', log);
  return () => {
    const skipped = readSkippedSuites(log);
    rmSync(dir, { recursive: true, force: true });
    if (!REQUIRE_LOCAL_DATA) {
      console.info(
        `Real-data suites read from ${LOCAL_DIR} and are skipped when their files are missing; ` +
          'set ORD_REQUIRE_LOCAL_DATA=1 to make missing data a failure.',
      );
      return;
    }
    if (skipped.length === 0) return;
    console.info(
      `Optional real-data suites skipped (their files are not in ${LOCAL_DIR}):\n` +
        skipped.map((suite) => `  - ${suite.name}: ${suite.missing}`).join('\n'),
    );
  };
}
