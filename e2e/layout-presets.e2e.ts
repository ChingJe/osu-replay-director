// End-to-end check of layout presets in the studio, on a synthetic map played by Auto: the look
// (the Showcase preset, with an element moved) is saved as a layout preset, which then shows in the
// Layouts tab; a change shows the "Modified from" line, and saving to the layout preset is one
// click; saving under a name the user's layout preset has replaces it; applying a layout preset to
// a project whose HUD clips were trimmed and cut changes their look and not their times; a set's preset gives the thumbnail that set's style; the layout preset is exported as an
// .ordlayout file (through the save dialog, answered by the test), deleted, and imported again
// from the file with its preview (the parts it holds, the skin it names missing); applied, the
// export job the player queues has the layout preset's look. A broken file is refused with nothing
// written.
// Screenshots go to test-results/e2e.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BUILTIN_LAYOUT_PRESETS, DEFAULT_YOUTUBE_TEMPLATES } from '@ord/core';
import type { ExportJob, ExportWork, IpcResult, StoredLayoutPreset } from '@ord/core';
import { cardClipsOf, elementClipsOf } from '@ord/core/edit';
import type { TimelineEdit } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { crowdedLayoutPreset } from '../test-support/layout-presets.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { answerImportDialog, invoke, launchApp, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { elementLooksOf } from './edit-timeline.ts';
import { savedClipIdsOfType, savedElementClips } from './studio-elements.ts';
import { clickTrackWav } from './synthetic-map.ts';
import { dragOver, letGo, pickUpFiles } from './drop-files.ts';
import { saveShot } from './shots.ts';
import { BOARD_DATA_DEFAULTS, layoutPresetNamed, savedProject, savedProjectWhen } from './saved.ts';
import { savedWhen } from './timeline-parts.ts';
import { settledBox, stillBox } from './layout.ts';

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

