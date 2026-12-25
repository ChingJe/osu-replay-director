/**
 * A settings row drawn again while its list is open (`refreshRow`): the Preview frame rate list
 * stays open on the same item, also when the measured display rate changes the name of its
 * "Match display" choice, and closes when one of its choices is gone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { SettingsContext } from '../src/settings/settings-context.ts';
import { SettingsPage } from '../src/settings/settings-page.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';

const state = vi.hoisted(() => ({ rate: 60, choices: [30, 60, 'export', 'display'] as unknown[] }));
vi.mock('../src/studio/preview/display-rate.ts', async (original) => ({
  ...(await original<typeof import('../src/studio/preview/display-rate.ts')>()),
  currentDisplayRate: () => state.rate,
}));
vi.mock('../src/prefs/performance-prefs.ts', async (original) => {
  const real = await original<typeof import('../src/prefs/performance-prefs.ts')>();
  return {
    ...real,
    get PREVIEW_RATE_CHOICES() {
      return state.choices;
    },
  };
});

beforeEach(() => {
  installFakeDom();
  vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 720, addEventListener: () => {} });
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('getComputedStyle', () => ({ paddingTop: '0', paddingBottom: '0' }));
  state.rate = 60;
  state.choices = [30, 60, 'export', 'display'];
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function pageWithRow(): SettingsPage {
  const ctx = {
    prefs: () => DEFAULT_PREFS,
    signal: new AbortController().signal,
    data: { failures: new Map(), api: null },
    update: () => {},
    refreshRow: () => {},
  } as unknown as SettingsContext;
  const page = new SettingsPage(
    ctx,
    'performance',
    () => {},
    () => {},
  );
  page.renderContent();
  return page;
}

const root = (page: SettingsPage): FakeElement => page.page as unknown as FakeElement;
const select = (page: SettingsPage): FakeElement =>
  allOf(root(page), '[data-select="preview-rate"]')[0]!;
const isOpen = (page: SettingsPage): boolean =>
  allOf(select(page), '[role="listbox"]')[0]!.classList.contains('is-open');
const item = (page: SettingsPage, value: string): FakeElement =>
  allOf(select(page), '[role="option"]').find(
    (entry) => entry.getAttribute('data-value') === value,
  )!;

function openOn(page: SettingsPage, value: string): void {
  allOf(select(page), '.select__btn')[0]!.click();
  item(page, value).focus();
}

describe('the Preview frame rate list when its row is drawn again', () => {
  it('stays open on the same item when nothing about it changed', () => {
    const page = pageWithRow();
    openOn(page, 'export');
    page.refreshRow('preview-rate');
    expect(isOpen(page)).toBe(true);
    expect(FakeElement.focused).toBe(item(page, 'export'));
  });

  it('stays open and shows the new name when the display rate changed', () => {
    const page = pageWithRow();
    openOn(page, 'display');
    expect(item(page, 'display').textContent).toContain('60 Hz');
    state.rate = 144;
    page.refreshRow('preview-rate');
    expect(isOpen(page)).toBe(true);
    expect(FakeElement.focused).toBe(item(page, 'display'));
    expect(item(page, 'display').textContent).toContain('144 Hz');
  });

  it('closes when one of its choices is gone', () => {
    const page = pageWithRow();
    openOn(page, 'display');
    state.choices = [30, 60, 'export'];
    page.refreshRow('preview-rate');
    expect(isOpen(page)).toBe(false);
  });
});
