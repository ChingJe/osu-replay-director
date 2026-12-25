import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TestSpecification, Vitest } from 'vitest/node';
import { SlowFirstSequencer } from '../../test-support/slow-first-sequencer.ts';
import {
  EARLY_TEST_FILES,
  HEAVY_SECONDS,
  SLOW_REAL_DATA_FILES,
  SLOW_TEST_FILES,
  filesReadingLocalData,
  setArguments,
  unitTestFiles,
} from '../test-sets.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const all = unitTestFiles();
const reading = filesReadingLocalData();
const namedReal = (file: string): boolean => /-real(-data)?\.test\.ts$/.test(file);
const slow = SLOW_TEST_FILES.map(([file]) => file);
const slowReal = SLOW_REAL_DATA_FILES.map(([file]) => file);

const excluded = (args: string[]): string[] => args.filter((arg) => arg !== '--exclude');

describe('the lists of unit-test files', () => {
  it.each([
    ['slow', slow],
    ['slow real-data', slowReal],
    ['early', EARLY_TEST_FILES],
  ])('the %s list names files that exist, each once', (_list, files) => {
    expect(files.filter((file) => !existsSync(path.join(root, file)))).toEqual([]);
    expect(files.filter((file) => !all.includes(file))).toEqual([]);
    expect(new Set(files).size).toBe(files.length);
  });

  it('keeps each slow list longest first', () => {
    for (const list of [SLOW_TEST_FILES, SLOW_REAL_DATA_FILES]) {
      const seconds = list.map(([, taken]) => taken);
      expect(seconds).toEqual([...seconds].sort((a, b) => b - a));
    }
  });

  it('lists as slow with real data only files that read it', () => {
    expect(slowReal.filter((file) => !reading.includes(file))).toEqual([]);
    expect(slow.filter((file) => slowReal.includes(file))).toEqual([]);
  });
});

describe('the files that need real data', () => {
  it('include every file that asks for local data by name, whatever it is called', () => {
    const asking = all.filter(
      (file) =>
        file !== 'scripts/test/test-sets.test.ts' &&
        /\b(describeWithLocalData\(|LOCAL_FILES\.)/.test(
          readFileSync(path.join(root, file), 'utf8'),
        ),
    );
    expect(asking.filter((file) => !namedReal(file)).length).toBeGreaterThan(0);
    expect(asking.filter((file) => !reading.includes(file))).toEqual([]);
  });

  it('include a file that reads it through a helper', () => {
    expect(reading).toContain('packages/web/test/variety-looks-real.test.ts');
    expect(reading).toContain('e2e/frame-baseline.test.ts');
  });

  it('leave out a file that only needs a helper build or ffmpeg', () => {
    expect(reading).not.toContain('packages/server/test/helper-client.test.ts');
    expect(reading).not.toContain('packages/server/test/ffmpeg-real.test.ts');
  });
});

describe('the sets of tests', () => {
  it('leaves out of `rest` exactly what `early` runs', () => {
    expect(excluded(setArguments('rest'))).toEqual(setArguments('early'));
  });

  it('leaves out of `quick` the early files, the heavy ones and those named for real data', () => {
    const heavy = SLOW_TEST_FILES.filter(([, seconds]) => seconds >= HEAVY_SECONDS);
    expect(heavy.length).toBeGreaterThan(0);
    expect(excluded(setArguments('quick'))).toEqual([
      ...EARLY_TEST_FILES,
      ...heavy.map(([file]) => file),
      '**/*-real.test.ts',
      '**/*-real-data.test.ts',
    ]);
  });

  it('refuses real-data tests when none is found, which would run the whole suite', () => {
    const empty = mkdtempSync(path.join(tmpdir(), 'ord-test-sets-'));
    try {
      expect(() => setArguments('real-data', empty)).toThrow(/No test/);
    } finally {
      rmSync(empty, { recursive: true });
    }
  });

  it('refuses a set it does not know', () => {
    expect(() => setArguments('slow' as 'early')).toThrow(/Unknown set/);
  });
});

function sequencer(files: string[], recorded: string[] = [], shard?: [number, number]) {
  const project = { name: '', config: { isolate: true, sequence: { groupOrder: 0 } } };
  const specs = files.map(
    (file) => ({ moduleId: `${root}/${file}`, project }) as unknown as TestSpecification,
  );
  const ctx = {
    config: {
      root,
      ...(shard === undefined ? {} : { shard: { index: shard[0], count: shard[1] } }),
    },
    cache: {
      getTestSpecificationResult: (spec: TestSpecification) => {
        const at = specs.indexOf(spec);
        return recorded.includes(files[at]!) ? { duration: at, failed: false } : undefined;
      },
    },
  } as unknown as Vitest;
  const named = (found: TestSpecification[]): string[] =>
    found.map((spec) => files[specs.indexOf(spec)]!);
  return { instance: new SlowFirstSequencer(ctx), specs, named };
}

const QUICK_ONES = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(
  (name) => `scripts/test/${name}.test.ts`,
);

describe('the order of the test files', () => {
  it('starts the slow files first, longest first, when there is no record', async () => {
    const listed = [...slow, ...slowReal];
    const files = [...QUICK_ONES, ...[...listed].reverse()];
    const { instance, specs, named } = sequencer(files);
    const order = named(await instance.sort(specs));
    const seconds = new Map([...SLOW_TEST_FILES, ...SLOW_REAL_DATA_FILES]);
    const first = order.slice(0, listed.length).map((file) => seconds.get(file));
    expect(first).toEqual([...seconds.values()].sort((a, b) => b - a));
    expect(order.slice(listed.length).sort()).toEqual(QUICK_ONES);
  });

  it('keeps the order of Vitest when every slow file has a record', async () => {
    const files = [...slow].reverse();
    const { instance, specs, named } = sequencer(files, files);
    // The record says each file took as long as its place in `files`: longer ones go first.
    expect(named(await instance.sort(specs))).toEqual([...files].reverse());
  });

  it('puts every file in one shard, in whatever order each finds them', async () => {
    const files = [...QUICK_ONES, ...slow];
    const found = [files, [...files].reverse(), [...files].sort()];
    const shards = await Promise.all(
      [1, 2, 3].map(async (index) => {
        const { instance, specs, named } = sequencer(found[index - 1]!, [], [index, 3]);
        return named(await instance.shard(specs));
      }),
    );
    expect(shards.flat().sort()).toEqual([...files].sort());
    expect(
      shards.map((shard) => shard.filter((file) => slow.slice(0, 3).includes(file)).length),
    ).toEqual([1, 1, 1]);
    const seconds = new Map(SLOW_TEST_FILES);
    const loads = shards.map((shard) =>
      shard.reduce((sum, file) => sum + (seconds.get(file) ?? 0), 0),
    );
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(SLOW_TEST_FILES[0]![1]);
  });
});
