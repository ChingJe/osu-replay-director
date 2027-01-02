import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll } from 'vitest';
import { writeSamples } from '../packages/builtin-skin/src/samples/output.ts';

const GENERATION_TIMEOUT_MS = 60_000;

export function newSampleFolder(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ord-samples-'));
  writeSamples(dir);
  return dir;
}

/** The practice data, generated into a temporary folder for the tests of the calling file. */
export function useGeneratedSamples(): () => string {
  let dir: string | null = null;
  beforeAll(() => {
    dir = newSampleFolder();
  }, GENERATION_TIMEOUT_MS);
  afterAll(() => {
    if (dir !== null) rmSync(dir, { recursive: true, force: true });
  });
  return () => {
    if (dir === null) throw new Error('The practice samples are made before the tests.');
    return dir;
  };
}
