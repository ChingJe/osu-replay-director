// End-to-end check of choosing what a file takes along: the export dialog of a project lists the
// pictures, videos and sounds it uses (with where each is used and its size), the replay and the
// beatmap set, with a total; what is not ticked arrives as missing on a computer with nothing;
// a file that would pass the 1 GB total cannot be ticked. The save dialog of a layout preset ticks
// its files the same way. Screenshots go to test-results/e2e.
//
// The files that make the total pass 1 GB are six sounds of about 190 MB each (the size of the
// test's data is fixed; they are written one at a time and removed once added to the library).
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { solidPng } from '../test-support/images.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { patchSavedProject, savedProjectWhen } from './saved.ts';
import { addElement, choosePicture, openAutoStudio } from './studio-elements.ts';
import { waitForStableLayout } from './layout.ts';
import { saveShot } from './shots.ts';

let launched: LaunchedApp;
let page: Page;
let exported: string;
let aId: string;
let bId: string;
let aHash: string;
let bHash: string;
const wavs: string[] = [];

const SIZES = [
  { width: 1920, height: 1080 },
  { width: 1280, height: 720 },
] as const;

async function shot(name: string): Promise<void> {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await waitForStableLayout(page, ['body']);
    await saveShot(page, `pack-${name}-${size.width}`);
  }
  await page.setViewportSize({ width: 1600, height: 900 });
  await waitForStableLayout(page, ['body']);
}

/**
 * A mono 16-bit WAV of 44.1 kHz and `seconds` long: a tone in its first second and silence after
 * (a file of about 190 MB for 2,150 s, within what the library takes of a sound file).
 */
function bigWav(tone: number, seconds: number): Buffer {
  const rate = 44_100;
  const frames = seconds * rate;
  const wav = Buffer.alloc(44 + frames * 2);
  wav.write('RIFF', 0, 'ascii');
  wav.writeUInt32LE(36 + frames * 2, 4);
  wav.write('WAVEfmt ', 8, 'ascii');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36, 'ascii');
  wav.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < rate; i++) {
    wav.writeInt16LE(Math.round(Math.sin((2 * Math.PI * tone * i) / rate) * 12_000), 44 + i * 2);
  }
  return wav;
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  exported = path.join(launched.tempDir, 'out', 'packed.ordproject');
  await mkdir(path.dirname(exported), { recursive: true });
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

describe('the files a saved layout preset packs', () => {
  it('lists each file with a tick, and only names the one that is unticked', async () => {
    const pictures = path.join(launched.tempDir, 'pictures');
    await mkdir(pictures, { recursive: true });
    await writeFile(path.join(pictures, 'a.png'), solidPng(64, 64, [200, 30, 30, 255]));
    await writeFile(path.join(pictures, 'b.png'), solidPng(96, 64, [30, 200, 30, 255]));
    aId = await addElement(page, 'image');
    await choosePicture(launched.app, page, path.join(pictures, 'a.png'), 'a.png');
    bId = await addElement(page, 'image');
    await choosePicture(launched.app, page, path.join(pictures, 'b.png'), 'b.png');
    const assets = await invoke(page, 'assets.list', {});
    aHash = assets.find((asset) => asset.name === 'a.png')!.sha256;
    bHash = assets.find((asset) => asset.name === 'b.png')!.sha256;
    await savedProjectWhen(page, (saved) => JSON.stringify(saved.project).includes(bHash));

    await page.click('[data-tab="layouts"]');
    await page.click('[data-studio="save-layout-preset"]');
    const save = 'dialog[data-dialog="layout-preset-save"]';
    await page.waitForSelector(`${save}[open]`);
    // Both files are ticked to start with.
    expect(await page.locator(`${save} [data-save-pack]:checked`).count()).toBe(2);
    await page.uncheck(`${save} [data-save-pack="${bHash}"]`);
    expect(await page.textContent(`${save} [data-save-pack-note="${bHash}"]`)).toBe('not packed');
    expect(await page.textContent(`${save} [data-save-pack-note="${aHash}"]`)).toBe('packed');
    await shot('layout-preset-save');
    await page.fill(`${save} [data-field="layout-preset-name"]`, 'Pack test');
    await page.click(`${save} [data-action="confirm"]`);
    await page.waitForSelector(save, { state: 'detached' });
    // The dialog closes when the choice is made; the preset is written a moment after.
    await expect
      .poll(async () =>
        (await invoke(page, 'layoutPresets.list', {})).some(
          (entry) => entry.layoutPreset.manifest.name === 'Pack test',
        ),
      )
      .toBe(true);
    const layoutPreset = (await invoke(page, 'layoutPresets.list', {})).find(
      (entry) => entry.layoutPreset.manifest.name === 'Pack test',
    )!;
    const packed = Object.fromEntries(
      layoutPreset.layoutPreset.assets.map((a) => [a.name, a.packed]),
    );
    expect(packed).toEqual({ 'a.png': true, 'b.png': false });
  });
});

