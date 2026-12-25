import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TestSpecification, Vitest } from 'vitest/node';
import { SlowFirstSequencer } from '../../test-support/slow-first-sequencer.ts';
import { root } from '../lib.mjs';
import {
  EARLY_TEST_FILES,
  SLOW_REAL_DATA_FILES,
  SLOW_TEST_FILES,
  setArguments,
  unitTestFiles,
} from '../test-sets.mjs';

const all = unitTestFiles();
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
});

describe('the sets of tests', () => {
  it('leaves out of `rest` exactly what `early` runs', () => {
    expect(excluded(setArguments('rest'))).toEqual(setArguments('early'));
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

  it('puts every file in one shard and spreads the slowest', async () => {
    const files = [...QUICK_ONES, ...slow];
    const shards = await Promise.all(
      [1, 2, 3].map(async (index) => {
        const { instance, specs, named } = sequencer(files, [], [index, 3]);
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
