import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiControl } from '../src/settings/api-wizard.ts';
import type { SettingsContext } from '../src/settings/settings-context.ts';
import { apiSetupNote } from '../src/shell/online/api-access.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';

const UPDATE = 'made by a newer version of osu-replay-director. Update the app';

beforeEach(() => {
  installFakeDom();
  vi.stubGlobal('HTMLElement', FakeElement);
});
afterEach(() => vi.unstubAllGlobals());

it('says to update the app, and offers no fields, for credentials of a newer version', () => {
  const ctx = {
    data: { api: { state: 'newerFile', clientId: null, keychain: 'K' } },
    wizard: { step: 1, result: null, redo: false },
  } as unknown as SettingsContext;
  const shown = apiControl(ctx) as unknown as FakeElement;
  expect(allOf(shown, '[data-field="api-newer"]')[0]!.textContent).toContain(UPDATE);
  expect(allOf(shown, 'button')).toEqual([]);
  const online = apiSetupNote('newerFile', 'Leaderboards.') as unknown as FakeElement;
  expect(online.textContent).toContain(UPDATE);
});
