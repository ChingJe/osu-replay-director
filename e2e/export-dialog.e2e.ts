// End-to-end check of the export dialog's range and of the warning before a job that reads a file
// the library lacks: the In and Out marks of the studio make the "In to Out" range, whose frames are
// the video's own and whose file name takes the {range} token; a picture taken out of the library
// makes the dialog list it with the clips that use it, "Export anyway" queues the job, and the
// finished item carries the warning. The video is drawn by the render window and read back.
import { copyFile, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ExportJob } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { solidPng } from '../test-support/images.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { exportEnd, probe, queuedJob, videoFile, watchRenderWindow } from './export-run.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { addFileThroughPanel, putRowOnTimeline } from './media-panel.ts';
import { waitForStableLayout } from './layout.ts';
import { pngSize } from './png-size.ts';
import { openAutoStudio } from './studio-elements.ts';
import { markAt } from './timeline-parts.ts';
import { saveShotsAtSizes } from './shots.ts';

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };

const IN = 11_000;
const OUT = 13_000;

/** A screenshot at the two window sizes the user has: 1920×1080 and 1280×720. */
async function shot(name: string): Promise<void> {
  await saveShotsAtSizes(page, name, { stable: ['.playback-stage canvas'] });
}

/** Marks `key` (I or O) at video time `ms`. */
const mark = (ms: number, key: 'KeyI' | 'KeyO'): Promise<void> => markAt(page, ms, key);

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  render = watchRenderWindow(launched);
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 900 });
});

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('exporting a part of the video', () => {
  it('offers In to Out only once the marks are set', async () => {
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    expect(
      await page.locator('[data-segmented="export-range"] [data-value="marks"]').isDisabled(),
    ).toBe(true);
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    await mark(IN, 'KeyI');
    await mark(OUT, 'KeyO');
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    expect(
      await page.locator('[data-segmented="export-range"] [data-value="marks"]').isDisabled(),
    ).toBe(false);
    expect(await page.textContent('[data-export-summary]')).toContain('frames');
    // The "⋯" of the header holds the job file and nothing else, and there is no choice of
    // style among the dialog's controls.
    await page.click('dialog[data-dialog="export"] [data-export-more]');
    await page.waitForSelector('.menu[role="menu"]');
    expect(
      await page.$$eval('.menu[role="menu"] [role="menuitem"]', (items) =>
        items.map((item) => [item.getAttribute('data-item'), item.textContent?.trim()]),
      ),
    ).toEqual([['save-job-file', 'Save job file…']]);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.menu[role="menu"]', { state: 'detached' });
    expect(
      await page.$$eval('dialog[data-dialog="export"] [data-select]', (selects) =>
        selects.map((select) => select.getAttribute('data-select')),
      ),
    ).not.toContainEqual(expect.stringMatching(/style/i));
    // The "?" beside Encoder says which is usually the fastest, and nothing is written under it.
    expect(await page.locator('[data-export-encoder-help]').count()).toBe(0);
    // The dialog is centred and settles after it opens (its summary, the notes of its rows), and
    // the "?" opens its popover only while the pointer stays on it. A "?" that moved from under
    // a pointer that was already on it gets no new hover, so the page settles first and the
    // pointer comes from outside.
    await waitForStableLayout(page, [
      '[data-help="export-encoder"]',
      'dialog[data-dialog="export"]',
    ]);
    await page.mouse.move(0, 0);
    await page.hover('[data-help="export-encoder"]');
    await page.waitForSelector('.popover.is-open');
    expect(await page.textContent('.popover.is-open')).toContain(
      'Built-in is usually the fastest (Opus audio). ffmpeg offers AAC, x264, HEVC and more options.',
    );
    // The popover is inside the dialog (over the rest of the page, out of reach); the in-app
    // manual would open behind it, so its link goes to the online manual.
    expect(await page.locator('dialog[data-dialog="export"] .popover.is-open').count()).toBe(1);
    expect(
      await page
        .locator('.popover.is-open a[data-help-manual="export-video"]')
        .getAttribute('href'),
    ).toMatch(/^https:\/\/.+\/guide\/export#export-a-video$/);
    await shot('export-encoder-help');
    // The first Esc closes the popover, the second the dialog.
    await page.keyboard.press('Escape');
    await page.waitForSelector('.popover', { state: 'detached' });
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  });

  it('says about how large the file will be, and what makes it smaller', async () => {
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    const size = async (): Promise<string> =>
      / about [\d.]+ [KMG]B/.exec((await page.textContent('[data-export-summary]'))!)![0];
    const before = await size();
    await page.click('[data-select="export-quality"] .select__btn');
    await page.click('[data-select="export-quality"] [role="option"][data-value="draft"]');
    expect(await size()).not.toBe(before);
    await waitForStableLayout(page, ['[data-help="export-size"]', 'dialog[data-dialog="export"]']);
    await page.mouse.move(0, 0);
    await page.hover('[data-help="export-size"]');
    await page.waitForSelector('.popover.is-open');
    expect(await page.textContent('.popover.is-open')).toContain('a lower Quality');
    await page.mouse.move(0, 0);
    await page.waitForSelector('.popover', { state: 'detached' });
    // By the keyboard: the focus arrives with Tab.
    await page.focus('[data-help="export-size"]');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await page.waitForSelector('.popover.is-open');
    expect(await page.textContent('.popover.is-open')).toContain('a lower Quality');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.popover', { state: 'detached' });
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  });

  it('writes the frames of the range with the range in the file name', async () => {
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.fill('[data-export-name]', 'part {range}');
    await page.click('[data-segmented="export-range"] [data-value="marks"]');
    await page.waitForFunction(() =>
      document.querySelector('[data-export-preview]')?.textContent?.startsWith('part 0m11s-0m13s'),
    );
    await page.click('[data-select="export-resolution"] .select__btn');
    await page.click('[data-select="export-resolution"] [role="option"][data-value="1280x720"]');
    await page.click('[data-select="export-fps"] .select__btn');
    await page.click('[data-select="export-fps"] [role="option"][data-value="30"]');
    await page.click('[data-switch="export-motion-blur"]');
    await page.click('[data-select="export-blur-shutter"] .select__btn');
    await page.click('[data-select="export-blur-shutter"] [role="option"][data-value="50"]');
    await shot('export-range');
    // The summary counts the range's frames, not the video's.
    expect(await page.textContent('[data-export-summary]')).toContain('60 frames');
    await page.click('#export-start');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    const queue = await invoke(page, 'export.queue', {});
    const queued = queue.items.at(-1)!;
    // The marks are on the frame grid (60 fps): the end carries the grid's rounding.
    expect(queuedJob(queued).output.range!.start).toBeCloseTo(IN, 3);
    expect(queuedJob(queued).output.range!.end).toBeCloseTo(OUT, 3);
    expect(queuedJob(queued).video.motionBlur.shutter).toBe(0.5);
    expect(queued.fileName).toBe('part 0m11s-0m13s.mp4');
    const item = await exportEnd(page, queued.id);
    expect(item.state).toBe('done');
    expect(item.warnings).toEqual([]);
    const file = videoFile(path.join(launched.tempDir, 'videos'), item);
    expect(probe(file).video!.frames).toBe(60);
    expect(render.errors).toEqual([]);
  });
});

describeWithFfmpeg('a range whose start is not on the output’s frame grid', () => {
  it('moves to the 30 fps grid, says so, and is queued', async () => {
    // One frame before Out (13 s): an odd 60 fps frame, between two frames of a 30 fps video.
    await page.locator('[data-studio="timeline"]').focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('KeyI');
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.click('[data-select="export-fps"] .select__btn');
    await page.click('[data-select="export-fps"] [role="option"][data-value="30"]');
    await page.click('[data-segmented="export-range"] [data-value="marks"]');
    await page.waitForFunction(() =>
      document.querySelector('[data-export-range-note]')?.textContent?.includes('first frame'),
    );
    await page.click('#export-start');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    const queued = (await invoke(page, 'export.queue', {})).items.at(-1)!;
    expect(queued.state).not.toBe('failed');
    const frames = (queuedJob(queued).output.range!.start * 30) / 1000;
    expect(Math.abs(frames - Math.round(frames))).toBeLessThan(1e-6);
    await invoke(page, 'export.cancel', { id: queued.id });
    // The mark goes back to where it was for what follows.
    await mark(IN, 'KeyI');
  });
});

describeWithFfmpeg('exporting with a file that is gone', () => {
  it('lists it in a warning, and Export anyway finishes with the warning on the item', async () => {
    const png = path.join(launched.tempDir, 'banner.png');
    await writeFile(png, solidPng(64, 36, [200, 40, 40, 255]));
    await page.click('[data-tab="media"]');
    await addFileThroughPanel(launched, png);
    await putRowOnTimeline(page, 'banner.png');
    await page.waitForSelector('[data-media][data-kind="picture"]');
    // Taken out of the library, as when the folder is cleaned outside the application.
    const assets = path.join(launched.dataDir, 'assets');
    const name = (await invoke(page, 'assets.list', {})).find(
      (asset) => asset.name === 'banner.png',
    )!;
    await copyFile(
      path.join(assets, `${name.sha256}.png`),
      path.join(launched.tempDir, 'kept.png'),
    );
    await rm(path.join(assets, `${name.sha256}.png`));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForSelector('[data-media][data-missing="true"]');
    const queuedBefore = (await invoke(page, 'export.queue', {})).items.length;
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.fill('[data-export-name]', 'with a gap');
    await page.click('[data-segmented="export-range"] [data-value="marks"]');
    await page.click('#export-start');
    await page.waitForSelector('dialog[data-dialog="offline"][open]');
    const listed = await page.textContent('[data-offline-list]');
    expect(listed).toContain('banner.png');
    // The clip that uses it, on its track, with its time range.
    expect(listed).toMatch(/on .+, \d+:\d{2}\.\d – \d+:\d{2}\.\d/);
    await shot('export-offline-warning');
    // Cancelling goes back to the dialog, which queued nothing.
    await page.click('[data-offline-action="cancel"]');
    await page.waitForSelector('dialog[data-dialog="offline"]', { state: 'detached' });
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    expect((await invoke(page, 'export.queue', {})).items).toHaveLength(queuedBefore);
    await page.click('#export-start');
    await page.waitForSelector('dialog[data-dialog="offline"][open]');
    await page.click('[data-offline-action="export"]');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    const queue = await invoke(page, 'export.queue', {});
    const queued = queue.items.at(-1)!;
    expect(queued.fileName).toBe('with a gap.mp4');
    const item = await exportEnd(page, queued.id);
    expect(item.state).toBe('done');
    expect(item.warnings.join(' ')).toContain('banner.png');
    // The queue shows the warning, in yellow, on the finished item.
    await page.click('#export-queue-button');
    await page.waitForSelector('.queue-item[data-state="done"] [data-queue-warnings]');
    expect(await page.textContent('[data-queue-warnings]')).toContain('banner.png');
    await shot('export-queue-warning');
    // The loudness note is information, kept out of the warnings and shown apart from them.
    expect(item.warnings.join(' ')).not.toContain('Loudness');
    expect(item.peakLimited).not.toBeNull();
    expect(await page.textContent('[data-queue-note="loudness"]')).toMatch(
      /^Loudness reached -?\d+(\.\d)? LUFS, not -14: limited by the -1 dBFS peak ceiling\.$/,
    );
    expect(await page.locator('[data-queue-warnings] li').count()).toBe(item.warnings.length);
    expect(render.errors).toEqual([]);
  });

  it('brings the file back with Replace file…, and the warning is gone', async () => {
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.click('#export-start');
    await page.waitForSelector('dialog[data-dialog="offline"][open]');
    await answerImportDialog(launched.app, [path.join(launched.tempDir, 'kept.png')]);
    await page.click('[data-offline-replace]');
    // The only file is replaced: the job is queued without asking again.
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    const queue = await invoke(page, 'export.queue', {});
    const item = queue.items.at(-1)!;
    const queued: ExportJob = queuedJob(item);
    expect(queued.look.assets.some((asset) => asset.name === 'banner.png')).toBe(true);
    expect(item.state).not.toBe('failed');
    // Closing the application while a video is being made asks first.
    await invoke(page, 'export.cancel', { id: item.id });
    await exportEnd(page, item.id);
  });
});

describeWithFfmpeg('exporting with YouTube files', () => {
  it('writes the thumbnail and the text beside the video, under its name', async () => {
    const before = (await invoke(page, 'export.queue', {})).items.at(-1)!;
    await invoke(page, 'export.cancel', { id: before.id });
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.fill('[data-export-name]', 'with files');
    await page.click('[data-segmented="export-range"] [data-value="marks"]');
    await page.click('[data-switch="export-youtube-files"]');
    await page.waitForFunction(() =>
      document
        .querySelector('[data-export-preview]')
        ?.textContent?.startsWith('with files.mp4 + .png + .txt'),
    );
    await shot('export-youtube-files');
    await page.click('#export-start');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    const queued = (await invoke(page, 'export.queue', {})).items.at(-1)!;
    const item = await exportEnd(page, queued.id);
    expect(item.state).toBe('done');
    expect(item.warnings).toEqual([]);
    const folder = path.join(launched.tempDir, 'videos');
    const png = pngSize(await readFile(path.join(folder, 'with files.png')));
    expect(png.width / png.height).toBeCloseTo(16 / 9, 2);
    expect(await readFile(path.join(folder, 'with files.txt'), 'utf8')).toContain('Synthetic Song');
    expect(render.errors).toEqual([]);
  });
});

describe('the dialog', () => {
  it('is closed', async () => {
    expect(await page.locator('dialog[open]').count()).toBe(0);
  });
});
