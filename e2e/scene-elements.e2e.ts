// End-to-end check of the layout's elements in the scenes other than the gameplay, on a synthetic
// map played by Auto:
//
// - In the studio a text and a picture are added to the results and to the player card while
//   the scene's clip is shown: the monitor draws them over the scene (the pixels under a picture
//   change when it moves away), they are selected, moved and resized there, and the inspector
//   lists the scenes they show in.
// - The job the player queues draws them the same in two exports, frame by frame, and only in
//   their scenes: without them, the gameplay and the beatmap card draw the same pixels.
// - The tokens of the date, the skin, the status and the beatmap's page have values in the
//   gameplay, those the thumbnail writes.
// - Removing the unused files in the settings keeps the files a style profile, a project and a
//   thumbnail use, each on its own, and removes the file nothing uses.
//
// Screenshots go to test-results/e2e (and ORD_SCENE_ELEMENT_SHOTS, when set).
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { frameTime } from '@ord/core';
import type { ExportJob, ExportQueueItem, ProgramClip, StoredProfile } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { makePng } from '../test-support/images.ts';
import {
  drawnFrameHashes,
  exportFramesDir,
  exportedClips,
  extractFrame,
  runExport,
} from './export-run.ts';
import { answerImportDialog, invoke, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { waitForPlayback } from './player.ts';
import {
  addElement,
  choosePicture,
  openAutoStudio,
  placeElement,
  playerJob,
  quickJob,
  savedLayout,
} from './studio-elements.ts';
import { syntheticOsuFile } from './synthetic-map.ts';

const CANVAS = '.playback-stage canvas.game-canvas';
const MONITOR = '[data-studio="monitor"]';
/** The ids the synthetic map's `.osu` gives: made up, for the page's link. */
const IDS = { BeatmapID: 4321, BeatmapSetID: 1234 };
const framesDir = exportFramesDir('scene-elements');

/** A `width`×`height` picture of one colour with a white border. */
function picture(width: number, height: number, rgb: [number, number, number]): Uint8Array {
  return makePng(width, height, (x, y) =>
    x < 4 || y < 4 || x >= width - 4 || y >= height - 4 ? [255, 255, 255, 255] : [...rgb, 255],
  );
}

/** The pictures of the test, by file name. */
const PICTURES: Record<string, Uint8Array> = {
  'Results.png': picture(160, 90, [220, 40, 60]),
  'Intro.png': picture(120, 120, [40, 200, 90]),
  'Profile.png': picture(64, 64, [250, 200, 30]),
  'Project.png': picture(80, 40, [30, 120, 240]),
  'Thumb.png': picture(100, 60, [180, 60, 220]),
  'Loose.png': picture(50, 50, [90, 90, 90]),
};

/** The hash the library names a picture of the test by. */
function hashOf(name: string): string {
  return createHash('sha256').update(PICTURES[name]!).digest('hex');
}

let launched: LaunchedApp;
let page: Page;
let pictures: string;

/** A screenshot named `name`, once the parts `ready` (the studio's by default) are laid out. */
async function shot(name: string, ready = [CANVAS, '[data-studio="library"]']): Promise<void> {
  await waitForStableLayout(page, ready);
  await page.screenshot({ path: path.join(screenshotDir, `${name}.png`) });
  const extra = process.env.ORD_SCENE_ELEMENT_SHOTS;
  if (extra) {
    await mkdir(extra, { recursive: true });
    await page.screenshot({ path: path.join(extra, `${name}.png`) });
  }
}

/** Sets the inspector's field `field` to `value` and commits it. */
async function setField(field: string, value: number): Promise<void> {
  await page.evaluate(
    ([field, value]) => {
      const input = document.querySelector(`[data-field="${field}"]`) as HTMLInputElement;
      input.value = String(value);
      input.dispatchEvent(new Event('change'));
    },
    [field, value] as const,
  );
}

/** Waits for the project kept to have the element `id` with `match` true of it. */
async function waitForElement(
  id: string,
  match: (element: Awaited<ReturnType<typeof savedLayout>>[number]) => boolean,
): Promise<void> {
  await expect
    .poll(async () => {
      const element = (await savedLayout(page)).find((entry) => entry.id === id);
      return element !== undefined && match(element);
    })
    .toBe(true);
}

/** Shows the scene of the clip `clip` on the monitor, where it is named `name`. */
async function showScene(clip: string, name: string): Promise<void> {
  await page.click(`[data-clip="${clip}"]`);
  await page.waitForSelector(`${MONITOR}[data-scene="${name}"]`);
  await page.waitForSelector(`${CANVAS}[data-covered="true"]`);
}

/**
 * The pixels of the canvas under the box `rect` (reference pixels), without the monitor's
 * outlines over it.
 */
async function pixelsUnder(rect: { x: number; y: number; width: number; height: number }) {
  const outlines = (shown: boolean) =>
    page.evaluate((shown) => {
      for (const node of document.querySelectorAll<HTMLElement>('.studio-sel, .studio-hover')) {
        node.style.visibility = shown ? '' : 'hidden';
      }
    }, shown);
  await outlines(false);
  try {
    const canvas = (await page.locator(CANVAS).boundingBox())!;
    const scale = canvas.width / 1920;
    // Two frames, so that what the last change drew is on the canvas.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    return await page.screenshot({
      clip: {
        x: canvas.x + rect.x * scale,
        y: canvas.y + rect.y * scale,
        width: rect.width * scale,
        height: rect.height * scale,
      },
    });
  } finally {
    await outlines(true);
  }
}

