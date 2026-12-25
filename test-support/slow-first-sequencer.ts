// Starts the slow files first and spreads them over the shards of `--shard`: without a record of
// earlier runs Vitest sorts by file size, and the slowest files are short.
import path from 'node:path';
import { BaseSequencer } from 'vitest/node';
import type { TestSpecification } from 'vitest/node';
import { SLOW_REAL_DATA_FILES, SLOW_TEST_FILES } from '../scripts/test-sets.mjs';

const WITHOUT_DATA = new Map(SLOW_TEST_FILES);
const ALL = new Map([...SLOW_TEST_FILES, ...SLOW_REAL_DATA_FILES]);

export class SlowFirstSequencer extends BaseSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const sorted = await super.sort(files);
    const recorded = (spec: TestSpecification): boolean =>
      this.ctx.cache.getTestSpecificationResult(spec) !== undefined;
    // With a record of every slow file Vitest's order is as good, and puts failed files first.
    if (sorted.every((spec) => !ALL.has(this.#name(spec)) || recorded(spec))) return sorted;
    return [...this.#slow(sorted, ALL), ...sorted.filter((spec) => !ALL.has(this.#name(spec)))];
  }

  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard!;
    const loads = Array.from({ length: count }, () => 0);
    const mine = this.#slow(files, WITHOUT_DATA).filter((spec) => {
      const lightest = loads.indexOf(Math.min(...loads));
      loads[lightest]! += WITHOUT_DATA.get(this.#name(spec))!;
      return lightest === index - 1;
    });
    const rest = files.filter((spec) => !WITHOUT_DATA.has(this.#name(spec)));
    return [...mine, ...(await super.shard(rest))];
  }

  #name(spec: TestSpecification): string {
    return path.relative(this.ctx.config.root, spec.moduleId).split(path.sep).join('/');
  }

  // The names decide between equal times: every shard works out the same split on its own
  // machine, and the files may be found in another order there.
  #slow(files: TestSpecification[], seconds: Map<string, number>): TestSpecification[] {
    return files
      .map((spec) => ({ spec, name: this.#name(spec) }))
      .filter(({ name }) => seconds.has(name))
      .sort((a, b) => seconds.get(b.name)! - seconds.get(a.name)! || (a.name < b.name ? -1 : 1))
      .map(({ spec }) => spec);
  }
}
