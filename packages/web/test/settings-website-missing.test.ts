/** The switch that brings back what `Don’t show again` hid, on the settings' osu! API page. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OsuApiState } from '@ord/core';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import { visibleRows } from '../src/settings/settings-builders.ts';
import { sayWebsiteMissingControl } from '../src/settings/online-rows.ts';
import type { SettingsContext } from '../src/settings/settings-context.ts';
import { SettingsPage } from '../src/settings/settings-page.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';

/** The rows beside it, as empty controls: the page's own part is which of them it lists. */
vi.mock('../src/settings/settings-builders.ts', async (original) => {
  const real = await original<typeof import('../src/settings/settings-builders.ts')>();
  const { el } = await import('../src/dom.ts');
  const plain = Object.entries(real.BUILDERS).map(([id, builder]) =>
    id === 'say-website-missing' ? [id, builder] : [id, { ...builder, build: () => el('span') }],
  );
  return { ...real, BUILDERS: Object.fromEntries(plain), CATEGORY_INTROS: {} };
});

beforeEach(() => void installFakeDom());
afterEach(() => vi.unstubAllGlobals());

function page(state: OsuApiState | null, hidden = false) {
  let prefs: Prefs = { ...DEFAULT_PREFS, hideWebsiteDataBadge: hidden };
  const ctx = {
    prefs: () => prefs,
    update: (change: Partial<Prefs>) => (prefs = { ...prefs, ...change }),
    data: { failures: new Map(), api: state === null ? null : { state } },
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

  describe('on a page drawn before the state of the API is known', () => {
    const SAY = '[data-setting="say-website-missing"]';

    function drawnPage(category: 'api' | 'playback') {
      vi.stubGlobal('window', { addEventListener: () => {} });
      vi.stubGlobal('HTMLElement', FakeElement);
      const loads: string[] = [];
      const data: { api: { state: OsuApiState } | null; failures: Map<string, string> } = {
        api: null,
        failures: new Map(),
      };
      const ctx = {
        prefs: () => DEFAULT_PREFS,
        host: { tutorials: () => [] },
        signal: new AbortController().signal,
        update: () => {},
        refreshRow: () => {},
        data,
      } as unknown as SettingsContext;
      const shown = new SettingsPage(
        ctx,
        category,
        (asked) => loads.push(asked),
        () => {},
      );
      shown.renderContent();
      const root = shown.page as unknown as FakeElement;
      const becomes = (state: OsuApiState): void => {
        data.api = { state };
        shown.refreshRow('api');
      };
      return { shown, loads, root, becomes, rows: () => allOf(root, SAY).length };
    }

    it('comes and goes with the state', () => {
      const { shown, rows, becomes } = drawnPage('api');
      expect(rows()).toBe(0);
      const category = allOf(shown.nav as unknown as FakeElement, 'button')[0]!;
      category.focus();
      becomes('notConfigured');
      expect(rows()).toBe(1);
      expect(FakeElement.focused).toBe(category);
      expect(allOf(shown.nav as unknown as FakeElement, 'button')[0]).toBe(category);
      becomes('connected');
      expect(rows()).toBe(0);
    });

    it('is found by the search, which asks for the state', () => {
      const { shown, loads, rows, becomes } = drawnPage('playback');
      shown.search.value = 'website data is missing';
      (shown.search as unknown as FakeElement).dispatch('input');
      expect(loads).toContain('api');
      becomes('notConfigured');
      expect(rows()).toBe(1);
    });

    it('leaves the rows of another page as they are', () => {
      const { root, becomes } = drawnPage('playback');
      const first = allOf(root, '[data-setting]')[0];
      becomes('notConfigured');
      expect(allOf(root, '[data-setting]')[0]).toBe(first);
    });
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
