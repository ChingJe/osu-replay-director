/** The skin of the settings when the library does not list it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SKIN_ID } from '@ord/core';
import type { SkinInfo, SkinPresence } from '@ord/core';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { skinControl } from '../src/settings/look-rows.ts';
import type { SettingsContext } from '../src/settings/settings-context.ts';
import { startSettingsLoader } from '../src/settings/settings-loader.ts';
import { SettingsSkin } from '../src/shell/screen/settings-skin.ts';
import { until } from '../../../test-support/timing.ts';
import { installFakeDom } from './fake-dom.ts';

const FAR = 'stable:Far';
const NEAR = 'imported:near';
const skin = (id: string, name: string): SkinInfo => ({ id, name, author: '', builtin: false });
const CLEAN = { ...skin(DEFAULT_SKIN_ID, 'Clean'), builtin: true };
const LISTED = [CLEAN, skin(NEAR, 'Near')];
const HERE: SkinPresence = { state: 'here', name: 'Clean' };
const AWAY: SkinPresence = { state: 'away', name: 'Far Away', reason: 'unreadable' };
const GONE: SkinPresence = { state: 'gone', name: 'Far Away' };

let chosen: string;
let changes: string[];
let answer: (ids: readonly string[]) => Promise<SkinPresence[]>;

const stands = (presence: SkinPresence) => async (ids: readonly string[]) =>
  ids.map((id) => (id === FAR ? presence : HERE));

function settingsSkin(): SettingsSkin {
  return new SettingsSkin({
    chosen: () => chosen,
    change: (id) => {
      chosen = id;
      changes.push(id);
    },
  });
}

beforeEach(() => {
  chosen = FAR;
  changes = [];
  answer = stands(AWAY);
  installFakeDom();
  vi.stubGlobal('window', {
    ord: {
      on: () => () => {},
      invoke: async (channel: string, request: { ids: string[] }) => {
        if (channel === 'library.skinPresence')
          return { ok: true, value: await answer(request.ids) };
        return { ok: true, value: channel === 'library.listSkins' ? LISTED : null };
      },
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('the skin of the settings, not among those listed', () => {
  it('stays while it cannot be read, and is still the one chosen when it is back', async () => {
    const settings = settingsSkin();
    await settings.listed(LISTED);
    await settings.listed([...LISTED, skin(FAR, 'Far Away')]);
    expect(chosen).toBe(FAR);
    expect(changes).toEqual([]);
  });

  it.each([
    ['is gone', GONE],
    ['was never listed', { state: 'away', name: null, reason: 'unreadable' }],
    ['was never listed, by an osu! that is off', { state: 'away', name: null, reason: 'off' }],
  ] as const)('gives way to the default skin when it %s', async (_, presence) => {
    answer = stands(presence);
    await settingsSkin().listed(LISTED);
    expect(changes).toEqual([DEFAULT_SKIN_ID]);
  });

  it('stays while its osu! is still read, or the library cannot be asked', async () => {
    answer = stands({ state: 'away', name: null, reason: 'reading' });
    await settingsSkin().listed(LISTED);
    answer = () => Promise.reject(new Error('no answer'));
    await settingsSkin().listed(LISTED);
    expect(changes).toEqual([]);
  });

  it('is the one the user chooses while the library is asked', async () => {
    let tell = (_: SkinPresence[]): void => {};
    answer = () => new Promise((resolve) => (tell = resolve));
    const asked = settingsSkin().listed(LISTED);
    expect(changes).toEqual([]);
    chosen = NEAR;
    tell([HERE, GONE]);
    await asked;
    expect(chosen).toBe(NEAR);
    expect(changes).toEqual([]);
  });

  it('stays when it is listed again before the answer', async () => {
    let tell = (_: SkinPresence[]): void => {};
    answer = () => new Promise((resolve) => (tell = resolve));
    const settings = settingsSkin();
    const asked = settings.listed(LISTED);
    await settings.listed([...LISTED, skin(FAR, 'Far Away')]);
    tell([HERE, GONE]);
    await asked;
    expect(changes).toEqual([]);
  });

  it('is named in its menu, as one that cannot be read now', async () => {
    const refreshed: string[] = [];
    const ctx = {
      data: { failures: new Map(), skins: null, skinsFound: null, layoutPresets: [] },
      prefs: () => ({ ...DEFAULT_PREFS, skinId: FAR }),
      signal: new AbortController().signal,
      refreshRow: (id: string) => refreshed.push(id),
      report: () => {},
      update: () => {},
    } as unknown as SettingsContext;
    startSettingsLoader(ctx)('playback');
    await until(() => refreshed.includes('skin'));
    expect(skinControl(ctx).querySelector('button')!.textContent).toBe(
      'Far Away (cannot be read now)',
    );
  });
});