describe('the files an exported project packs', () => {
  it('starts with the files and the replay ticked and the beatmap set not, and stops at the total', async () => {
    // Six sounds of about 190 MB: five fit in 1 GB, the sixth would pass it.
    const folder = path.join(launched.tempDir, 'big');
    await mkdir(folder, { recursive: true });
    const hashes: string[] = [];
    for (let i = 0; i < 6; i++) {
      const file = path.join(folder, `sound-${i}.wav`);
      await writeFile(file, bigWav(200 + i * 40, 2150));
      await answerImportDialog(launched.app, [file]);
      const info = await invoke(page, 'dialog.pickAsset', { types: ['wav'] });
      hashes.push(info!.sha256);
      wavs.push(`sound-${i}.wav`);
      await rm(file, { force: true });
    }
    // The project names them (as a custom field: the studio is left without saving again).
    await page.keyboard.press('Escape');
    await page.click('button:has-text("Library")');
    await page.waitForSelector('.library-top');
    await patchSavedProject(page, (project) => {
      project.bigFiles = hashes;
    });
    await page.click('.tabs [data-tab="projects"]');
    await page.waitForSelector('#project-list [data-project]');
    await page.click('#project-list [data-action="project-menu"]');
    await page.click('.menu [data-item="export-project"]');
    const dialog = 'dialog[data-dialog="export-project"]';
    await page.waitForSelector(`${dialog} [data-pack-asset]`);
    const ticked = async (hash: string) => page.isChecked(`${dialog} [data-pack-asset="${hash}"]`);
    expect(await ticked(aHash)).toBe(true);
    expect(await ticked(bHash)).toBe(true);
    // The beatmap set is not ticked to start with.
    expect(await page.isChecked(`${dialog} [data-field="include-beatmap-set"]`)).toBe(false);
    // Smallest first: five of the sounds, and the last cannot be ticked.
    const boxes = await page.$$eval(`${dialog} [data-pack-asset]`, (items) =>
      items.map((item) => ({
        hash: item.getAttribute('data-pack-asset')!,
        checked: (item as HTMLInputElement).checked,
        disabled: (item as HTMLInputElement).disabled,
      })),
    );
    const sounds = boxes.filter((box) => hashes.includes(box.hash));
    expect(sounds.filter((box) => box.checked)).toHaveLength(5);
    const blocked = sounds.filter((box) => box.disabled);
    expect(blocked).toHaveLength(1);
    expect(
      await page.textContent(`${dialog} .pack-row:has([data-pack-asset="${blocked[0]!.hash}"])`),
    ).toContain('Not enough room');
    // Where each file is used, and the total.
    expect(
      await page.textContent(`${dialog} .pack-row:has([data-pack-asset="${bHash}"])`),
    ).toContain('custom-2');
    expect(await page.textContent(`${dialog} [data-pack-total]`)).toMatch(/Total: \d/);
    await shot('export-dialog');
    // Unticking one of the packed sounds makes room for the last.
    const first = sounds.find((box) => box.checked)!;
    await page.uncheck(`${dialog} [data-pack-asset="${first.hash}"]`);
    expect(await page.isEnabled(`${dialog} [data-pack-asset="${blocked[0]!.hash}"]`)).toBe(true);
    // As the test needs it: the picture a.png, and the beatmap set; nothing else.
    for (const box of boxes) {
      if (box.hash !== aHash && (await ticked(box.hash))) {
        await page.uncheck(`${dialog} [data-pack-asset="${box.hash}"]`);
      }
    }
    await page.check(`${dialog} [data-field="include-beatmap-set"]`);
    await launched.app.evaluate(({ dialog: native }, file) => {
      native.showSaveDialog = (async () => ({
        canceled: false,
        filePath: file,
      })) as typeof native.showSaveDialog;
    }, exported);
    await page.click(`${dialog} [data-action="export"]`);
    await page.waitForSelector('.toast:has-text("Exported packed.ordproject")', {
      timeout: 120_000,
    });
  }, 600_000);

  it('arrives on a computer with nothing with the unticked files missing and the rest as they were', async () => {
    const other = await launchApp();
    // The picture left out is asked for and is not there: that is the missing file.
    other.ignoreConsole = (message) => /404/.test(message.text());
    try {
      const target = other.page;
      await target.setViewportSize({ width: 1600, height: 900 });
      await target.waitForSelector('#beatmap-sets[data-state="ready"]');
      await target.click('.tabs [data-tab="projects"]');
      await answerImportDialog(other.app, [exported]);
      await target.click('[data-action="import-project"]');
      await target.waitForSelector('dialog[data-dialog="import-project"]');
      expect(await target.textContent('dialog[data-dialog="import-project"]')).toContain(
        'not packed',
      );
      await target.click('dialog[data-dialog="import-project"] [data-action="import"]');
      await target.waitForSelector('#project-list[data-count="1"]');
      // Only the ticked file is in the library.
      const arrived = await invoke(target, 'assets.list', {});
      expect(arrived.map((asset) => asset.sha256)).toEqual([aHash]);
      // The beatmap came with it, so the project opens; the picture left out shows as missing.
      await target.waitForSelector('#project-list [data-project][data-state="ready"]');
      await target.locator('#project-list [data-action="open-project"]').first().click();
      await target.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
      if ((await target.locator('.playback[data-studio]').count()) === 0)
        await target.keyboard.press('KeyE');
      await target.waitForSelector('.playback[data-studio]');
      await target.waitForSelector(`[data-clip][data-element="${bId}"][data-offline="true"]`);
      expect(await target.locator(`[data-clip][data-element="${aId}"]`).count()).toBeGreaterThan(0);
      expect(
        await target.locator(`[data-clip][data-element="${aId}"][data-offline="true"]`).count(),
      ).toBe(0);
      expect(other.consoleErrors).toEqual([]);
    } finally {
      await other.close();
    }
  }, 300_000);
});