/** The pixels under `rect` once they stay the same for a while (the canvas drawn). */
async function stablePixels(rect: { x: number; y: number; width: number; height: number }) {
  let last = await pixelsUnder(rect);
  for (let tries = 0; tries < 50; tries++) {
    await page.waitForTimeout(200);
    const now = await pixelsUnder(rect);
    if (now.equals(last)) return now;
    last = now;
  }
  throw new Error('The canvas keeps changing');
}

/**
 * Makes the page's pictures and videos of the library arrive `ms` late from now on (0: on time
 * again), so that a picture is loaded only after the monitor has drawn its scene.
 */
async function delayLibraryFiles(ms: number): Promise<void> {
  await page.evaluate((ms) => {
    const page = window as typeof window & { __onTimeFetch?: typeof fetch };
    page.__onTimeFetch ??= window.fetch;
    const onTime = page.__onTimeFetch;
    window.fetch =
      ms === 0
        ? onTime
        : async (input, init) => {
            const url =
              typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
            if (url.startsWith('ord://asset/')) await new Promise((wait) => setTimeout(wait, ms));
            return onTime.call(window, input, init);
          };
  }, ms);
}

/** Selects the element `id` from the Layers tab. */
async function selectLayer(id: string): Promise<void> {
  await page.click('[data-tab="layers"]');
  await page.click(`[data-layer="${id}"]`);
  await page.waitForSelector('[data-studio="selection"]:not([hidden])');
}

/** Adds a text written `text` at (`x`, `y`) to the scene shown; resolves to its id. */
async function addText(text: string, x: number, y: number): Promise<string> {
  const id = await addElement(page, 'text');
  await placeElement(page, id, x, y);
  await page.fill('[data-field="option-text"]', text);
  await page.locator('[data-field="option-text"]').blur();
  await waitForElement(id, (element) => element.options.text === text);
  return id;
}

/** Adds the picture `name` at (`x`, `y`) to the scene shown; resolves to its id. */
async function addPicture(name: string, x: number, y: number): Promise<string> {
  const id = await addElement(page, 'image');
  await choosePicture(launched.app, page, path.join(pictures, name), name);
  await placeElement(page, id, x, y);
  return id;
}