const shot = (name: string): Promise<unknown> =>
  saveShot(page, name, { stable: ['.playback-stage canvas', '[data-studio="library"]'] });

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
    saved = await layoutPresetNamed(page, 'Channel look');
    expect(saved.layoutPreset.manifest.baseLayoutPreset).toBe('builtin:showcase');
    expect(Object.keys(saved.layoutPreset.parts)).toEqual([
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
    // Turning off the pp clip changes the tracks.
    const [pp] = await savedClipIdsOfType(page, 'pp');
    const refused = await page.evaluate(
      (id) => window.__ordTestEdit!({ op: 'setEnabled', clips: [id], enabled: false, alone: true }),
      pp!,
    );
    expect(refused).toBeNull();
    await page.click('[data-tab="layouts"]');
    await page.waitForSelector('[data-studio="modified"]');
    expect(await page.textContent('[data-studio="modified"]')).toContain('Elements & tracks');
    expect(await page.textContent('[data-studio="status"]')).toContain('Modified');
    await shot('layout-presets-layouts-tab');
    await page.click('[data-studio="save-to-layout-preset"]');
    // One click: no dialog asks what to save.
    await page.waitForSelector('[data-studio="modified"]', { state: 'detached' });
    expect(await page.isVisible('dialog[open]')).toBe(false);
    const after = (await layoutPresets()).find((entry) => entry.id === saved.id)!;
    expect(after.layoutPreset.parts.tracks).not.toEqual(saved.layoutPreset.parts.tracks);
    saved = after;
  });

  it('replace the layout preset that has the name typed, keeping its id', async () => {
    const before = await layoutPresets();
    // A change to save: the pp clip is on again.
    const [pp] = await savedClipIdsOfType(page, 'pp');
    await page.evaluate(
      (id) => window.__ordTestEdit!({ op: 'setEnabled', clips: [id], enabled: true, alone: true }),
      pp!,
    );
    await page.waitForSelector('[data-studio="modified"]');
    await page.click('[data-studio="save-as-new"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-save"][open]');
    // An empty name has nothing to replace either.
    await page.fill('[data-field="layout-preset-name"]', '');
    expect(await page.isVisible('[data-save-note="replace"]')).toBe(false);
    const confirm = 'dialog[data-dialog="layout-preset-save"] [data-action="confirm"]';
    await page.fill('[data-field="layout-preset-name"]', 'Brand new');
    expect(await page.textContent(confirm)).toBe('Save');
    expect(await page.isVisible('[data-save-note="replace"]')).toBe(false);
    // A built-in name does not count: nothing of the user's is replaced.
    await page.fill('[data-field="layout-preset-name"]', 'Showcase');
    expect(await page.textContent(confirm)).toBe('Save');
    expect(await page.isVisible('[data-save-note="replace"]')).toBe(false);
    // The user's own, in other letters and with spaces around it, does.
    await page.fill('[data-field="layout-preset-name"]', '  channel LOOK ');
    expect(await page.textContent(confirm)).toBe('Replace');
    expect(await page.isVisible('[data-save-note="replace"]')).toBe(true);
    await shot('layout-presets-save-replace');
    await page.click(confirm);
    await page.waitForSelector('dialog[data-dialog="layout-preset-save"]', { state: 'detached' });
    await page.waitForSelector('[data-studio="modified"]', { state: 'detached' });
    const after = await layoutPresets();
    expect(after.map((entry) => entry.id).sort()).toEqual(before.map((entry) => entry.id).sort());
    const replaced = after.find((entry) => entry.id === saved.id)!;
    expect(replaced.layoutPreset.manifest.name).toBe('channel LOOK');
    expect(replaced.layoutPreset.parts.tracks).not.toEqual(saved.layoutPreset.parts.tracks);
    saved = replaced;
    // Back to the name it had.
    await page.click(`[data-layout-preset-menu="${saved.id}"]`);
    await page.click('[data-item="rename"]');
    await page.fill('[data-field="layout-preset-name"]', 'Channel look');
    await page.click('dialog[data-dialog="layout-preset-name"] [data-action="confirm"]');
    await page.waitForFunction(() =>
      document.querySelector('[data-studio="status"]')?.textContent?.includes('Channel look'),
    );
  });

  it('gives the thumbnail the style of a set’s preset, and leaves it alone for the others', async () => {
    const thumbnailStyle = async (id: string) =>
      (
        await savedProjectWhen(
          page,
          (saved) => (saved.project.thumbnail as { styleId: string }).styleId === id,
        )
      ).project.thumbnail as { styleId: string; options: unknown; layers: unknown[] };
    for (const set of ['arc', 'block', 'hairline', 'arcade']) {
      await page.click(`[data-layout-preset="builtin:${set}"]`);
      await page.waitForSelector(`[data-layout-preset="builtin:${set}"][aria-pressed="true"]`);
      const thumbnail = await thumbnailStyle(`builtin:thumbnail.${set}`);
      expect(thumbnail.options).toEqual({ accent: 'accent', modsSize: 72, ...BOARD_DATA_DEFAULTS });
      expect(thumbnail.layers).toEqual([]);
    }
    // Stable+ has none of its own: the thumbnail stays in the style the last preset gave.
    await page.click('[data-layout-preset="builtin:stable-plus"]');
    await page.waitForSelector('[data-layout-preset="builtin:stable-plus"][aria-pressed="true"]');
    // The saved project follows Stable+ (so the check below can fail), and its thumbnail is the
    // arcade one still.
    const afterStablePlus = await savedProjectWhen(
      page,
      (saved) => saved.project.layoutPresetId === 'builtin:stable-plus',
    );
    expect((afterStablePlus.project.thumbnail as { styleId: string }).styleId).toBe(
      'builtin:thumbnail.arcade',
    );
  });

  it('apply a layout preset to a project with trimmed and cut HUD clips, keeping their times', async () => {
    await page.click('[data-layout-preset="builtin:stable-plus"]');
    await page.waitForSelector('[data-layout-preset="builtin:stable-plus"][aria-pressed="true"]');
    const ppClips = async () =>
      (await savedElementClips(page)).filter((clip) => clip.type === 'pp');
    const [pp] = await ppClips();
    // Cut the pp clip in two, then trim the end of the first half and the start of the second.
    const cutAt = pp!.start + 4000;
    const cut: TimelineEdit = { op: 'split', clips: [pp!.id], at: cutAt, alone: true };
    const trim: TimelineEdit = {
      op: 'trim',
      clips: [pp!.id],
      edge: 'end',
      to: pp!.start + 3000,
      alone: true,
    };
    for (const edit of [cut, trim]) {
      expect(await page.evaluate((e) => window.__ordTestEdit!(e), edit)).toBeNull();
    }
    const trimmed = await ppClips();
    expect(trimmed).toHaveLength(2);
    const times = trimmed.map((clip) => [clip.id, clip.start, clip.duration]);
    const showcase = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === 'builtin:showcase')!;
    const wanted = showcase.parts.tracks.video
      .flatMap((track) => ('clips' in track ? track.clips : []))
      .find((clip) => clip.type === 'pp')!;
    expect(trimmed[0]!.transform.rect).not.toEqual(wanted.transform.rect);
    await page.click('[data-tab="layouts"]');
    await page.click('[data-layout-preset="builtin:showcase"]');
    await page.waitForSelector('[data-layout-preset="builtin:showcase"][aria-pressed="true"]');
    const after = await until(ppClips, (found) => {
      return found[0]?.transform.rect?.x === wanted.transform.rect?.x;
    });
    // The times and the cut are the user's; the look is Showcase's.
    expect(after.map((clip) => [clip.id, clip.start, clip.duration])).toEqual(times);
    for (const clip of after) {
      expect([clip.styleId, clip.options, clip.anchor, clip.transform.rect]).toEqual([
        wanted.styleId,
        wanted.options,
        wanted.anchor,
        wanted.transform.rect,
      ]);
    }
    // The status line says what the application did.
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.toast')].some((toast) =>
        toast.textContent?.includes('Applied Showcase'),
      ),
    );
    // It is one step: undo gives the cut project back.
    await page.keyboard.press('Control+KeyZ');
    const undone = await until(ppClips, (found) => {
      return found[0]?.transform.rect?.x === trimmed[0]!.transform.rect?.x;
    });
    expect(undone.map((clip) => [clip.id, clip.start, clip.duration])).toEqual(times);
  });

  it('apply asks once, with the parts folded away, and Revert keeps the cuts', async () => {
    await page.click('[data-layout-preset="builtin:showcase"]');
    await page.waitForSelector('[data-layout-preset="builtin:showcase"][aria-pressed="true"]');
    const ppClips = async () =>
      (await savedElementClips(page)).filter((clip) => clip.type === 'pp');
    const times = (await ppClips()).map((clip) => [clip.id, clip.start, clip.duration]);
    await page.click(`[data-layout-preset-menu="${saved.id}"]`);
    await page.click('[data-item="apply"]');
    const dialog = 'dialog[data-dialog="layout-preset-apply"]';
    await page.waitForSelector(`${dialog}[open]`);
    expect(await page.textContent(dialog)).toContain('Apply “Channel look”?');
    expect(await page.textContent(dialog)).toContain('Your clips keep their times');
    const block = page.locator(`${dialog} [data-parts-block]`);
    expect(await block.getAttribute('open')).toBeNull();
    expect(await page.textContent(`${dialog} [data-action="confirm"]`)).toBe('Apply');
    await shot('layout-presets-apply-confirm');
    await block.locator('summary').click();
    // The colours belong to the clips, the cards and the thumbnail: no part of their own.
    expect(await page.locator(`${dialog} [data-part-row]`).count()).toBe(8);
    expect(await page.locator(`${dialog} [data-part="theme"]`).count()).toBe(0);
    expect(await page.textContent(dialog)).not.toContain('Widget look');
    await page.setChecked(`${dialog} [data-part="youtube"]`, false);
    expect(await page.textContent(`${dialog} [data-action="confirm"]`)).toMatch(
      /^Apply \d+ parts$/,
    );
    await page.setChecked(`${dialog} [data-part="youtube"]`, true);
    await page.click(`${dialog} [data-action="confirm"]`);
    await page.waitForSelector(dialog, { state: 'detached' });
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.toast')].some((toast) =>
        toast.textContent?.includes('Applied 8 parts of Channel look'),
      ),
    );
    // Every part was applied: the project is now one made with the layout preset.
    await page.waitForSelector(
      `[data-layout-preset="layoutPreset:${saved.id}"][aria-pressed="true"]`,
    );
    expect((await ppClips()).map((clip) => [clip.id, clip.start, clip.duration])).toEqual(times);
    // The layout preset the project was made with is the one chosen in the list.
    await page.click(`[data-layout-preset="layoutPreset:${saved.id}"]`);
    await page.waitForSelector(
      `[data-layout-preset="layoutPreset:${saved.id}"][aria-pressed="true"]`,
    );
    // Changed since: Revert applies the layout preset again, in one step, keeping the cuts.
    const [first] = await ppClips();
    await page.evaluate(
      (id) =>
        window.__ordTestEdit!({
          op: 'setLook',
          clips: [id],
          option: { key: 'showFc', value: false },
        }),
      first!.id,
    );
    await page.waitForSelector('[data-studio="modified"]');
    await page.click('[data-studio="revert-layout-preset"]');
    // The look is the layout preset's again, and the cuts are still the user's (so the project is
    // still a change from the layout preset: its tracks have more clips).
    const savedPp = saved.layoutPreset.parts
      .tracks!.video.flatMap((track) => ('clips' in track ? track.clips : []))
      .find((clip) => clip.type === 'pp')!;
    await until(ppClips, (found) => found[0]?.options.showFc === savedPp.options.showFc);
    expect((await ppClips()).map((clip) => [clip.id, clip.start, clip.duration])).toEqual(times);
  });

  it('export, delete and import a layout preset with its preview, and apply it to the export', async () => {
    const file = path.join(launched.tempDir, 'shared', 'Channel look.ordlayout');
    await mkdir(path.dirname(file), { recursive: true });
    await answerSaveDialog(file);
    await page.click(`[data-layout-preset-menu="${saved.id}"]`);
    await page.click('[data-item="export"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-export"][open]');
    // One question (the author) and one click; the parts are folded away.
    expect(
      await page
        .locator('dialog[data-dialog="layout-preset-export"] [data-parts-block]')
        .getAttribute('open'),
    ).toBeNull();
    await page.fill('[data-field="layout-preset-author"]', 'Tester');
    await shot('layout-presets-export-dialog');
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
    for (const title of ['Elements & tracks', 'Skin & gameplay look']) {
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
    const imported = await layoutPresetNamed(page, 'Channel look');
    expect(imported.layoutPreset.parts).toEqual(saved.layoutPreset.parts);
    await page.waitForSelector(
      `[data-layout-preset="layoutPreset:${imported.id}"][aria-pressed="true"]`,
    );
    // The playback loads again (a layout preset's settings), then the export has the layout preset's look.
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await page.click('[data-tab="layouts"]');
    await settledBox(page.locator('[data-studio="import-layout-preset"]'));
    await shot('layout-presets-mine');
    const job = await exportedJob();
    const savedClips = imported.layoutPreset.parts.tracks!.video.flatMap((track) =>
      'clips' in track ? track.clips : [],
    );
    expect(
      elementLooksOf(job).map(({ type, styleId, options }) => ({ type, styleId, options })),
    ).toEqual(savedClips.map(({ type, styleId, options }) => ({ type, styleId, options })));
    // Every clip of the layout preset carries its own theme into the job.
    expect(elementClipsOf(job.timeline).map((clip) => clip.theme)).toEqual(
      savedClips.map((clip) => clip.theme),
    );
    for (const card of cardClipsOf(job.timeline)) {
      const saved = imported.layoutPreset.parts.scenes![card.scene]![0]!;
      // The job's options are complete; the layout preset's only the ones it names.
      expect(card.styleId).toBe(saved.styleId);
      expect(card.options).toMatchObject(saved.options);
      expect(card.theme).toEqual(saved.theme);
    }
    expect(job.video).toEqual(imported.layoutPreset.parts.export!.video);
  });

  it('show the Modified box for a built-in layout preset, saving as new or reverting', async () => {
    await page.click('[data-tab="layouts"]');
    await page.click('[data-layout-preset="builtin:showcase"]');
    await page.waitForSelector('[data-layout-preset="builtin:showcase"][aria-pressed="true"]');
    expect(await page.isVisible('[data-studio="modified"]')).toBe(false);
    // Changing the look of a clip is a change from the built-in layout preset.
    const [pp] = await savedClipIdsOfType(page, 'pp');
    const refused = await page.evaluate(
      (id) =>
        window.__ordTestEdit!({
          op: 'setLook',
          clips: [id],
          styleId: 'builtin:pp.classic',
        }),
      pp!,
    );
    expect(refused).toBeNull();
    await page.waitForSelector('[data-studio="modified"]');
    expect(await page.textContent('[data-studio="modified"]')).toContain('“Showcase”');
    expect(await page.textContent('[data-studio="status"]')).toContain('Modified');
    // A built-in layout preset cannot be written over: Save to layout preset opens Save as new.
    await page.click('[data-studio="save-to-layout-preset"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-save"][open]');
    await page.click('dialog[data-dialog="layout-preset-save"] [data-action="cancel"]');
    await page.waitForSelector('dialog[data-dialog="layout-preset-save"]', { state: 'detached' });
    await page.click('[data-studio="revert-layout-preset"]');
    await page.waitForSelector('[data-studio="modified"]', { state: 'detached' });
    expect(await page.textContent('[data-studio="status"]')).not.toContain('Modified');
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

  it('light the panel while a file is dragged over the Layouts tab, and end the marks at the drop', async () => {
    const file = path.join(launched.tempDir, 'shared', 'drag-me.ordlayout');
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, makeZip([{ name: '../layout-preset.json', data: '{}' }]));
    await page.click('[data-tab="layouts"]');
    await pickUpFiles(page, [file]);
    const box = await stillBox(page.locator('[data-studio="library"]'));
    await dragOver(page, { x: box.x + box.width / 2, y: box.y + 40 });
    await page.waitForSelector('.studio-lib[data-drop-target]');
    expect(await page.textContent('[data-studio="drop-tip"]')).toBe('Import layout preset');
    // The panel takes the drop for itself (the file is refused, as it is broken): the marks go.
    await letGo(page, { x: box.x + box.width / 2, y: box.y + 40 });
    await page.waitForSelector('.studio-lib[data-drop-target]', { state: 'detached' });
    expect(await page.isVisible('[data-studio="drop-tip"]')).toBe(false);
  });

  it('bring the Widgets folder back when a layout preset saved with its tracks is applied', async () => {
    const choose = async (key: string): Promise<void> => {
      await page.click('[data-tab="layouts"]');
      await page.click(`[data-layout-preset="${key}"]`);
      await page.waitForSelector(`[data-layout-preset="${key}"][aria-pressed="true"]`);
    };
    const inWidgets = (timeline: { video: { id: string; group: string | null }[] }): string[] =>
      timeline.video
        .filter((track) => track.group === 'widgets' && track.id !== 'countdown')
        .map((track) => track.id);
    await choose('builtin:showcase');
    const first = await savedWhen(page, (timeline) =>
      timeline.groups.some((group) => group.id === 'widgets'),
    );
    const widgets = inWidgets(first);
    expect(widgets.length).toBeGreaterThan(1);
    // The look saved with its tracks, then No HUD applied over it: the widgets and their folder go.
    await page.click('[data-studio="save-layout-preset"]');
    await nameDialog('With widget tracks');
    const full = await layoutPresetNamed(page, 'With widget tracks');
    await choose('builtin:no-hud');
    const without = await savedWhen(
      page,
      (timeline) => !timeline.groups.some((group) => group.id === 'widgets'),
    );
    expect(widgets.some((id) => without.video.some((track) => track.id === id))).toBe(false);
    // The saved layout preset applied over it brings the widget tracks back, in their folder.
    await choose(`layoutPreset:${full.id}`);
    const back = await savedWhen(page, (timeline) =>
      timeline.groups.some((group) => group.id === 'widgets'),
    );
    expect(inWidgets(back)).toEqual(widgets);
    expect(back.groups.find((group) => group.id === 'widgets')).toMatchObject({
      name: 'Widgets',
      collapsed: true,
    });
  });

  it('apply a layout preset with more clips than a time line may have: what fits, what was left out, one undo', async () => {
    const before = (await savedProject(page)).project.timeline;
    const stored = await invoke(page, 'layoutPresets.save', {
      id: null,
      layoutPreset: crowdedLayoutPreset(),
    });
    await page.click('[data-tab="layouts"]');
    const choice = `[data-layout-preset="layoutPreset:${stored.id}"]`;
    await page.waitForSelector(choice);
    await page.click(choice);
    await page.waitForSelector(`${choice}[aria-pressed="true"]`);
    const toast = page.locator('.toast[data-kind="warning"] .msg', { hasText: 'left out' });
    await toast.first().waitFor();
    expect(await toast.first().innerText()).toMatch(
      /^Applied Too many clips .*\d+ clips were left out: the time line has no room for them$/,
    );
    // The page saves a moment after the change: wait for the applied project, not the old one.
    const wasSaved = JSON.stringify(before);
    await savedWhen(page, (timeline) => JSON.stringify(timeline) !== wasSaved);
    // One undo, and the project is as it was.
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (timeline) => JSON.stringify(timeline) === wasSaved);
    expect((await savedProject(page)).project.timeline).toEqual(before);
    expect(launched.consoleErrors.filter((line) => !line.includes('usable layout preset'))).toEqual(
      [],
    );
  });
});
