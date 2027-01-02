/** When the settings page asks again for what could not be read: by choosing a category, not by typing. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { SettingsContext } from '../src/settings/settings-context.ts';
import { SettingsPage } from '../src/settings/settings-page.ts';
import { FakeElement, installFakeDom } from './fake-dom.ts';

beforeEach(() => {
  installFakeDom();
  vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 720, addEventListener: () => {} });
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('getComputedStyle', () => ({ paddingTop: '0', paddingBottom: '0' }));
});
afterEach(() => vi.unstubAllGlobals());

/** The page on Performance, and what it asked to be loaded: the category, and whether again. */
function openPage() {
  const loads: [category: string, again: boolean][] = [];
  const ctx = {
    prefs: () => DEFAULT_PREFS,
    host: { tutorials: () => [] },
    signal: new AbortController().signal,
    words: [],
    data: { failures: new Map(), api: null, mediaLibrary: null },
    update: () => {},
    refreshRow: () => {},
  } as unknown as SettingsContext;
  const page = new SettingsPage(
    ctx,
    'performance',
    (category, again = false) => loads.push([category, again]),
    () => {},
  );
  page.renderContent();
  return { page, loads };
}

it('asks again each time a category is chosen, also the one that is open', () => {
  const { page, loads } = openPage();
  const choose = (): void =>
    (page.nav as unknown as FakeElement).querySelector('[data-category="media"]')!.click();
  choose();
  choose();
  expect(loads).toEqual([
    ['media', true],
    ['media', true],
  ]);
});

it('does not ask again for what failed with each letter of a search', () => {
  const { page, loads } = openPage();
  const search = page.search as unknown as FakeElement & { value: string };
  for (const text of ['conversion qualit', 'conversion quality']) {
    search.value = text;
    search.dispatch('input');
  }
  expect(loads).toEqual([
    ['media', false],
    ['media', false],
  ]);
});
