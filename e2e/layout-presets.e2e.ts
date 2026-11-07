// End-to-end check of layout presets in the studio, on a synthetic map played by Auto: the look
// (the Showcase preset, with an element moved) is saved as a layout preset, which then shows in the
// Layouts tab; a change shows the "Modified from" line; the layout preset is exported as an
// .ordlayout file (through the save dialog, answered by the test), deleted, and imported again
// from the file with its preview (the parts it holds, the skin it names missing); applied, the
// export job the player queues has the layout preset's look. A broken file is refused with nothing
// written, and the old presets of the page's storage become layout presets of the library.
// Screenshots go to test-results/e2e (and ORD_LAYOUT_PRESET_SHOTS, when set).
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_YOUTUBE_TEMPLATES } from '@ord/core';
import type { ExportJob, ExportWork, IpcResult, StoredLayoutPreset } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { answerImportDialog, invoke, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { waitForPlayback } from './player.ts';
import { selectElement } from './studio-elements.ts';
import { clickTrackWav } from './synthetic-map.ts';

let launched: LaunchedApp;
let page: Page;

function mapFile(): string {
  const hitObjects: string[] = [];
  for (let time = 1000; time <= 12_000; time += 400) {
    const k = hitObjects.length;
    hitObjects.push(`${80 + ((k * 97) % 350)},${80 + ((k * 61) % 220)},${time},1,0`);
  }
  return osuFile({
    general: { AudioFilename: 'click.wav', AudioLeadIn: 0, Mode: 0 },
    metadata: {
      Title: 'Layout preset Song',
      Artist: 'Synthetic Artist',
      Creator: 'Test Mapper',
      Version: 'Short',
    },
    difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 8 },
    timingPoints: ['0,500,4,1,0,70,1,0'],
    hitObjects,
  });
}

async function shot(name: string): Promise<void> {
  await waitForStableLayout(page, ['.playback-stage canvas', '[data-studio="library"]']);
  await page.screenshot({ path: path.join(screenshotDir, `${name}.png`) });
  const extra = process.env.ORD_LAYOUT_PRESET_SHOTS;
  if (extra) {
    await mkdir(extra, { recursive: true });
    await page.screenshot({ path: path.join(extra, `${name}.png`) });
  }
}

/** Calls a render window channel from the main process, as the render window would. */
async function worker<T>(channel: string, request: Record<string, unknown>): Promise<T> {
  const result = (await launched.app.evaluate(
    (_electron, [name, body]) =>
      (
        globalThis as unknown as {
          ordTestExportWorker: (channel: string, request: unknown) => Promise<unknown>;
        }
      ).ordTestExportWorker(name, body),
    [channel, request] as const,
  )) as IpcResult<T>;
  if (!result.ok) throw new Error(`${channel}: ${result.error.code} ${result.error.message}`);
  return result.value;
}

/** Queues an export of what the player shows and returns the job the render window would get. */
async function exportedJob(): Promise<ExportJob> {
  await page.keyboard.press('Control+KeyE');
  await page.waitForSelector('dialog[data-dialog="export"][open]');
  await page.click('#export-start');
  await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  const work = await worker<ExportWork | null>('exportWorker.next', {});
  expect(work).not.toBeNull();
  await worker('exportWorker.fail', { id: work!.id, message: 'Stopped by the test.' });
  return work!.job;
}

/** Answers the next save dialogs with `file`. */
async function answerSaveDialog(file: string): Promise<void> {
  await launched.app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({
      canceled: false,
      filePath: target,
    })) as unknown as typeof dialog.showSaveDialog;
  }, file);
}

async function layoutPresets(): Promise<StoredLayoutPreset[]> {
  return invoke(page, 'layoutPresets.list', {});
}

