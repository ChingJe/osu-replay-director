/** The switch of the settings that says whether deleting asks first. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import { BUILDERS } from '../src/settings/settings-builders.ts';
import type { SettingsContext } from '../src/settings/settings-context.ts';
import { SETTING_ROWS } from '../src/settings/setting-rows.ts';
import { installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

afterEach(() => vi.unstubAllGlobals());

describe('Ask before deleting', () => {
  it('is a row of the Library category that names what it covers', () => {
    const row = SETTING_ROWS.find((entry) => entry.id === 'ask-before-deleting')!;
    expect(row.category).toBe('library');
    for (const covered of ['projects', 'imported', 'trash'])
      expect(row.description).toContain(covered);
  });

  it('shows and changes the value the delete questions read, and nothing else', () => {
    installFakeDom();
    let prefs: Prefs = DEFAULT_PREFS;
    const ctx = {
      prefs: () => prefs,
      update: (patch: Partial<Prefs>) => {
        prefs = { ...prefs, ...patch };
      },
    } as unknown as SettingsContext;
    const control = (): FakeElement =>
      (BUILDERS['ask-before-deleting']!.build(ctx) as unknown as FakeElement).querySelector(
        '[role="switch"]',
      )!;
    const first = control();
    expect(first.getAttribute('aria-checked')).toBe('true');
    first.click();
    expect(prefs).toEqual({
      ...DEFAULT_PREFS,
      library: { ...DEFAULT_PREFS.library, confirmDelete: false },
    });
    // What "Don't ask again" stored is what the page shows when it opens.
    const again = control();
    expect(again.getAttribute('aria-checked')).toBe('false');
    again.click();
    expect(prefs).toEqual(DEFAULT_PREFS);
  });
});
