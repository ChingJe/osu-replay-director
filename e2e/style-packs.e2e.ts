// End-to-end check of style packs in the studio, on a synthetic map played by Auto: a pack with a
// mistake is refused with the places of its problems and nothing is installed; a sound pack is
// previewed (id, version, author, licence, what it needs), installed and used by the selected
// combo element, its options and info show in the inspector; removing it leaves the element
// drawn in the default style with a warning, and the pack is gone from the picker and the list.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { layoutPresetArchive, sha256Hex } from '../test-support/layout-preset-archives.ts';
import { layoutPresetWithPack } from '../test-support/layout-presets.ts';
import { exampleManifest, stylePackZip } from '../test-support/style-packs.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { openAutoStudio, savedLayout, selectElement } from './studio-elements.ts';
import { savedProjectWhen } from './saved.ts';
import { saveShot } from './shots.ts';

let launched: LaunchedApp;
let page: Page;
let comboId: string;

const PACK_ID = 'example:combo.pop';

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  const combo = (await savedLayout(page)).find((element) => element.type === 'combo');
  comboId = combo!.id;
  await selectElement(page, comboId);
});

afterAll(async () => {
  await launched?.close();
});

/** Opens the file `file` through the "+" next to Style (the open dialog is answered by the test). */
async function importFile(file: string): Promise<void> {
  await answerImportDialog(launched.app, [file]);
  await page.click('[data-studio="import-style-pack"]');
}

describe('style packs', () => {
  it('changes nothing when the open dialog is cancelled', async () => {
    const before = await savedLayout(page);
    await answerImportDialog(launched.app, []);
    await page.click('[data-studio="import-style-pack"]');
    await page.waitForTimeout(500);
    expect(await page.locator('dialog[open]').count()).toBe(0);
    expect(await invoke(page, 'stylePacks.list', {})).toEqual([]);
    expect(await savedLayout(page)).toEqual(before);
  });

  it('refuses a pack with mistakes, listing where each is, and installs nothing', async () => {
    const manifest = exampleManifest('combo-pop');
    (manifest.params as Record<string, unknown>[])[0]!.default = 500;
    (manifest.root as Record<string, unknown>[])[0]!.x = 'nonsense';
    const file = path.join(launched.tempDir, 'broken.ordstyle');
    await writeFile(file, stylePackZip(manifest));
    await importFile(file);
    await page.waitForSelector('dialog[data-dialog="style-pack-refused"][open]');
    const lines = await page.locator('[data-field="pack-errors"] li').allTextContents();
    expect(lines).toEqual([
      'params[0].default: 500 is outside 32–90',
      'root[0].x: "nonsense" is not a value a style pack can read',
    ]);
    await saveShot(page, 'style-pack-refused');
    await page.click('dialog[data-dialog="style-pack-refused"] [data-action="cancel"]');
    expect(await invoke(page, 'stylePacks.list', {})).toEqual([]);
    expect(await page.locator('[data-studio="pack-styles"]').count()).toBe(0);
  });

  it('shows what a sound pack holds, installs it and uses it for the element', async () => {
    const file = path.join(launched.tempDir, 'pop.ordstyle');
    await writeFile(file, stylePackZip(exampleManifest('combo-pop')));
    await importFile(file);
    await page.waitForSelector('dialog[data-dialog="style-pack-install"][open]');
    const summary = (await page.textContent('[data-field="pack-summary"]'))!;
    for (const text of [PACK_ID, '1.0.0', 'example', 'CC0-1.0', 'hits', 'combo']) {
      expect(summary).toContain(text);
    }
    await saveShot(page, 'style-pack-install');
    await page.click('dialog[data-dialog="style-pack-install"] [data-action="confirm"]');
    await page.waitForSelector(`[data-style="${PACK_ID}"][aria-pressed="true"]`);
    const saved = await savedProjectWhen(page, (project) =>
      project.project.layout.elements.some((element) => element.styleId === PACK_ID),
    );
    const element = saved.project.layout.elements.find((entry) => entry.id === comboId)!;
    expect(element.options).toMatchObject({ size: 64, pop: 1.2, label: true });
    expect((await invoke(page, 'stylePacks.list', {})).map((pack) => pack.manifest.id)).toEqual([
      PACK_ID,
    ]);
    // The inspector: the options of the pack and its info.
    await page.waitForSelector('[data-studio="remove-style-pack"]');
    const inspector = (await page.textContent('[data-studio="inspector"]'))!;
    for (const text of ['Text size', 'Pop scale', 'Reset options', 'Pack', 'CC0-1.0', 'Needs']) {
      expect(inspector).toContain(text);
    }
    await saveShot(page, 'style-pack-used');
  });
});