/** Which clip of `clips` frame `n` of `fps` shows. */
function clipOfFrame(clips: readonly ProgramClip[], n: number, fps: number): ProgramClip | null {
  const time = frameTime(n, fps);
  return clips.find((clip) => clip.start <= time && time < clip.start + clip.duration) ?? null;
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await mkdir(screenshotDir, { recursive: true });
  pictures = path.join(launched.tempDir, 'pictures');
  await mkdir(pictures, { recursive: true });
  for (const [name, bytes] of Object.entries(PICTURES)) {
    await writeFile(path.join(pictures, name), bytes);
  }
  await openAutoStudio(launched, syntheticOsuFile('click.wav', 'Auto Test', 4, IDS));
});

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('the elements of the scenes', () => {
  /** The elements added to the scenes. */
  const added: string[] = [];
  let job: ExportJob;

  it('are added, drawn, moved and resized on the results while its clip shows', async () => {
    await showScene('results', 'Results');
    const text = await addText('Results of {player} · {acc}% · {status}', 640, 40);
    // The middle of where the picture goes (its box is 320×180), before it is added.
    const middle = { x: 1640, y: 890, width: 40, height: 20 };
    const scene = await stablePixels(middle);
    // The picture arrives after the scene is drawn with it (as it may on a busy computer): it is
    // drawn once it is loaded, though nothing else changes.
    await delayLibraryFiles(1500);
    const banner = await addPicture('Results.png', 1500, 820);
    added.push(text, banner);
    const elements = await savedLayout(page);
    for (const id of [text, banner]) {
      expect(elements.find((element) => element.id === id)?.scenes).toEqual(['results']);
    }
    // The inspector lists the scenes the picture shows in, the results on.
    await page.waitForSelector(
      '[data-studio="inspector"] .studio-scene[data-scene="results"][aria-pressed="true"]',
    );
    expect(
      await page.isVisible(
        '[data-studio="inspector"] .studio-scene[data-scene="gameplay"][aria-pressed="false"]',
      ),
    ).toBe(true);
    await shot('scene-elements-results');

    // The monitor draws the picture over the scene where it is, and the scene again where it was.
    expect((await savedLayout(page)).find((element) => element.id === banner)!.rect).toEqual({
      x: 1500,
      y: 820,
      width: 320,
      height: 180,
    });
    const sceneShows = async () => (await pixelsUnder(middle)).equals(scene);
    await expect.poll(sceneShows, { timeout: 10_000 }).toBe(false);
    await delayLibraryFiles(0);
    await selectLayer(banner);
    await placeElement(page, banner, 1500, 600);
    await expect.poll(sceneShows, { timeout: 10_000 }).toBe(true);

    // Selected and dragged on the monitor (without snapping), and resized in the inspector.
    await selectLayer(text);
    const box = (await page.locator('[data-studio="selection"]').boundingBox())!;
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const before = (await savedLayout(page)).find((element) => element.id === text)!.rect!;
    await page.keyboard.down('Alt');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 60, from.y + 80, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await waitForElement(text, (element) => (element.rect?.y ?? 0) > before.y + 40);
    await setField('transform-width', 900);
    await waitForElement(text, (element) => element.rect?.width === 900);
    // Still on the results.
    expect(await page.isVisible(`${MONITOR}[data-scene="Results"]`)).toBe(true);
    await shot('scene-elements-results-moved');
    expect(launched.consoleErrors).toEqual([]);
  });

  it('are added to the player card while its clip shows', async () => {
    await showScene('player-card', 'Player card');
    const text = await addText('Now playing {title} [{diff}]', 560, 60);
    const intro = await addPicture('Intro.png', 120, 820);
    added.push(text, intro);
    const elements = await savedLayout(page);
    for (const id of [text, intro]) {
      expect(elements.find((element) => element.id === id)?.scenes).toEqual(['playerCard']);
    }
    await page.waitForSelector(
      '[data-studio="inspector"] .studio-scene[data-scene="playerCard"][aria-pressed="true"]',
    );
    await shot('scene-elements-player-card');
    expect(launched.consoleErrors).toEqual([]);
  });

  it('are drawn the same in every export, and in their scenes only', async () => {
    job = await playerJob(page);
    expect(job.look.assets.map((asset) => asset.name).sort()).toEqual(['Intro.png', 'Results.png']);
    const out = path.join(launched.tempDir, 'out');
    const first = await runExport(page, quickJob(job, out, 'first'));
    expect(first.error).toBeNull();
    const second = await runExport(page, quickJob(job, out, 'second'));
    expect(second.error).toBeNull();
    const drawn = await drawnFrameHashes(page, first);
    expect(await drawnFrameHashes(page, second)).toEqual(drawn);

    const plain = structuredClone(job);
    plain.look.layout.elements = plain.look.layout.elements.filter(
      (element) => !added.includes(element.id),
    );
    plain.look.assets = [];
    const without: ExportQueueItem = await runExport(page, quickJob(plain, out, 'plain'));
    expect(without.error).toBeNull();
    const plainDrawn = await drawnFrameHashes(page, without);
    expect(plainDrawn.length).toBe(drawn.length);

    const clips = await exportedClips(page, first);
    const tally = new Map<string, { frames: number; differing: number }>();
    for (const [n, hash] of drawn.entries()) {
      const clip = clipOfFrame(clips, n, 30);
      const name = clip === null ? 'none' : clip.kind === 'scene' ? clip.scene : clip.kind;
      const counts = tally.get(name) ?? { frames: 0, differing: 0 };
      counts.frames++;
      if (hash !== plainDrawn[n]) counts.differing++;
      tally.set(name, counts);
    }
    const of = (name: string) => tally.get(name) ?? { frames: 0, differing: 0 };
    // Drawn over every frame of their scenes…
    for (const scene of ['playerCard', 'results']) {
      expect(of(scene).frames).toBeGreaterThan(30);
      expect(of(scene).differing).toBeGreaterThan(of(scene).frames * 0.9);
    }
    // …and nowhere else.
    for (const name of ['beatmapCard', 'gameplay']) {
      expect(of(name).frames).toBeGreaterThan(30);
      expect(of(name).differing).toBe(0);
    }

    // A frame of each scene, for the eye.
    await mkdir(framesDir, { recursive: true });
    const extra = process.env.ORD_SCENE_ELEMENT_SHOTS;
    for (const scene of ['playerCard', 'results'] as const) {
      const clip = clips.find((entry) => entry.kind === 'scene' && entry.scene === scene)!;
      const png = path.join(framesDir, `export-${scene}.png`);
      extractFrame(path.join(out, first.fileName), (clip.start + clip.duration / 2) / 1000, png);
      if (extra) await copyFile(png, path.join(extra, `export-${scene}.png`));
    }
  });
});

