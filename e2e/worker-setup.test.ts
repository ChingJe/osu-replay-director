import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const repo = fileURLToPath(new URL('../', import.meta.url));
const SETUP = JSON.stringify(path.join(repo, 'e2e', 'e2e-worker-setup.ts'));

/** The files of a run, in the order they run in. */
const FILES = {
  'a-after-all-throws.test.ts': `
    import { spawn } from 'node:child_process';
    import { writeFileSync } from 'node:fs';
    import { afterAll, it } from 'vitest';
    it('starts a program', () => {
      process.env.LEFT_BY_HOOK = 'set';
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
        stdio: 'ignore',
        windowsHide: true,
      });
      writeFileSync(new URL('pid', import.meta.url), String(child.pid));
    });
    afterAll(() => {
      throw new Error('the hook of the file failed');
    });`,
  'b-import-fails.test.ts': `
    process.env.LEFT_BY_IMPORT = 'set';
    throw new Error('the import failed');`,
  'c-skipped.test.ts': `
    import { describe, it } from 'vitest';
    process.env.LEFT_BY_SKIPPED = 'set';
    describe.skip('nothing', () => { it('is skipped', () => {}); });`,
  'd-finds-nothing.test.ts': `
    import { readFileSync } from 'node:fs';
    import { expect, it } from 'vitest';
    it('finds the variables as they were', () => {
      expect(Object.keys(process.env).filter((name) => name.startsWith('LEFT_BY_'))).toEqual([]);
    });
    it('finds no program', () => {
      const pid = Number(readFileSync(new URL('pid', import.meta.url), 'utf8'));
      expect(() => process.kill(pid, 0)).toThrow('ESRCH');
    });`,
  'vitest.config.ts': `
    import { defineConfig } from 'vitest/config';
    import { BaseSequencer } from 'vitest/node';
    class ByName extends BaseSequencer {
      override async sort(files) {
        return files.sort((a, b) => (a.moduleId < b.moduleId ? -1 : 1));
      }
    }
    export default defineConfig({
      test: {
        include: ['*.test.ts'],
        setupFiles: [${SETUP}],
        pool: 'forks',
        maxWorkers: 1,
        isolate: false,
        sequence: { sequencer: ByName },
      },
    });`,
};

interface Report {
  testResults: {
    name: string;
    status: string;
    message: string;
    assertionResults: { title: string; status: string; failureMessages: string[] }[];
  }[];
}

/** Below the repository: the files import its Vitest. */
let folder: string;
let output: string;
let report: Report;

const resultOf = (file: keyof typeof FILES): Report['testResults'][number] =>
  report.testResults.find(({ name }) => path.basename(name) === file)!;

beforeAll(async () => {
  await mkdir(path.join(repo, 'out'), { recursive: true });
  folder = await mkdtemp(path.join(repo, 'out', 'worker-setup-'));
  for (const [name, text] of Object.entries(FILES)) await writeFile(path.join(folder, name), text);
  // Vitest takes VITEST_MAX_WORKERS over the config's own number: the files would run side by side.
  const {
    VITEST_POOL_ID: _pool,
    VITEST_MAX_WORKERS: _workers,
    ORD_E2E_DISPLAYS: _displays,
    ...env
  } = process.env;
  const run = spawnSync(
    process.execPath,
    [
      path.join(repo, 'node_modules', 'vitest', 'vitest.mjs'),
      'run',
      `--root=${folder}`,
      '--reporter=default',
      '--reporter=json',
      '--outputFile.json=report.json',
    ],
    { cwd: folder, env, encoding: 'utf8', windowsHide: true, timeout: 90_000 },
  );
  output = `${run.stdout}${run.stderr}`;
  report = JSON.parse(await readFile(path.join(folder, 'report.json'), 'utf8')) as Report;
}, 120_000);

afterAll(async () => {
  const stopped = resultOf('d-finds-nothing.test.ts').assertionResults.at(-1)?.status === 'passed';
  if (!stopped) process.kill(Number(await readFile(path.join(folder, 'pid'), 'utf8')), 'SIGKILL');
  await rm(folder, { recursive: true, force: true });
});

describe('the end of an end-to-end test file', () => {
  it('says what the file left, also when a hook of the file fails', () => {
    expect(resultOf('a-after-all-throws.test.ts').status).toBe('failed');
    expect(output).toContain('the hook of the file failed');
    expect(output).toContain('left behind what the next file would have found');
    expect(output).toContain('the environment variable LEFT_BY_HOOK');
  });

  it('puts back what the file left, whatever way it ended, before the next file runs', () => {
    expect(resultOf('b-import-fails.test.ts').status).toBe('failed');
    const { assertionResults } = resultOf('d-finds-nothing.test.ts');
    expect(assertionResults.flatMap(({ failureMessages }) => failureMessages)).toEqual([]);
    expect(assertionResults.map(({ status }) => status)).toEqual(['passed', 'passed']);
  });
});
