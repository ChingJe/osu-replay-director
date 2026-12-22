import { beforeEach, expect, it, vi } from 'vitest';
import type { KeptAsset } from '@ord/core';
import type { UnusedAsset, UnusedRemoval } from '../src/project/asset-keep.ts';

const page = vi.hoisted(() => ({
  files: [] as unknown[],
  kept: [] as unknown[],
  confirmed: true,
  removal: null as unknown,
  asked: 0,
  forgotten: [] as string[],
}));

vi.mock('../src/project/asset-keep.ts', () => ({
  judgeLibrary: async () => ({
    files: page.files,
    kept: new Map((page.kept as KeptAsset[]).map((entry) => [entry.sha256, entry])),
    held: new Set(),
  }),
  removeUnusedAssets: async () => {
    if (page.removal instanceof Error) throw page.removal;
    return page.removal;
  },
}));
vi.mock('../src/studio/media-library/confirm.ts', () => ({
  confirmUnused: async () => {
    page.asked++;
    return page.confirmed;
  },
}));
vi.mock('../src/assets/asset-catalogue.ts', () => ({
  forgetAsset: (sha256: string) => page.forgotten.push(sha256),
  refreshAssets: async () => {},
}));

const { removalText, removeUnusedFiles } =
  await import('../src/studio/media-library/remove-unused.ts');

const said: [string, string | undefined][] = [];
const run = () =>
  removeUnusedFiles({
    say: (message, kind) => said.push([message, kind]),
    judged: () => {},
    readUsage: async () => {},
  });
const file = (sha256: string): UnusedAsset => ({ sha256, name: sha256, bytes: 1, linked: false });
const kept = (patch: Partial<KeptAsset>): KeptAsset => ({
  sha256: 'k',
  reason: 'used',
  sinceMs: null,
  untilMs: null,
  ...patch,
});
const removal = (patch: Partial<UnusedRemoval>): UnusedRemoval => ({
  moved: 0,
  links: 0,
  stayed: new Set(),
  used: 0,
  problem: null,
  ...patch,
});

beforeEach(() => {
  Object.assign(page, { files: [], kept: [], confirmed: true, asked: 0, forgotten: [] });
  said.length = 0;
});

it('says why nothing is removed when it cannot be told what is in use', async () => {
  const note = 'The list of media files (media.json) is damaged, so any file may be in use.';
  page.kept = [kept({}), kept({ sha256: 'n', note }), kept({ sha256: 'r', reason: 'recent' })];
  await run();
  expect(said).toEqual([[`No unused file is removed. ${note}`, 'error']]);
  expect(page.asked).toBe(0);
});

it('says that there is none, and how many were just added', async () => {
  page.kept = [kept({})];
  await run();
  page.kept = [kept({ reason: 'recent' })];
  await run();
  expect(said.map(([text]) => text)).toEqual([
    'No unused files.',
    'No unused files to remove · 1 file kept for a few minutes after being added',
  ]);
});

it('says nothing when the user backs out', async () => {
  page.files = [file('a')];
  page.confirmed = false;
  await run();
  expect(page.asked).toBe(1);
  expect(said).toEqual([]);
});

it('keeps in the list a file that could not go to the trash, and says so', async () => {
  page.files = [file('a'), file('b')];
  page.removal = removal({ moved: 1, stayed: new Set(['b']), problem: 'Could not move “b”.' });
  await run();
  expect(page.forgotten).toEqual(['a']);
  expect(said).toEqual([['Moved 1 unused file to the trash. Could not move “b”.', 'error']]);
});

it('tells a removal that failed as a whole', async () => {
  page.files = [file('a')];
  page.removal = new Error('x');
  await run();
  expect(said).toEqual([[expect.any(String), 'error']]);
  expect(page.forgotten).toEqual([]);
});

it.each([
  [{ moved: 2 }, 'Moved 2 unused files to the trash'],
  [{ links: 1 }, 'Removed 1 link'],
  [{ moved: 1, links: 2 }, 'Moved 1 unused file to the trash · removed 2 links'],
  [{ used: 1 }, '1 file is in use now and stays'],
  [
    { moved: 1, links: 1, used: 2 },
    'Moved 1 unused file to the trash · removed 1 link · 2 files are in use now and stay',
  ],
  [{ problem: 'Could not move “a”.' }, 'Could not move “a”.'],
  [{}, 'No unused file was left to remove.'],
])('tells what went: %o', (patch, text) => {
  expect(removalText(removal(patch))).toBe(text);
});