describe('the tokens of the text in the gameplay', () => {
  it('write the date, the skin, the status and the page, as the thumbnail does', async () => {
    // Back to the gameplay (Esc drops the scene's clip with the selection).
    await page.keyboard.press('Escape');
    await page.waitForSelector(`${CANVAS}[data-covered="false"]`);
    const id = await addText('{date} · {skin} · {status} · {beatmap_url}', 360, 980);
    await setField('transform-width', 1200);
    await waitForElement(id, (element) => element.rect?.width === 1200);
    // The skin's name comes with the widgets' sources.
    const values = (await waitForPlayback(page, (now) => (now.text.skin ?? '') !== '')).text;
    // Auto's play is dated the day it is shown.
    expect(values.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(values.status).toBe('FC');
    expect(values.beatmap_url).toBe('https://osu.ppy.sh/beatmapsets/1234#osu/4321');
    expect((await savedLayout(page)).find((element) => element.id === id)?.scenes).toEqual([
      'gameplay',
    ]);
    await shot('scene-elements-gameplay-tokens');

    // The thumbnail's YouTube title writes the same values.
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.waitForSelector('.playback[data-workspace="thumbnail"] [data-thumb="canvas"]');
    await page.click('.thumb-insp [data-tab="youtube"]');
    await page.fill('[data-yt="title"]', '{date}|{skin}|{status}|{beatmap_url}');
    await expect
      .poll(() => page.textContent('[data-yt-preview="title"]'))
      .toBe([values.date, values.skin, values.status, values.beatmap_url].join('|'));
    await page.click('[data-segmented="studio-workspace"] [data-value="video"]');
    await page.waitForSelector('.playback[data-workspace="video"]');
    expect(launched.consoleErrors).toEqual([]);
  });
});

describe('removing the unused files', () => {
  it('keeps those of a style profile, a project and a thumbnail, and removes the others', async () => {
    // A picture only a style profile keeps: added, saved in the profile, then deleted.
    const kept = await addPicture('Profile.png', 40, 40);
    await page.click('[data-tab="presets"]');
    await page.click('[data-studio="save-profile"]');
    await page.waitForSelector('dialog[data-dialog="profile-name"][open]');
    await page.fill('[data-field="profile-name"]', 'With a picture');
    await page.click('dialog[data-dialog="profile-name"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="profile-name"]', { state: 'detached' });
    const profiled = async (): Promise<StoredProfile | undefined> =>
      (await invoke(page, 'profiles.list', {})).find(
        (entry: StoredProfile) => entry.profile.manifest.name === 'With a picture',
      );
    await expect.poll(profiled, { timeout: 10_000 }).toBeDefined();
    await selectLayer(kept);
    await page.click('[data-studio="delete-element"]');
    await expect
      .poll(async () => (await savedLayout(page)).some((element) => element.id === kept))
      .toBe(false);
    // A picture only the project keeps, after the profile was saved.
    await addPicture('Project.png', 40, 200);
    // A picture only the project's thumbnail keeps.
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.waitForSelector('.playback[data-workspace="thumbnail"] [data-thumb="canvas"]');
    await answerImportDialog(launched.app, [path.join(pictures, 'Thumb.png')]);
    await page.click('[data-thumb-add="image"]');
    await page.waitForFunction(
      (hash) => (localStorage.getItem('ord.projects') ?? '').includes(hash),
      hashOf('Thumb.png'),
    );
    await page.click('[data-segmented="studio-workspace"] [data-value="video"]');
    // A picture nothing keeps.
    await answerImportDialog(launched.app, [path.join(pictures, 'Loose.png')]);
    await invoke(page, 'dialog.pickAsset', { types: ['png'] });

    // Each is kept by its own source only.
    const storage = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    expect(storage).not.toContain(hashOf('Profile.png'));
    expect(storage).toContain(hashOf('Project.png'));
    expect(storage).toContain(hashOf('Thumb.png'));
    expect(storage).not.toContain(hashOf('Loose.png'));
    expect(JSON.stringify((await profiled())!.profile)).toContain(hashOf('Profile.png'));
    expect(JSON.stringify(await invoke(page, 'profiles.list', {}))).not.toContain(
      hashOf('Project.png'),
    );

    // Out of the studio (whose undo history keeps what it could bring back), with every file
    // older than the minutes a file just added is kept for.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    const folder = path.join(launched.tempDir, 'library', 'assets');
    const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
    for (const file of await readdir(folder)) {
      await utimes(path.join(folder, file), hourAgo, hourAgo);
    }

    await page.click('#settings-button');
    await page.waitForSelector('.settings');
    await page.click('[data-category="library"]');
    await page.waitForSelector('[data-setting="unused-files"] [data-unused-files="1"]');
    expect(await page.textContent('[data-setting="unused-files"]')).toMatch(
      /1 file unused · [\d.]+ (?:bytes|KB)/,
    );
    await shot('scene-elements-unused-files', ['.settings']);
    // Cancelled, nothing is removed.
    await page.click('[data-action="remove-unused-files"]');
    await page.waitForSelector('dialog[data-dialog="confirm-remove-unused"][open]');
    await page.click('dialog[data-dialog="confirm-remove-unused"] [data-action="cancel"]');
    await page.waitForSelector('dialog[data-dialog="confirm-remove-unused"]', {
      state: 'detached',
    });
    expect(await invoke(page, 'assets.list', {})).toHaveLength(Object.keys(PICTURES).length);
    // Confirmed, the unused one goes.
    await page.click('[data-action="remove-unused-files"]');
    await page.click('dialog[data-dialog="confirm-remove-unused"] [data-action="confirm"]');
    await page.waitForSelector('[data-setting="unused-files"] [data-unused-files="0"]');
    expect(await page.isDisabled('[data-action="remove-unused-files"]')).toBe(true);
    const left = (await invoke(page, 'assets.list', {})).map((file) => file.name).sort();
    expect(left).toEqual(
      Object.keys(PICTURES)
        .filter((name) => name !== 'Loose.png')
        .sort(),
    );
    expect(launched.consoleErrors).toEqual([]);
  });
});
