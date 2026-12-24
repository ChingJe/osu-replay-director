/** The switch that brings back what `Don’t show again` hid, on the settings' osu! API page. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OsuApiState } from '@ord/core';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import { visibleRows } from '../src/settings/settings-builders.ts';
import { sayWebsiteMissingControl } from '../src/settings/online-rows.ts';
import type { SettingsContext } from '../src/settings/settings-context.ts';
import { installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

beforeEach(() => void installFakeDom());
afterEach(() => vi.unstubAllGlobals());

function page(state: OsuApiState | null, hidden = false) {
  let prefs: Prefs = { ...DEFAULT_PREFS, hideWebsiteDataBadge: hidden };
  const ctx = {
    prefs: () => prefs,
    update: (change: Partial<Prefs>) => (prefs = { ...prefs, ...change }),
    data: { api: state === null ? null : { state } },
  } as unknown as SettingsContext;
  return { ctx, prefs: () => prefs };
}

describe('Say when website data is missing', () => {
  it('is a row while the osu! API is not set up, and only then', () => {
    const listed = (state: OsuApiState | null) =>
      visibleRows(page(state).ctx).some((row) => row.id === 'say-website-missing');
    for (const state of ['notConfigured', 'keychainUnavailable', 'newerFile'] as const) {
      expect(listed(state)).toBe(true);
    }
    for (const state of [null, 'connected', 'invalidCredentials', 'unreachable'] as const) {
      expect(listed(state)).toBe(false);
    }
  });

  it('is on until it was hidden, and brings it back', () => {
    const { ctx, prefs } = page('notConfigured', true);
    const row = sayWebsiteMissingControl(ctx) as unknown as FakeElement;
    const control = row.querySelector('[data-switch="sayWebsiteMissing"]')!;
    expect(control.getAttribute('aria-checked')).toBe('false');
    control.click();
    expect(prefs().hideWebsiteDataBadge).toBe(false);
    control.click();
    expect(prefs().hideWebsiteDataBadge).toBe(true);
  });
});
