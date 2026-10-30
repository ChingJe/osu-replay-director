// End-to-end check of the elements the user adds, on a synthetic map played by Auto: in the
// studio a text with tokens, a picture (a PNG made by the test, chosen through the open dialog,
// which the test answers), an animated GIF and a generated channel logo are added, and an SVG is
// refused. The export job the player queues lists the pictures; the render window draws it
// twice with the same pixels in every frame, and the pictures show where they were put. A job
// whose picture is gone fails, naming it. The look is saved as a style profile, exported with its
// pictures and imported into a fresh library, where the same job draws the same pixels.
// Screenshots go to test-results/e2e (and ORD_CUSTOM_SHOTS, when set).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ExportJob, ExportQueueItem, PlacedElement, StoredProfile } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { SVG_FILE, makeGif, makePng } from '../test-support/images.ts';
import { drawnFrameHashes, exportFramesDir, extractFrame, runExport } from './export-run.ts';
import { answerImportDialog, invoke, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { waitForPlayback } from './player.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';

const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';
const framesDir = exportFramesDir('custom-elements');

/** A 96×48 picture: a blue-to-white ramp with a red border. */
const PNG = makePng(96, 48, (x, y) =>
  x < 3 || y < 3 || x > 92 || y > 44 ? [230, 30, 40, 255] : [x * 2, 120 + y, 255, 255],
);
/** Four frames of 120 ms, for ever: a square that walks around a 16×16 picture. */
const GIF = makeGif(
  16,
  16,
  [
    [20, 20, 30, 255],
    [250, 210, 40, 255],
    [40, 220, 120, 255],
    [255, 255, 255, 255],
  ],
  [0, 1, 2, 3].map((n) => ({
    pixels: (x: number, y: number) =>
      Math.floor(x / 8) === n % 2 && Math.floor(y / 8) === Math.floor(n / 2) ? 1 + (n % 3) : 0,
    delayMs: 120,
  })),
);

let launched: LaunchedApp;
let page: Page;
let pictures: string;

async function shot(name: string, target: Page = page): Promise<void> {
  await waitForStableLayout(target, ['.playback-stage canvas', '[data-studio="library"]']);
  await target.screenshot({ path: path.join(screenshotDir, `${name}.png`) });
  const extra = process.env.ORD_CUSTOM_SHOTS;
  if (extra) {
    await mkdir(extra, { recursive: true });
    await target.screenshot({ path: path.join(extra, `${name}.png`) });
  }
}

/** Imports the synthetic map into `app`'s library and opens Auto on it in the studio, paused. */
async function openStudio(app: LaunchedApp): Promise<void> {
  const target = app.page;
  await target.setViewportSize({ width: 1600, height: 900 });
  const archive = path.join(app.tempDir, 'picked', 'Synthetic Artist - Synthetic Song.osz');
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    makeZip([
      { name: DIFFICULTY, data: syntheticOsuFile('click.wav') },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  await answerImportDialog(app.app, [archive]);
  await target.waitForSelector('#beatmap-sets[data-state="ready"]');
  await target.click('#import-button');
  await target.click('[data-item="import-files"]');
  await target.waitForSelector('#beatmap-sets[data-count="1"]');
  await target.click('#play-button');
  await target.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(target, (now) => now.playing);
  await target.keyboard.press('Space');
  await waitForPlayback(target, (now) => !now.playing);
  await target.keyboard.press('KeyE');
  await target.waitForSelector('.playback[data-studio]');
}

/** The layout the page keeps for the play (its storage), as the studio last saved it. */
async function savedLayout(): Promise<PlacedElement[]> {
  return page.evaluate(() => {
    const stored = JSON.parse(localStorage.getItem('ord.projects') ?? '{}') as {
      projects: [string, { layout: { elements: PlacedElement[] } }][];
    };
    return stored.projects.at(-1)![1].layout.elements;
  });
}

/** Adds an element of `type` from the Elements tab; resolves to its id. */
async function add(type: 'text' | 'image' | 'logo'): Promise<string> {
  const before = await page
    .locator('.studio-insp__kind')
    .textContent({ timeout: 100 })
    .catch(() => null);
  await page.click('[data-tab="elements"]');
  await page.click(`[data-add-custom="${type}"]`);
  const kind = await page.waitForFunction((last) => {
    const shown = document.querySelector('.studio-insp__kind')?.textContent ?? null;
    return shown !== null && shown !== last && shown.includes('custom-') ? shown : null;
  }, before);
  return (await kind.jsonValue())!.split('·')[1]!.trim();
}

/** Chooses `file` for the selected element's picture, through the open dialog. */
async function choosePicture(file: string, name: string): Promise<void> {
  await answerImportDialog(launched.app, [file]);
  await page.click('[data-asset-pick="file"]');
  await page.waitForFunction(
    (shown) => document.querySelector('[data-field="option-file-name"]')?.textContent === shown,
    name,
  );
}

/**
 * Moves the selected element `id`'s box to (`x`, `y`) with the inspector's X and Y fields, both
 * committed at once (before the panel is drawn again, as a quick typist can), then waits for the
 * project to keep that box.
 */
async function place(id: string, x: number, y: number): Promise<void> {
  await page.evaluate(
    ([x, y]) => {
      for (const [field, value] of [
        ['transform-x', x],
        ['transform-y', y],
      ] as const) {
        const input = document.querySelector(`[data-field="${field}"]`) as HTMLInputElement;
        input.value = String(value);
        input.dispatchEvent(new Event('change'));
      }
    },
    [x, y] as const,
  );
  await page.waitForFunction(
    ([id, x, y]) => {
      const stored = JSON.parse(localStorage.getItem('ord.projects') ?? '{}') as {
        projects?: [string, { layout: { elements: PlacedElement[] } }][];
      };
      const rect = stored.projects
        ?.at(-1)?.[1]
        .layout.elements.find((element) => element.id === id)?.rect;
      return rect?.x === x && rect.y === y;
    },
    [id, x, y] as const,
  );
}

/**
 * Queues an export of what the player shows through the export dialog, takes its job and
 * cancels it (the test queues its own copies).
 */
async function playerJob(target: Page): Promise<ExportJob> {
  await target.keyboard.press('Control+KeyE');
  await target.waitForSelector('dialog[data-dialog="export"][open]');
  await target.click('#export-start');
  await target.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  const state = await invoke(target, 'export.queue', {});
  const item = state.items.at(-1)!;
  await invoke(target, 'export.cancel', { id: item.id });
  return item.job;
}

/** `job` small and short enough to draw quickly, into `folder` as `name`. */
function quick(job: ExportJob, folder: string, name: string): ExportJob {
  const copy = structuredClone(job);
  copy.video = { ...copy.video, width: 1280, height: 720, fps: 30 };
  copy.video.motionBlur = { ...copy.video.motionBlur, enabled: false };
  copy.output = { folder, fileNameTemplate: name };
  return copy;
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await mkdir(screenshotDir, { recursive: true });
  pictures = path.join(launched.tempDir, 'pictures');
  await mkdir(pictures, { recursive: true });
  await writeFile(path.join(pictures, 'Banner.png'), PNG);
  await writeFile(path.join(pictures, 'walker.gif'), GIF);
  // An SVG with a script, named as a PNG.
  await writeFile(path.join(pictures, 'sneaky.png'), SVG_FILE);
  await openStudio(launched);
});

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('elements of the user', () => {
  let job: ExportJob;
  let drawn: string[];
  let ids: { text: string; banner: string; walker: string; logo: string };

  it('add a text with tokens, pictures and a logo in the studio', async () => {
    const text = await add('text');
    await place(text, 760, 300);
    await page.fill('[data-field="option-text"]', 'Played by {player} · {acc}%');
    await page.locator('[data-field="option-text"]').blur();
    await page.waitForFunction(() =>
      (localStorage.getItem('ord.projects') ?? '').includes('Played by {player}'),
    );
    await shot('custom-text');

    const banner = await add('image');
    await choosePicture(path.join(pictures, 'Banner.png'), 'Banner.png');
    // Below the text, out of its way.
    await place(banner, 1100, 720);
    await shot('custom-image');

    const walker = await add('image');
    await choosePicture(path.join(pictures, 'walker.gif'), 'walker.gif');
    // Bottom left, out of the others' way.
    await place(walker, 300, 700);

    // An SVG is refused, whatever its name says, and nothing changes.
    await answerImportDialog(launched.app, [path.join(pictures, 'sneaky.png')]);
    await page.click('[data-asset-pick="file"]');
    await page.waitForSelector('.toast', { timeout: 10_000 });
    expect(await page.textContent('.toast')).toContain('not a PNG, JPEG, WebP or GIF');
    expect(await page.textContent('[data-field="option-file-name"]')).toBe('walker.gif');

    const logo = await add('logo');
    await place(logo, 1720, 860);
    // Typing in a field while the inspector is about to be drawn again (a change just committed
    // from another field, drawn on the next frame) keeps what was typed, and the focus.
    const typed = await page.evaluate(async () => {
      const width = document.querySelector('[data-field="transform-width"]') as HTMLInputElement;
      width.value = '160';
      width.dispatchEvent(new Event('change'));
      const channel = document.querySelector('[data-field="option-channel"]') as HTMLInputElement;
      channel.focus();
      channel.value = 'Typed before the redraw';
      channel.dispatchEvent(new Event('input', { bubbles: true }));
      for (let frame = 0; frame < 3; frame++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      const now = document.querySelector('[data-field="option-channel"]') as HTMLInputElement;
      return { value: now.value, focused: document.activeElement === now };
    });
    expect(typed).toEqual({ value: 'Typed before the redraw', focused: true });
    // Committed as it would have been without the redraw.
    await page.press('[data-field="option-channel"]', 'Enter');
    await page.waitForFunction(() =>
      (localStorage.getItem('ord.projects') ?? '').includes('Typed before the redraw'),
    );
    await page.fill('[data-field="option-channel"]', 'Synthetic Channel');
    await page.press('[data-field="option-channel"]', 'Enter');
    await page.waitForFunction(() =>
      (localStorage.getItem('ord.projects') ?? '').includes('Synthetic Channel'),
    );
    await shot('custom-logo');

    ids = { text, banner, walker, logo };
    const elements = await savedLayout();
    const of = (id: string) => elements.find((element) => element.id === id)!;
    expect(of(text)).toMatchObject({ type: 'text', styleId: 'builtin:text.plain' });
    expect(of(banner).options.file).toMatch(/^[0-9a-f]{64}$/);
    expect(of(walker).options.file).toMatch(/^[0-9a-f]{64}$/);
    expect(of(walker).rect).toMatchObject({ x: 300, y: 700 });
    expect(of(logo).options).toMatchObject({ channel: 'Synthetic Channel' });
    // The layers list them, and undo takes the logo back.
    await page.click('[data-tab="layers"]');
    for (const id of [text, banner, walker, logo]) {
      await page.waitForSelector(`[data-layer="${id}"]`);
    }
    // Its names, its size, its place and its adding are undone one step at a time, and redone.
    let undone = 0;
    // Counted by the project kept (the layers are drawn on the next frame).
    while ((await savedLayout()).some((element) => element.id === logo)) {
      expect(undone).toBeLessThan(10);
      const before = await page.evaluate(() => localStorage.getItem('ord.projects'));
      await page.keyboard.press('Control+KeyZ');
      await page.waitForFunction((last) => localStorage.getItem('ord.projects') !== last, before);
      undone++;
    }
    expect(undone).toBe(6);
    await page.waitForSelector(`[data-layer="${logo}"]`, { state: 'detached' });
    for (let step = 0; step < undone; step++) await page.keyboard.press('Control+Shift+KeyZ');
    await page.waitForSelector(`[data-layer="${logo}"]`);
    await page.waitForFunction(() =>
      (localStorage.getItem('ord.projects') ?? '').includes('Synthetic Channel'),
    );
    expect(launched.consoleErrors).toEqual([]);
  });

  it('are listed by the export job and drawn the same in every export', async () => {
    job = await playerJob(page);
    expect(job.look.assets.map((asset) => asset.name).sort()).toEqual(['Banner.png', 'walker.gif']);
    expect(job.look.assets.map((asset) => asset.type).sort()).toEqual(['gif', 'png']);
    const out = path.join(launched.tempDir, 'out');
    const first = await runExport(page, quick(job, out, 'first'));
    expect(first.error).toBeNull();
    const second = await runExport(page, quick(job, out, 'second'));
    expect(second.error).toBeNull();
    drawn = await drawnFrameHashes(page, first);
    expect(await drawnFrameHashes(page, second)).toEqual(drawn);
    // The animation moves: frames of the gameplay differ from one another.
    expect(new Set(drawn).size).toBeGreaterThan(drawn.length / 2);
    // A frame of the gameplay, for the eye.
    const gameplay = job.timeline.clips.findIndex((clip) => clip.kind === 'gameplay');
    expect(gameplay).toBeGreaterThan(-1);
    await mkdir(framesDir, { recursive: true });
    const seconds = (first.progress?.frames ?? 0) / 30 / 2;
    extractFrame(path.join(out, first.fileName), seconds, path.join(framesDir, 'gameplay.png'));
    expect((await readFile(path.join(framesDir, 'gameplay.png'))).length).toBeGreaterThan(1000);
  });

  it('show where they were put: without them the frames differ', async () => {
    const plain = structuredClone(job);
    const added = new Set(Object.values(ids));
    plain.look.layout.elements = plain.look.layout.elements.filter(
      (element) => !added.has(element.id),
    );
    plain.timeline.spans = plain.timeline.spans.filter((span) => !added.has(span.elementId));
    plain.look.assets = [];
    const item = await runExport(page, quick(plain, path.join(launched.tempDir, 'out'), 'plain'));
    expect(item.error).toBeNull();
    const without = await drawnFrameHashes(page, item);
    expect(without.length).toBe(drawn.length);
    const differing = without.filter((hash, index) => hash !== drawn[index]).length;
    // Every frame of the gameplay (most of the video) shows them.
    expect(differing).toBeGreaterThan(drawn.length / 4);
  });

  it('fail an export whose picture is no longer in the library, naming it', async () => {
    const gone = structuredClone(job);
    const missing = 'c'.repeat(64);
    const element = gone.look.layout.elements.find((entry) => entry.id === ids.banner)!;
    element.options = { ...element.options, file: missing };
    gone.look.assets = gone.look.assets.map((asset) =>
      asset.sha256 ===
      job.look.layout.elements.find((entry) => entry.id === ids.banner)!.options.file
        ? { sha256: missing, type: 'png', name: 'Gone.png' }
        : asset,
    );
    const item: ExportQueueItem = await runExport(
      page,
      quick(gone, path.join(launched.tempDir, 'out'), 'gone'),
    );
    expect(item.state).toBe('failed');
    expect(item.error).toContain('"Gone.png" is not in the library');
  });

  it('travel with a style profile into another library and draw the same there', async () => {
    await page.click('[data-tab="presets"]');
    await page.click('[data-studio="save-profile"]');
    await page.waitForSelector('dialog[data-dialog="profile-name"][open]');
    await page.fill('[data-field="profile-name"]', 'With pictures');
    await page.click('dialog[data-dialog="profile-name"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="profile-name"]', { state: 'detached' });
    // The profile is saved once the dialog has closed (after the files it packs are listed).
    const named = async (): Promise<StoredProfile | undefined> =>
      (await invoke(page, 'profiles.list', {})).find(
        (entry: StoredProfile) => entry.profile.manifest.name === 'With pictures',
      );
    await expect.poll(named, { timeout: 10_000 }).toBeDefined();
    const stored = (await named())!;
    expect(stored.profile.assets.map((asset) => asset.name).sort()).toEqual([
      'Banner.png',
      'walker.gif',
    ]);
    const file = path.join(launched.tempDir, 'shared', 'With pictures.ordprofile');
    await mkdir(path.dirname(file), { recursive: true });
    await launched.app.evaluate(({ dialog }, target) => {
      dialog.showSaveDialog = (async () => ({
        canceled: false,
        filePath: target,
      })) as unknown as typeof dialog.showSaveDialog;
    }, file);
    await invoke(page, 'profiles.exportFile', {
      id: stored.id,
      parts: ['layout', 'theme', 'scenes', 'timeline', 'skin', 'cursor', 'export'],
      author: '',
    });

    const other = await launchApp();
    try {
      await openStudio(other);
      await answerImportDialog(other.app, [file]);
      await other.page.click('[data-tab="presets"]');
      await other.page.click('[data-studio="import-profile"]');
      await other.page.waitForSelector('dialog[data-dialog="profile-import"][open]');
      expect(await other.page.textContent('dialog[data-dialog="profile-import"]')).toContain(
        'Banner.png',
      );
      await other.page.check('[data-field="import-apply"]');
      await other.page.click('dialog[data-dialog="profile-import"] [data-action="confirm"]');
      await other.page.waitForSelector('dialog[data-dialog="profile-import"]', {
        state: 'detached',
      });
      await other.page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
      await shot('custom-imported', other.page);
      const theirs = await playerJob(other.page);
      expect(theirs.look.layout).toEqual(job.look.layout);
      expect(theirs.look.assets).toEqual(job.look.assets);
      const item = await runExport(
        other.page,
        quick(theirs, path.join(other.tempDir, 'out'), 'first'),
      );
      expect(item.error).toBeNull();
      expect(await drawnFrameHashes(other.page, item)).toEqual(drawn);
    } finally {
      await other.close();
    }
  });
});

describe('the files of the elements', () => {
  it('are kept in the library under their hashes', async () => {
    const files = await invoke(page, 'assets.list', {});
    expect(files.map((file) => file.name).sort()).toEqual(['Banner.png', 'walker.gif']);
  });
});
