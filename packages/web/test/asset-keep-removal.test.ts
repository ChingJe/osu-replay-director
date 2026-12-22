import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AssetChannels } from '@ord/core';
import { removeUnusedAssets } from '../src/project/asset-keep.ts';
import type { UnusedAsset } from '../src/project/asset-keep.ts';

type Answer = AssetChannels['assets.removeUnused']['response'];
let answer: Answer;

beforeEach(() => {
  const invoke = async (channel: string) => ({
    ok: true,
    value: channel === 'assets.removeUnused' ? answer : channel === 'assets.list' ? [] : null,
  });
  vi.stubGlobal('window', { ord: { invoke, on: () => () => {} }, addEventListener: () => {} });
});
afterEach(() => vi.unstubAllGlobals());

const files = (...names: string[]): UnusedAsset[] =>
  names.map((name) => ({ sha256: name, name: `${name}.png`, bytes: 1, linked: false }));
const used = (sha256: string, note?: string) => ({
  sha256,
  reason: 'used' as const,
  sinceMs: null,
  untilMs: null,
  ...(note === undefined ? {} : { note }),
});

it('counts the links apart from the files that went to the trash', async () => {
  answer = { removed: 5, links: 2 };
  expect(await removeUnusedAssets(files('a'))).toEqual({
    moved: 3,
    links: 2,
    used: 0,
    stayed: new Set(),
    problem: null,
  });
});

it('tells every file that is still there, whatever kept it', async () => {
  answer = {
    removed: 1,
    failed: [
      { sha256: 'b', inUse: true },
      { sha256: 'c', inUse: false },
    ],
    linksLeft: ['d'],
    kept: [used('e'), used('f')],
  };
  expect(await removeUnusedAssets(files('a', 'b', 'c', 'd', 'e', 'f'))).toEqual({
    moved: 1,
    links: 0,
    used: 2,
    stayed: new Set(['b', 'c', 'd', 'e', 'f']),
    problem:
      '2 files could not be moved. The first: Could not move “b.png” to the trash: it is in use (an export may be reading it). It is kept. 1 link could not be removed.',
  });
});

it('says why when what is in use cannot be told any more', async () => {
  answer = { removed: 0, kept: [used('a', 'The list is damaged.')] };
  expect(await removeUnusedAssets(files('a'))).toMatchObject({
    used: 0,
    stayed: new Set(['a']),
    problem: 'The list is damaged.',
  });
});
