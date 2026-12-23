import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { leftBehindText, tellLeftBehind } from '../src/shell/screen/left-behind.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';

const left = { folder: '/old', names: ['osu!', 'maps', 'a.txt'], count: 5, token: 't' };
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
