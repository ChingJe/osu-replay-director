// End-to-end checks of the appearance: the root carries the theme and layout attributes from
// the start, the settings' Appearance category changes them at once, the choice survives a reload, and the
// display fonts load under the strict Content Security Policy.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1280, height: 720 });
});

afterAll(async () => {
  await launched?.close();
});

/** The root's appearance attributes and the dim given to the stylesheets. */
function rootState(): Promise<Record<string, string | null>> {
  return page.evaluate(() => {
    const root = document.documentElement;
    return {
      theme: root.getAttribute('data-theme'),
      listStyle: root.getAttribute('data-list-style'),
      detailSide: root.getAttribute('data-detail-side'),
      arc: root.getAttribute('data-arc'),
      dim: root.style.getPropertyValue('--backdrop-dim'),
    };
  });
}

/** A token's computed value on the root. */
function token(name: string): Promise<string> {
  return page.evaluate(
    (property) => getComputedStyle(document.documentElement).getPropertyValue(property).trim(),
    name,
  );
}

async function openAppearance(): Promise<void> {
  await page.click('#settings-button');
  await page.click('[data-category="appearance"]');
  await page.waitForSelector('[data-setting="theme"]');
}

/** Sets a range input's value as a user dragging it would. */
async function slide(selector: string, value: number): Promise<void> {
  await page.$eval(
    selector,
    (input, next) => {
      (input as HTMLInputElement).value = String(next);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    },
    value,
  );
}

describe('the appearance', () => {
  it('starts with the default theme and layout on the root', async () => {
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    expect(await rootState()).toEqual({
      theme: 'c',
      listStyle: 'banners',
      detailSide: 'left',
      arc: 'on',
      dim: '0.62',
    });
    expect(await token('--color-bg')).toBe('#0c0c0e');
    expect(await token('--font-display')).toMatch(/^["']Saira Semi Condensed["']/);
  });

  it('changes the theme, the layout and the backdrop at once from the settings', async () => {
    await openAppearance();
    await page.click('[data-segmented="theme"] [data-value="a"]');
    expect((await rootState()).theme).toBe('a');
    expect(await token('--shear')).toBe('-11.31deg');
    // Theme A's own backdrop values show on the sliders.
    expect(await page.inputValue('[data-setting-slider="backdrop-blur"]')).toBe('20');
    expect(await page.inputValue('[data-setting-slider="backdrop-dim"]')).toBe('25');
    expect((await rootState()).dim).toBe('0.25');

    await slide('[data-setting-slider="backdrop-dim"]', 60);
    expect((await rootState()).dim).toBe('0.6');
    await page.click('[data-segmented="list-style"] [data-value="grid"]');
    await page.click('[data-segmented="detail-side"] [data-value="left"]');
    await page.click('[data-switch="arc"]');
    expect(await rootState()).toEqual({
      theme: 'a',
      listStyle: 'grid',
      detailSide: 'left',
      arc: 'off',
      dim: '0.6',
    });

    // The theme's own layout, and its own background values back.
    await page.click('[data-action="theme-layout"]');
    await page.click('[data-action="reset-backdrop"]');
    expect(await rootState()).toEqual({
      theme: 'a',
      listStyle: 'banners',
      detailSide: 'left',
      arc: 'on',
      dim: '0.25',
    });
    expect(await page.getAttribute('[data-switch="arc"]', 'aria-checked')).toBe('true');
  });

  it('keeps each theme its own background values', async () => {
    await slide('[data-setting-slider="backdrop-blur"]', 44);
    await page.click('[data-segmented="theme"] [data-value="c"]');
    expect(await page.inputValue('[data-setting-slider="backdrop-blur"]')).toBe('28');
    expect((await rootState()).dim).toBe('0.62');
    await page.click('[data-segmented="theme"] [data-value="a"]');
    expect(await page.inputValue('[data-setting-slider="backdrop-blur"]')).toBe('44');
  });

  it('loads the display font of each theme', async () => {
    await page.click('[data-segmented="theme"] [data-value="c"]');
    const loaded = await page.evaluate(async () => {
      await Promise.all([
        document.fonts.load("600 16px 'Outfit'"),
        document.fonts.load("600 16px 'Saira Semi Condensed'"),
      ]);
      return {
        outfit: document.fonts.check("600 16px 'Outfit'"),
        saira: document.fonts.check("600 16px 'Saira Semi Condensed'"),
      };
    });
    expect(loaded).toEqual({ outfit: true, saira: true });
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, 'appearance-settings.png') });
  });

  it('remembers the choice after a reload', async () => {
    // A layout other than the defaults, so that only a saved choice gives it back.
    await page.click('[data-segmented="list-style"] [data-value="grid"]');
    await page.click('[data-segmented="detail-side"] [data-value="right"]');
    await page.click('[data-settings="close"]');
    await page.waitForSelector('.settings', { state: 'detached' });
    await page.reload();
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    expect(await rootState()).toEqual({
      theme: 'c',
      listStyle: 'grid',
      detailSide: 'right',
      arc: 'on',
      dim: '0.62',
    });
    expect(await token('--color-bg')).toBe('#0c0c0e');
  });

  it('logs no errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
