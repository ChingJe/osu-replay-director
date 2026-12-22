import { readFileSync } from 'node:fs';
import path from 'node:path';
import { BaseSequencer } from 'vitest/node';
import type { TestSpecification } from 'vitest/node';

const root = path.resolve(import.meta.dirname, '..');

/** The seconds the longest end-to-end files took, by path from the root (`e2e/file-times.json`). */
export function fileTimes(): Record<string, number> {
  return JSON.parse(readFileSync(path.join(root, 'e2e', 'file-times.json'), 'utf8')) as Record<
    string,
    number
  >;
}

/**
 * `items` with those that `seconds` knows a time of first, the longest before the others; the rest
 * keep their order.
 */
export function longestFirst<T>(
  items: readonly T[],
  seconds: (item: T) => number | undefined,
): T[] {
  const known = items.filter((item) => seconds(item) !== undefined);
  const rest = items.filter((item) => seconds(item) === undefined);
  return [...known.sort((a, b) => seconds(b)! - seconds(a)!), ...rest];
}

/** Starts the files `e2e/file-times.json` knows first, the longest before the others. */
export class LongestFirst extends BaseSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const times = new Map(Object.entries(fileTimes()));
    return longestFirst(await super.sort(files), (spec) =>
      times.get(path.relative(root, spec.moduleId).replaceAll('\\', '/')),
    );
  }
}
