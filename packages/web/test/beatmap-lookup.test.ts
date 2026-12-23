/** The library's lookup of a replay's beatmap: it shows what the website says now, or the error. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ApiAccess } from '../src/shell/online/api-access.ts';
import { BeatmapLookup } from '../src/shell/online/beatmap-lookup.ts';
import { until } from '../../../test-support/timing.ts';
import { installFakeDom } from './fake-dom.ts';

const MD5 = 'ab'.repeat(16);

beforeEach(() => {
  installFakeDom();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it('does not allow an expired answer, and shows the error', async () => {
  const invoke = vi.fn(async () => ({
    ok: false,
    error: { code: 'API_UNREACHABLE', message: 'made up' },
  }));
  (window as unknown as { ord: unknown }).ord = { invoke };
  const element = new BeatmapLookup({ usable: true } as ApiAccess).element(MD5)!;
  document.body.append(element);
  element.querySelector<HTMLElement>('[data-action="look-up"]')!.click();
  await until(() => element.dataset.state === 'failed');
  expect(invoke.mock.calls).toEqual([['osuApi.beatmap', { md5: MD5 }]]);
});
