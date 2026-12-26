/** A settings row whose answer did not come says so, and asks again with its category. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { el } from '../src/dom.ts';
import { apiControl } from '../src/settings/api-wizard.ts';
import { skinControl } from '../src/settings/look-rows.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { SettingsContext } from '../src/settings/settings-context.ts';
import { startSettingsLoader } from '../src/settings/settings-loader.ts';
import {
  locationControl,
  sourceControl,
  usageControl,
  versionControl,
} from '../src/settings/system-rows.ts';
import { updateCheckControl } from '../src/settings/update-rows.ts';
import { quietFor, until } from '../../../test-support/timing.ts';
import { installFakeDom } from './fake-dom.ts';

let failing: string;
let asked: string[];
let refreshed: string[];
let ctx: SettingsContext;

beforeEach(() => {
  asked = [];
  refreshed = [];
  installFakeDom();
  vi.stubGlobal('window', {
    ord: {
      on: () => () => {},
      invoke: async (channel: string) => {
        asked.push(channel);
        return channel === failing
          ? { ok: false, error: { code: 'INTERNAL', message: 'it broke' } }
          : {
              ok: true,
              value: ['library.listSkins', 'assets.list'].includes(channel) ? [] : null,
            };
      },
    },
  });
  ctx = {
    data: {
      app: null,
      statuses: null,
      location: null,
      moveProblem: null,
      usage: null,
      api: null,
      updates: null,
      skins: null,
      skinsFound: null,
      layoutPresets: [],
      failures: new Map(),
    },
    wizard: { endKeySteps: null },
    prefs: () => DEFAULT_PREFS,
    signal: new AbortController().signal,
    refreshRow: (id: string) => refreshed.push(id),
    report: () => {},
    update: () => {},
  } as unknown as SettingsContext;
});
afterEach(() => vi.unstubAllGlobals());

describe('a request of the settings that failed', () => {
  it.each([
    ['general', 'app.info', 'version', versionControl],
    ['general', 'library.location', 'library-location', locationControl],
    ['general', 'updates.status', 'update-check', updateCheckControl],
    ['library', 'storage.usage', 'disk-usage', usageControl],
    ['folders', 'sources.status', 'stable', (c: SettingsContext) => sourceControl(c, 'stable')],
    ['api', 'osuApi.status', 'api', apiControl],
    ['playback', 'library.listSkins', 'skin', skinControl],
  ] as const)(
    'is told in its row instead of a spinner (%s: %s)',
    async (category, channel, row, control) => {
      failing = channel;
      startSettingsLoader(ctx)(category);
      await until(() => refreshed.includes(row));
      const element = el('div', {}, [control(ctx)]);
      expect(element.querySelector('[data-note="danger"]')).not.toBeNull();
      expect(element.querySelector('.spinner')).toBeNull();
    },
  );

  it('is made again when its category is chosen again, and not by a search', async () => {
    failing = 'storage.usage';
    const load = startSettingsLoader(ctx);
    load('library');
    await until(() => refreshed.includes('disk-usage'));
    const times = (): number => asked.filter((channel) => channel === 'storage.usage').length;
    failing = '';
    load('library');
    await quietFor(50);
    expect(times()).toBe(1);
    refreshed.length = 0;
    load('library', true);
    await until(() => refreshed.includes('disk-usage'));
    expect(times()).toBe(2);
    expect(ctx.data.failures.size).toBe(0);
  });
});

describe('the facts about the app', () => {
  const times = (): number => asked.filter((channel) => channel === 'app.info').length;

  it('are asked for again, and their error told again, only by the category that shows them', async () => {
    const reported: unknown[] = [];
    ctx = { ...ctx, report: (error) => void reported.push(error) };
    failing = 'app.info';
    const load = startSettingsLoader(ctx);
    load('general', true);
    await until(() => reported.length === 1);
    for (const other of ['library', 'folders', 'api', 'playback', 'video', 'privacy'] as const)
      load(other, true);
    await quietFor(50);
    expect([times(), reported.length]).toEqual([1, 1]);
    load('general', true);
    await until(() => reported.length === 2);
    expect(times()).toBe(2);
  });

  it('are asked for by Video export, whose FFmpeg hint names the way to install it', async () => {
    failing = '';
    startSettingsLoader(ctx)('video', true);
    await until(() => refreshed.includes('ffmpeg'));
    expect(times()).toBe(1);
  });
});
