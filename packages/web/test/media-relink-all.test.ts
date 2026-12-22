/** Relinking the other files found in the folder a file went to. */
import { beforeEach, expect, it, vi } from 'vitest';

const call = vi.hoisted(() => vi.fn());
const refreshAssets = vi.hoisted(() => vi.fn(async () => new Map()));
vi.mock('../src/ipc.ts', () => ({ call, onEvent: vi.fn(), IpcCallError: class extends Error {} }));
vi.mock('../src/assets/asset-catalogue.ts', () => ({
  forgetAsset: vi.fn(),
  knownAssets: () => new Map([['b', { sha256: 'b', name: 'b.mp4' }]]),
  linkStatus: () => null,
  refreshAssets,
}));

const { relinkAll } = await import('../src/studio/media/media-links.ts');

const FOUND = ['a', 'b', 'c'].map((key) => ({ key, token: `token-${key}` }));
beforeEach(() => vi.clearAllMocks());

it('goes on after a file that fails, names it, and reads the library again', async () => {
  call.mockImplementation(async (_channel: string, request: { key: string }) => {
    if (request.key === 'b') throw new Error('It changed.');
  });
  const toast = vi.fn();
  await relinkAll({ toast }, FOUND);
  expect(call.mock.calls.map(([, request]) => request.key)).toEqual(['a', 'b', 'c']);
  expect(refreshAssets).toHaveBeenCalledTimes(1);
  expect(toast.mock.calls).toEqual([
    [expect.stringMatching(/^b\.mp4 could not be relinked\. /), 'error'],
    ['2 files relinked.', 'success'],
  ]);
});

it('says nothing of success when none could be relinked', async () => {
  call.mockRejectedValue(new Error('It changed.'));
  const toast = vi.fn();
  await relinkAll({ toast }, FOUND.slice(0, 1));
  expect(toast.mock.calls.map(([, kind]) => kind)).toEqual(['error']);
  expect(refreshAssets).toHaveBeenCalledTimes(1);
});
