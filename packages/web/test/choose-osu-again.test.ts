import type { LocalSource, LocalSourceStatus } from '@ord/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SettingsContext } from '../src/settings/settings-context.ts';
import { sourceControl } from '../src/settings/system-rows.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';

const lost = (source: LocalSource): LocalSourceStatus => ({
  source,
  mode: 'auto',
  path: `D:\\${source}`,
  state: 'ready',
  chooseAgain: true,
  scannedAt: null,
  counts: { beatmapSets: 0, skins: 0, replays: 0 },
});

let ctx: SettingsContext;
let refreshed: string[];

beforeEach(() => {
  installFakeDom();
  vi.stubGlobal('HTMLElement', FakeElement);
  const invoke = async (_channel: string, { source }: { source: LocalSource }) => {
    const { chooseAgain: _, ...chosen } = lost(source);
    return { ok: true, value: chosen };
  };
  vi.stubGlobal('window', { ord: { invoke }, addEventListener: () => {} });
  refreshed = [];
  ctx = {
    data: { statuses: [lost('stable'), lost('lazer')] },
    refreshRow: (id: string) => refreshed.push(id),
    report: (error: unknown) => {
      throw error;
    },
  } as unknown as SettingsContext;
});
afterEach(() => vi.unstubAllGlobals());

const row = (source: LocalSource) => sourceControl(ctx, source) as unknown as FakeElement;
const showsSongs = () => allOf(row('stable'), '[data-folder="songs"]').length > 0;
async function detect(source: LocalSource): Promise<void> {
  refreshed = [];
  allOf(row(source), '[data-action="auto"]')[0]!.click();
  await vi.waitFor(() => expect(refreshed).toContain(source));
}

it('says to update the app when a newer version wrote the file', () => {
  const { chooseAgain: _, ...status } = lost('stable');
  ctx.data.statuses = [{ ...status, newerFile: true }];
  const [told, ...more] = allOf(row('stable'), '[data-field="newer-file"]');
  expect(told!.textContent).toContain('made by a newer version of osu-replay-director. Update the');
  expect(more).toEqual([]);
  expect(allOf(row('stable'), '[data-field="choose-again"]')).toEqual([]);
});

it('offers the Songs folder until both osu! are chosen again', async () => {
  expect(showsSongs()).toBe(true);
  await detect('stable');
  expect(showsSongs()).toBe(true);
  await detect('lazer');
  expect(refreshed).toContain('stable');
  expect(showsSongs()).toBe(false);
});