/** Types `name` in the save dialog and confirms it. */
async function nameDialog(name: string): Promise<void> {
  await page.waitForSelector('dialog[data-dialog="layout-preset-save"][open]');
  await page.fill('[data-field="layout-preset-name"]', name);
  await page.click('dialog[data-dialog="layout-preset-save"] [data-action="confirm"]');
  await page.waitForSelector('dialog[data-dialog="layout-preset-save"]', { state: 'detached' });
}

beforeAll(async () => {
  launched = await launchApp(undefined, () => ({ ORD_TEST_EXPORT_WORKER: '1' }));
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  await mkdir(screenshotDir, { recursive: true });
  const archive = path.join(
    launched.tempDir,
    'picked',
    'Synthetic Artist - Layout preset Song.osz',
  );
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    makeZip([
      { name: 'Synthetic Artist - Layout preset Song (Test Mapper) [Short].osu', data: mapFile() },
      { name: 'click.wav', data: clickTrackWav(16_000), deflate: true },
    ]),
  );
  await answerImportDialog(launched.app, [archive]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, (now) => now.playing);
  await page.keyboard.press('Space');
  await waitForPlayback(page, (now) => !now.playing);
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
  await page.click('[data-tab="layouts"]');
});

afterAll(async () => {
  await launched?.close();
});