describe('folding the style picker', () => {
  const tiles = '[data-studio="style-picker"] [data-style]';

  it('shows only the style in use, and stays folded for another element of the type', async () => {
    expect(await page.locator(tiles).count()).toBeGreaterThan(1);
    await page.click('[data-studio="fold-style"]');
    await page.waitForFunction(
      (selector) => document.querySelectorAll(selector).length === 1,
      tiles,
    );
    expect(await page.getAttribute('[data-studio="fold-style"]', 'aria-expanded')).toBe('false');
    expect(await page.getAttribute(tiles, 'data-style')).toBe(PACK_ID);
    expect(await page.getAttribute(tiles, 'aria-pressed')).toBe('true');
    await saveShot(page, 'style-picker-folded');
    // Another combo element, in the type's default style: the picker is folded for the type.
    await page.click('[data-tab="elements"]');
    await page.click('[data-add="combo"]');
    await selectElement(page, 'combo');
    await page.waitForFunction(
      (selector) => document.querySelectorAll(selector).length === 1,
      tiles,
    );
    expect(await page.getAttribute('[data-studio="fold-style"]', 'aria-expanded')).toBe('false');
    expect(await page.getAttribute(tiles, 'data-style')).toBe('builtin:combo.classic');
    // Opened again it shows every style, and that is remembered too.
    await page.click('[data-studio="fold-style"]');
    expect(await page.locator(tiles).count()).toBeGreaterThan(1);
    await selectElement(page, comboId);
    expect(await page.getAttribute('[data-studio="fold-style"]', 'aria-expanded')).toBe('true');
    await page.waitForSelector(`[data-style="${PACK_ID}"][aria-pressed="true"]`);
  });

  it('folds the group of installed packs, which keeps showing the pack in use', async () => {
    expect(await page.getAttribute('[data-studio="fold-style-packs"]', 'aria-expanded')).toBe(
      'true',
    );
    await page.click('[data-studio="fold-style-packs"]');
    expect(await page.getAttribute('[data-studio="fold-style-packs"]', 'aria-expanded')).toBe(
      'false',
    );
    expect(await page.getAttribute('[data-studio="pack-styles"] [data-style]', 'data-style')).toBe(
      PACK_ID,
    );
    await page.click('[data-studio="fold-style-packs"]');
    expect(await page.getAttribute('[data-studio="fold-style-packs"]', 'aria-expanded')).toBe(
      'true',
    );
  });
});

describe('removing a pack', () => {
  it('leaves the element drawn in the default style, with a warning', async () => {
    await page.waitForSelector(`[data-style="${PACK_ID}"][aria-pressed="true"]`);
    await page.click('[data-studio="remove-style-pack"]');
    // The element uses it: the user is asked, and told what falls back.
    await page.waitForSelector('dialog[data-dialog="style-pack-remove"][open]');
    expect(await page.textContent('dialog[data-dialog="style-pack-remove"]')).toContain(
      'will fall back to the default style',
    );
    await page.click('dialog[data-dialog="style-pack-remove"] [data-action="confirm"]');
    await page.waitForSelector('.studio-problem');
    expect(await page.textContent('.studio-problem')).toContain(PACK_ID);
    expect(await page.locator('[data-studio="pack-styles"]').count()).toBe(0);
    expect(await invoke(page, 'stylePacks.list', {})).toEqual([]);
    // The element still names the pack: installing it again brings it back.
    const element = (await savedLayout(page)).find((entry) => entry.id === comboId)!;
    expect(element.styleId).toBe(PACK_ID);
    await saveShot(page, 'style-pack-removed');
  });
});

describe('a layout preset file that carries a pack the app does not have', () => {
  it('installs it on import and keeps the pack style on the element in the project', async () => {
    expect(await invoke(page, 'stylePacks.list', {})).toEqual([]);
    const zip = stylePackZip(exampleManifest('combo-pop', '1.2.0'));
    const preset = layoutPresetWithPack({ id: PACK_ID, version: '1.2.0', sha256: sha256Hex(zip) });
    // Only the layout part, so that nothing else of the player changes.
    const layoutOnly = { ...preset, parts: { layout: preset.parts.layout } };
    const file = path.join(launched.tempDir, 'with-pack.ordlayout');
    await writeFile(
      file,
      layoutPresetArchive(layoutOnly, new Map(), [], new Map([[sha256Hex(zip), zip]])),
    );
    await page.click('[data-tab="layouts"]');
    await answerImportDialog(launched.app, [file]);
    await page.click('[data-studio="import-layout-preset"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-import"][open]');
    const packs = (await page.textContent('[data-field="style-packs"]'))!;
    expect(packs).toContain('Pop counter');
    expect(packs).toContain('Will be installed');
    // Nothing is installed before Import.
    expect(await invoke(page, 'stylePacks.list', {})).toEqual([]);
    await page.check('[data-field="mode-merge"]');
    await page.click('dialog[data-dialog="layout-preset-import"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-import"]', { state: 'detached' });
    expect((await invoke(page, 'stylePacks.list', {})).map((pack) => pack.manifest.id)).toEqual([
      PACK_ID,
    ]);
    // The page's registry had the pack when the layout was applied: the element keeps its style.
    const saved = await savedProjectWhen(page, (project) =>
      project.project.layout.elements.some(
        (element) => element.id === 'pack-1' && element.styleId === PACK_ID,
      ),
    );
    const element = saved.project.layout.elements.find((entry) => entry.id === 'pack-1')!;
    expect(element.type).toBe('combo');
  });
});
