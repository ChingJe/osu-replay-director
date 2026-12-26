/**
 * What the registry keeps of where a converted file came from when the same file is converted
 * again: the first record's source, unless the new one stands in for that very way of converting.
 */
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LinkRegistry } from '../src/media/link-registry.ts';
import type { FileRecord } from '../src/media/link-registry.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const COPY = 'c'.repeat(64);
const ORIGINAL = { bytes: 64, head: 'h'.repeat(64), tail: 't'.repeat(64) };

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
});

afterEach(async () => {
  await removeTempRoot(root);
});

const record = (options: string, print = ORIGINAL): FileRecord => ({
  origin: 'movie.mkv',
  converted: 'HEVC',
  source: { ...print, options },
});

let libraries = 0;

async function kept(first: FileRecord, second: FileRecord, replaces?: string) {
  libraries += 1;
  const folder = path.join(root, `assets-${libraries}`);
  const links = new LinkRegistry({ folder: () => folder });
  await links.recordFile(COPY, first);
  await links.recordFile(COPY, second, replaces);
  return (await links.fileRecord(COPY))?.source?.options;
}

describe('the source of a file converted again into the same copy', () => {
  it('takes the new options where they stand in for the first ones', async () => {
    expect(await kept(record('balanced'), record('balanced|clock'), 'balanced')).toBe(
      'balanced|clock',
    );
  });

  it('stays the first one for other options, another original, or no older way', async () => {
    // Two ways of converting that happen to give the same file do not take each other's place.
    expect(await kept(record('efficient'), record('balanced|clock'), 'balanced')).toBe('efficient');
    const other = { ...ORIGINAL, tail: 'u'.repeat(64) };
    expect(await kept(record('balanced'), record('balanced|clock', other), 'balanced')).toBe(
      'balanced',
    );
    expect(await kept(record('balanced'), record('high'))).toBe('balanced');
  });
});
