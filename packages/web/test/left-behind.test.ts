import type { OfferedLeftBehind } from '@ord/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { leftBehindText, tellLeftBehind } from '../src/shell/screen/left-behind.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';

const left: OfferedLeftBehind = {
  what: 'old',
  folder: '/old',
  names: ['osu!', 'maps', 'a.txt'],
  count: 5,
  token: 't',
};
let calls: [string, unknown][];
let found: unknown[];

beforeEach(() => {
  vi.useFakeTimers();
  installFakeDom();
  Object.assign(document, { hasFocus: () => true });
  calls = [];
  found = [left];
  vi.stubGlobal('window', {
    setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
    clearTimeout: (id: number) => clearTimeout(id),
    addEventListener: () => {},
    removeEventListener: () => {},
    ord: {
      invoke: async (channel: string, request: { told?: boolean }) => {
        calls.push([channel, request]);
        return { ok: true, value: channel === 'library.leftBehind' && !request.told ? found : [] };
      },
    },
  });
});
afterEach(() => {
  vi.runAllTimers();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('names a few things, the number of the others and the folder', () => {
  expect(leftBehindText(left)).toContain('/old: osu!, maps, a.txt and 2 more.');
  expect(leftBehindText({ ...left, count: 3 })).toContain('/old: osu!, maps, a.txt.');
});

it('says what else may be left where', () => {
  expect(leftBehindText({ ...left, what: 'library', complete: '/new' })).toBe(
    'Your library as it was before the move is in /old. Anything added after the move is in /new. Both open with “Use an existing folder…” in Settings → Library.',
  );
  const part = { ...left, what: 'part', complete: '/new' } as const;
  expect(leftBehindText(part)).toBe(
    'Your library was moved to /new. Connect its drive, then choose “Use an existing folder…” in Settings → Library to open it. /old holds only the old files that were not removed yet.',
  );
  expect(leftBehindText({ ...part, names: [], count: 0 })).toMatch(/to open it\.$/);
  expect(leftBehindText({ ...left, what: 'copies' })).toMatch(
    /^Left in the new folder .* failed, \/old: osu!, maps, a\.txt and 2 more\./,
  );
});

it('tells of it with a way to the folder, and says that it did', async () => {
  await tellLeftBehind();
  expect(allOf(FakeElement.body, '.toast .msg').map((text) => text.textContent)).toEqual([
    leftBehindText(left),
  ]);
  expect(calls.at(-1)).toEqual(['library.leftBehind', { told: true }]);
  allOf(FakeElement.body, '[data-toast-action]')[0]!.click();
  expect(calls.at(-1)).toEqual(['library.openLeft', { token: 't' }]);
});

it('says nothing when nothing was left', async () => {
  found = [];
  await tellLeftBehind();
  expect(allOf(FakeElement.body, '.toast')).toHaveLength(0);
  expect(calls).toHaveLength(1);
});