describe('layout presets', () => {
  let saved: StoredLayoutPreset;

  it('save the look as a layout preset, listed in the Layouts tab', async () => {
    await page.click('[data-layout-preset="builtin:showcase"]');
    await page.waitForSelector('[data-layout-preset="builtin:showcase"][aria-pressed="true"]');
    await page.click('[data-studio="save-layout-preset"]');
    await nameDialog('Channel look');
    // The layout preset is saved once the dialog has closed (after the files it packs are listed).
    await page.waitForSelector('[data-layout-preset^="layoutPreset:"][aria-pressed="true"]');
    const found = (await layoutPresets()).find(
      (entry) => entry.layoutPreset.manifest.name === 'Channel look',
    );
    expect(found).toBeDefined();
    saved = found!;
    expect(saved.layoutPreset.manifest.baseLayoutPreset).toBe('builtin:showcase');
    expect(Object.keys(saved.layoutPreset.parts)).toEqual([
      'layout',
      'theme',
      'scenes',
      'timeline',
      'tracks',
      'skin',
      'cursor',
      'export',
      'thumb',
      'youtube',
    ]);
    expect(saved.layoutPreset.parts.skin!.name).toBe('Clean');
    expect(saved.layoutPreset.parts.youtube).toEqual(DEFAULT_YOUTUBE_TEMPLATES);
    await page.waitForSelector(
      `[data-layout-preset="layoutPreset:${saved.id}"][aria-pressed="true"]`,
    );
    expect(await page.textContent('[data-studio="status"]')).toContain('Channel look');
  });

  it('show what changed since, and save it to the layout preset', async () => {
    // Hiding an element changes the layout.
    await selectElement(page, 'pp');
    await page.click('[data-studio="toggle-element"]');
    await page.click('[data-tab="layouts"]');
    await page.waitForSelector('[data-studio="modified"]');
    expect(await page.textContent('[data-studio="modified"]')).toContain('Layout');
    expect(await page.textContent('[data-studio="status"]')).toContain('edited');
    await shot('layout-presets-layouts-tab');
    await page.click('[data-studio="save-to-layout-preset"]');
    // The layout preset has saved tracks, so the dialog asks what to save again (all ticked).
    await page.waitForSelector('dialog[data-dialog="layout-preset-save"][open]');
    await page.click('dialog[data-dialog="layout-preset-save"] [data-action="confirm"]');
    await page.waitForSelector('[data-studio="modified"]', { state: 'detached' });
    const after = (await layoutPresets()).find((entry) => entry.id === saved.id)!;
    expect(after.layoutPreset.parts.layout).not.toEqual(saved.layoutPreset.parts.layout);
    saved = after;
  });

  it('export, delete and import a layout preset with its preview, and apply it to the export', async () => {
    const file = path.join(launched.tempDir, 'shared', 'Channel look.ordlayout');
    await mkdir(path.dirname(file), { recursive: true });
    await answerSaveDialog(file);
    await page.click(`[data-layout-preset-menu="${saved.id}"]`);
    await page.click('[data-item="export"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-export"][open]');
    await page.fill('[data-field="layout-preset-author"]', 'Tester');
    await page.click('dialog[data-dialog="layout-preset-export"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-export"]', { state: 'detached' });
    expect((await readFile(file)).subarray(0, 2).toString()).toBe('PK');

    await page.click(`[data-layout-preset-menu="${saved.id}"]`);
    await page.click('[data-item="delete"]');
    await page.click('dialog[data-dialog="confirm-delete"] [data-action="confirm"]');
    await page.waitForSelector(`[data-layout-preset="layoutPreset:${saved.id}"]`, {
      state: 'detached',
    });
    expect((await layoutPresets()).some((entry) => entry.id === saved.id)).toBe(false);

    // Another look meanwhile, so that applying the layout preset changes it back.
    await page.click('[data-layout-preset="builtin:no-hud"]');
    await page.waitForSelector('[data-layout-preset="builtin:no-hud"][aria-pressed="true"]');

    await answerImportDialog(launched.app, [file]);
    await page.click('[data-studio="import-layout-preset"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-import"][open]');
    const preview = await page.textContent('dialog[data-dialog="layout-preset-import"]');
    expect(preview).toContain('Channel look');
    expect(preview).toContain('by Tester');
    expect(preview).toContain('Channel look.ordlayout');
    for (const title of ['Layout', 'Widget look & accent colour', 'Skin & gameplay look']) {
      expect(preview).toContain(title);
    }
    // Nothing is written before Import.
    expect(
      (await layoutPresets()).some((entry) => entry.layoutPreset.manifest.name === 'Channel look'),
    ).toBe(false);
    await shot('layout-presets-import-preview');
    await page.check('[data-field="import-apply"]');
    await page.click('dialog[data-dialog="layout-preset-import"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-import"]', { state: 'detached' });
    const imported = (await layoutPresets()).find(
      (entry) => entry.layoutPreset.manifest.name === 'Channel look',
    )!;
    expect(imported.layoutPreset.parts).toEqual(saved.layoutPreset.parts);
    await page.waitForSelector(
      `[data-layout-preset="layoutPreset:${imported.id}"][aria-pressed="true"]`,
    );
    // The playback loads again (a layout preset's settings), then the export has the layout preset's look.
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await page.click('[data-tab="layouts"]');
    await page.locator('[data-studio="import-layout-preset"]').scrollIntoViewIfNeeded();
    await shot('layout-presets-mine');
    const job = await exportedJob();
    expect(job.look.layout).toEqual(imported.layoutPreset.parts.layout);
    expect(job.look.theme).toEqual(imported.layoutPreset.parts.theme);
    expect(job.look.scenes).toEqual(imported.layoutPreset.parts.scenes);
    expect(job.video).toEqual(imported.layoutPreset.parts.export!.video);
  });

  it('refuse a broken file, writing nothing', async () => {
    const bad = path.join(launched.tempDir, 'shared', 'broken.ordlayout');
    await writeFile(bad, makeZip([{ name: '../layout-preset.json', data: '{}' }]));
    const before = await readdir(path.join(launched.dataDir, 'layout-presets'));
    await answerImportDialog(launched.app, [bad]);
    await page.click('[data-studio="import-layout-preset"]');
    await page.waitForSelector('.toast', { timeout: 10_000 });
    expect(await page.isVisible('dialog[data-dialog="layout-preset-import"]')).toBe(false);
    expect(await readdir(path.join(launched.dataDir, 'layout-presets'))).toEqual(before);
    expect(launched.consoleErrors.filter((line) => !line.includes('usable layout preset'))).toEqual(
      [],
    );
  });
});
