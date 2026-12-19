/**
 * The focus in the settings when their rows are drawn again: a row drawn in place
 * (`refreshRow`) and the whole page drawn again (`renderContent`) give it to the control drawn
 * where it was, a field included, or to the first control of its row when the row no longer draws
 * it, and leave a focus elsewhere where it is.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { SettingsContext } from '../src/settings/settings-context.ts';
import { SettingsPage } from '../src/settings/settings-page.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';

/** A row whose buttons change with what it shows, as the osu! API row's do while it connects. */
const busy = vi.hoisted(() => ({ now: false }));
vi.mock('../src/settings/settings-builders.ts', async (original) => {
  const real = await original<typeof import('../src/settings/settings-builders.ts')>();
  const { el } = await import('../src/dom.ts');
  const button = (act: string): HTMLElement =>
    el('button', { text: act, attrs: { type: 'button', 'data-act': act } });
  return {
    ...real,
    BUILDERS: {
      ...real.BUILDERS,
      'media-link-above': {
        build: () =>
          el('div', {}, busy.now ? [button('cancel')] : [button('connect'), button('test')]),
      },
    },
  };
});

beforeEach(() => {
  busy.now = false;
  installFakeDom();
  vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 720, addEventListener: () => {} });
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('getComputedStyle', () => ({ paddingTop: '0', paddingBottom: '0' }));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** The settings page on its Media category. */
function mediaPage(): SettingsPage {
  const ctx = {
    prefs: () => DEFAULT_PREFS,
    signal: new AbortController().signal,
    update: () => {},
    refreshRow: () => {},
  } as unknown as SettingsContext;
  const page = new SettingsPage(
    ctx,
    'media',
    () => {},
    () => {},
  );
  page.renderContent();
  return page;
}

/** The element of the row `row` that matches `selector`, as the page shows it now. */
const control = (page: SettingsPage, row: string, selector: string): FakeElement =>
  allOf(page.page as unknown as FakeElement, `[data-setting="${row}"] ${selector}`)[0]!;

const QUALITY = 'media-quality';
const LENGTH = 'media-picture-length';
const LINK = 'media-link-above';

describe('the focus when the settings are drawn again', () => {
  it('goes to the same button of a row drawn in place', () => {
    const page = mediaPage();
    const before = control(page, QUALITY, '[data-value="high"]');
    before.focus();
    page.refreshRow(QUALITY);
    const after = control(page, QUALITY, '[data-value="high"]');
    expect(after).not.toBe(before);
    expect(FakeElement.focused).toBe(after);
  });

  it('goes to the same button when the whole page is drawn again', () => {
    const page = mediaPage();
    control(page, LENGTH, '[data-help]').focus();
    page.renderContent();
    expect(FakeElement.focused).toBe(control(page, LENGTH, '[data-help]'));
  });

  it('goes to the field drawn in place of the one typed in', () => {
    const page = mediaPage();
    const field = '[data-field="media-picture-seconds"]';
    control(page, LENGTH, field).focus();
    page.refreshRow(LENGTH);
    expect(FakeElement.focused).toBe(control(page, LENGTH, field));
  });

  it('stays where it is when another row is drawn', () => {
    const page = mediaPage();
    const help = control(page, LENGTH, '[data-help]');
    help.focus();
    page.refreshRow(QUALITY);
    expect(FakeElement.focused).toBe(help);
  });

  it('goes to the first control of a row drawn in place without the control', () => {
    const page = mediaPage();
    control(page, LINK, '[data-act="test"]').focus();
    busy.now = true;
    page.refreshRow(LINK);
    expect(FakeElement.focused).toBe(control(page, LINK, 'button'));
    expect(FakeElement.focused).toBe(control(page, LINK, '[data-help]'));
  });
});
