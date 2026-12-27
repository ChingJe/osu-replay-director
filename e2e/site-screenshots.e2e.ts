// Takes the pictures of the manual site. Every `<Shot name>` and `<HomePicture picture>` of the
// pages under `site/` has one step here that drives the app to what the text describes and saves
// `site/public/screenshots/<name>.png`; a name without a step, or a step without a name, fails.
// The video and the sharing preview are `site-video.e2e.ts`.
// Runs only when ORD_SITE_SHOTS is set (`npm run site:shots -- pictures`).
//
// The pictures are public, so nothing of this computer may be in them, and of players only the one
// who agreed to it: the app starts on temporary data folders with no osu! installation. Every
// picture that shows a beatmap shows the real ranked sets of Featured Artists that the site maps
// manifest names (`test-support/site-maps.ts`); the run fails when the manifest or a file of it is
// missing, it never falls back to made-up beatmaps. The replays are that player's own, and so are
// the name, the picture and the profile. The osu! API and the update check are the application's
// only connections of its own; both are answered by fakes in the main process, so no request
// leaves the machine and no real key is typed. The other players of the leaderboard are made up.
import { mkdir, readdir, readFile, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Locator } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { lookKey } from '../packages/core/src/edit/clip-look.ts';
import type { TimelineEdit } from '../packages/core/src/edit/ops/timeline-edit.ts';
import type { ThemeItemId } from '../packages/core/src/index.ts';
import { answerImportDialog, importFiles, invoke } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { closeOpenDialogs, PANEL, putRowOnTimeline } from './media-panel.ts';
import { clickTimeline, pausePlayback, playbackSnapshot, waitForPlayback } from './player.ts';
import { previewHash, waitForPreview } from './preview-rig.ts';
import { waitForInspector } from './inspector.ts';
import { leaveToLibrary } from './screen-report.ts';
import { writeResult } from './shots.ts';
import {
  applyLook,
  calm,
  captureData,
  checkReplays,
  enabled,
  framePng,
  launched,
  launchSiteApp,
  maps,
  momentMs,
  openSecondReplay,
  originalsDir,
  page,
  selectInLibrary,
  settle,
  siteDir,
  studioIsReady,
  WINDOW,
} from './site-app.ts';
import { SITE_LEADERBOARD_NAMES } from '../test-support/site-leaderboard.ts';
import { savedClipIdsOfType, savedElementClips, selectClip } from './studio-elements.ts';
import { setStylesOpen } from './style-menu.ts';
import { ffmpeg } from './test-videos.ts';
import { setThemeOpen } from './theme-section.ts';
import { markAt, rulerBox, xOfTime } from './timeline-parts.ts';
import { calendarNow } from './timing.ts';

/** The names of the `<Shot>` tags of the pages of the site. */
async function shotNames(): Promise<string[]> {
  const names: string[] = [];
  const files = await readdir(siteDir, { recursive: true, encoding: 'utf8' });
  for (const file of files) {
    const parts = file.split(path.sep);
    if (!file.endsWith('.md') || ['.vitepress', 'node_modules', 'public'].includes(parts[0]!))
      continue;
    const text = await readFile(path.join(siteDir, file), 'utf8');
    for (const [tag, element] of text.matchAll(/<(Shot|HomePicture)\b[^>]*>/g)) {
      const attribute = element === 'Shot' ? /\sname\s*=\s*"([^"]*)"/ : /\spicture\s*=\s*"([^"]*)"/;
      const name = attribute.exec(tag)?.[1];
      if (name === undefined) continue;
      // The name becomes a file name under `site/public/screenshots`: never a path.
      if (path.basename(name) !== name || !/^[a-z0-9][a-z0-9-]*$/.test(name)) {
        throw new Error(`The picture "${name}" of ${file} is not a plain file name`);
      }
      names.push(name);
    }
  }
  return [...new Set(names)];
}

/** Where the horizontal version stood when the vertical one was opened, video ms. */
let horizontalAtMs = 0;
const shown = new Set<string>();

/** A rectangle of the page, in CSS pixels. */
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The smallest box that holds every one of `boxes`. */
function union(boxes: readonly Box[]): Box {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((box) => box.x + box.width)) - x,
    height: Math.max(...boxes.map((box) => box.y + box.height)) - y,
  };
}

/** Lets a menu, a dialog or a tip that is still fading in arrive. */
const arrived = () => waitForStableLayout(page, []);

/** Where the elements `targets` are on the page, as one box. */
async function boxOf(...targets: Locator[]): Promise<Box> {
  await arrived();
  return union(await Promise.all(targets.map(async (target) => (await target.boundingBox())!)));
}

/** Writes the part `clip` of the window to `file`. */
async function writePicture(file: string, clip: Parameters<typeof captureData>[0]): Promise<void> {
  await writeFile(file, Buffer.from(await captureData(clip), 'base64'));
}

/**
 * Saves a picture of the page as `name`: the whole window, or `clip` (an element, or a box of
 * the page) with a margin.
 */
async function save(
  name: string,
  clip?: { target: Locator | Box; margin?: number } | undefined,
): Promise<void> {
  await arrived();
  await mkdir(originalsDir, { recursive: true });
  const file = path.join(originalsDir, `${name}.png`);
  if (clip === undefined) {
    // Without the footer of the library screen, which names the folder of this computer's library.
    const version = page.locator('span[data-field="version"]');
    const footer = (await version.isVisible()) ? await version.locator('..').boundingBox() : null;
    const height = footer?.y ?? WINDOW.height;
    await writePicture(file, { x: 0, y: 0, width: WINDOW.width, height });
  } else {
    const box = 'boundingBox' in clip.target ? (await clip.target.boundingBox())! : clip.target;
    const margin = clip.margin ?? 12;
    const x = Math.max(0, Math.floor(box.x - margin));
    const y = Math.max(0, Math.floor(box.y - margin));
    await writePicture(file, {
      x,
      y,
      width: Math.min(WINDOW.width - x, Math.ceil(box.width + 2 * margin)),
      height: Math.min(WINDOW.height - y, Math.ceil(box.height + 2 * margin)),
    });
  }
  shown.add(name);
}

async function openShape(shape: 'horizontal' | 'vertical'): Promise<void> {
  const side = `[data-studio="shape"] [data-shape="${shape}"]`;
  await page.click(side);
  await page.waitForSelector(`${side}[aria-pressed="true"]`, { timeout: 60_000 });
  await page.waitForSelector('[data-studio="shape"]:not([aria-busy])');
  await page.waitForSelector('.playback[data-studio][data-state="ready"]', { timeout: 60_000 });
  await waitForPreview(page, (now) => now.ready);
}

async function applyVertical(look: string): Promise<void> {
  const row = `[data-layout-preset="builtin:${look}-vertical"]`;
  await page.click(row);
  await page.waitForSelector(`${row}[aria-pressed="true"]`);
  await calm();
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}

/** Opens a category of the settings. */
async function openSettings(category: string): Promise<void> {
  await page.click('#settings-button');
  await page.click(`[data-category="${category}"]`);
}

/** The monitor with the bar over it, from `left` (CSS pixels of the window) or its own edge. */
async function monitorFrom(left: number): Promise<Box> {
  const head = (await page.locator('.studio-monhead').boundingBox())!;
  const canvas = (await page.locator('.playback-stage .preview-canvas').boundingBox())!;
  const x = Math.max(left, head.x);
  // The marks at the corners stand a little outside the picture.
  const bottom = canvas.y + canvas.height + 16;
  return { x, y: head.y, width: head.x + head.width - x, height: bottom - head.y };
}

/** Chooses what the monitor shades of a vertical video. */
async function chooseSafeAreas(platforms: string): Promise<void> {
  await page.click('[data-select="platform-areas"] .select__btn');
  await page.click(`[data-select="platform-areas"] [role="option"][data-value="${platforms}"]`);
  await calm();
}

/** Scrolls the tracks of the time line `by` pixels down from the top. */
async function scrollTimelineToTop(): Promise<void> {
  await page.evaluate(() => {
    document.querySelector('[data-studio="timeline-scroll"]')!.scrollTop = 0;
    return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
}

/** Puts the playhead at video time `ms` with a click on the ruler. */
async function clickRuler(ms: number): Promise<void> {
  const ruler = await rulerBox(page);
  // A pixel in, for the start of the video.
  const x = Math.max(await xOfTime(page, ms), ruler.x + 2);
  await page.mouse.click(x, ruler.y + ruler.height / 2);
}

/** Zooms the time line in until a second of video is `px` pixels wide or more. */
async function zoomTimeline(px: number): Promise<void> {
  const second = async () =>
    1000 * Number(await page.getAttribute('[data-px-per-ms]', 'data-px-per-ms'));
  for (let times = 0; times < 20 && (await second()) < px; times++) {
    await page.click('[data-studio="zoom-in"]');
  }
  expect(await second()).toBeGreaterThanOrEqual(px);
}

/** The row of a replay of `title` in the Replays tab. */
const replayRow = (title: string): Locator =>
  page.locator('#replay-table [data-replay]', { hasText: title }).first();

async function edit(change: TimelineEdit): Promise<void> {
  const refused = await page.evaluate((asked) => window.__ordTestEdit!(asked), change);
  expect(refused).toBeNull();
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}

/** The box a clip draws its element in, in the pixels of a 1920 wide frame. */
async function elementBox(id: string): Promise<Box> {
  const clip = (await savedElementClips(page)).find((entry) => entry.id === id)!;
  const rects = await page.evaluate(() => window.__ordTestPreview!.rects());
  const box = clip.transform.rect ?? rects[lookKey(clip)];
  if (box === undefined) throw new Error('The element is not in the frame on show');
  return box;
}

/** Cuts `part`, given on a 1920 wide frame, out of the frame `from`, which is `k` times as wide. */
function crop(from: string, part: Box, k: number, to: string): void {
  const x = Math.max(0, Math.round(part.x * k));
  const y = Math.max(0, Math.round(part.y * k));
  const size = `min(${Math.round(part.width * k)}\\,iw-${x}):min(${Math.round(part.height * k)}\\,ih-${y})`;
  ffmpeg(['-i', from, '-vf', `crop=${size}:${x}:${y}`, to]);
}

/** Saves a part of the frame on show, given on a 1920 wide frame, as the picture `name`. */
async function saveFrame(name: string, part: Box): Promise<void> {
  // Cut from the frame the app renders, one device pixel for each of its pixels.
  const folder = path.join(originalsDir, 'frames');
  await mkdir(folder, { recursive: true });
  const frame = await framePng();
  const drawn = (await page.evaluate(() => window.__ordTestPreview!.status().size))!.width;
  crop(frame, part, drawn / 1920, path.join(folder, `${name}.png`));
  shown.add(name);
}

/** Sets the size of the exports, which is also the size of a saved frame. */
async function setExportSize(size: string): Promise<void> {
  // The studio's bar has the player's button, not the library's.
  await page.click('#player-settings-button');
  await page.click('[data-category="video"]');
  await page.click('[data-select="resolution"] .select__btn');
  await page.click(`[data-select="resolution"] [role="option"][data-value="${size}"]`);
  await page.click('[data-settings="close"]');
  await page.waitForSelector('.settings', { state: 'detached' });
  // The preview is made again for the new size.
  await page.waitForFunction(() => window.__ordTestPreview?.status().ready === true);
  await previewHash(page, momentMs());
}

/**
 * Like {@link saveFrame} for a small part, which needs two pixels for each pixel of the part: the
 * preview draws at most 1080 lines, so the frame is one the studio saves at 3840×2160.
 */
async function saveSharpFrame(name: string, part: Box): Promise<void> {
  await setExportSize('3840x2160');
  const assets = () => invoke(page, 'assets.list', {});
  const before = new Set((await assets()).map((asset) => asset.sha256));
  await page.click('[data-studio="save-frame"]');
  const toast = page.locator('.toast', { hasText: 'Frame saved to Media' });
  await toast.waitFor({ timeout: 120_000 });
  const added = (await assets()).find((asset) => !before.has(asset.sha256))!;
  const frame = path.join(launched.dataDir, 'assets', `${added.sha256}.png`);
  expect((await readFile(frame)).readUInt32BE(16)).toBe(3840);
  crop(frame, part, 2, path.join(originalsDir, `${name}.png`));
  // Out of the project's media again, which later pictures show.
  await page.keyboard.press('Control+KeyZ');
  await setExportSize('1920x1080');
  await toast.waitFor({ state: 'detached', timeout: 60_000 });
  shown.add(name);
}

/** A picture of the inspector from the heading that folds `fold` down, `height` pixels of it. */
async function saveFromHeading(name: string, fold: string, height: number): Promise<void> {
  const inspector = page.locator('[data-studio="inspector"]');
  const heading = inspector.locator(`[data-studio="${fold}"]`);
  await heading.evaluate((element) => element.scrollIntoView({ block: 'start' }));
  await calm();
  await settle(['[data-studio="inspector"]']);
  const panel = (await inspector.boundingBox())!;
  const top = (await heading.boundingBox())!.y - 6;
  await save(name, {
    target: { ...panel, y: top, height: Math.min(height, panel.y + panel.height - top) },
    margin: 0,
  });
}

/** A picture of the inspector's section headed `title`, down to the next heading. */
async function saveSection(name: string, title: string): Promise<void> {
  const inspector = page.locator('[data-studio="inspector"]');
  const heading = inspector.locator('.studio-sec', { hasText: title }).first();
  await heading.evaluate((element) => element.scrollIntoView({ block: 'start' }));
  await settle(['[data-studio="inspector"]']);
  const box = await heading.evaluate((start) => {
    let end: Element = start;
    while (end.nextElementSibling?.matches(':not(.studio-sec)') === true) {
      end = end.nextElementSibling;
    }
    const panel = start.closest('[data-studio="inspector"]')!.getBoundingClientRect();
    const { top } = start.getBoundingClientRect();
    const bottom = Math.min(end.getBoundingClientRect().bottom + 8, panel.bottom);
    return { x: panel.x, y: top, width: panel.width, height: bottom - top };
  });
  await save(name, { target: box, margin: 0 });
}

/** The part of the video the card `name` of the Cards track covers, ms. */
async function cardRange(name: string): Promise<{ from: number; to: number }> {
  const clips = page.locator('[data-lane="cards"] [data-clip]');
  for (let at = 0; at < (await clips.count()); at++) {
    await clips.nth(at).click();
    await waitForInspector(page);
    const inspector = page.locator('[data-studio="inspector"]');
    if ((await inspector.locator('.studio-insp__name').first().innerText()) !== name) continue;
    const times = /(\d+):(\d\d(?:\.\d+)?)\s*–\s*(\d+):(\d\d(?:\.\d+)?)/.exec(
      await inspector.innerText(),
    );
    if (times === null) break;
    const ms = (minutes: string, seconds: string) =>
      (Number(minutes) * 60 + Number(seconds)) * 1000;
    return { from: ms(times[1]!, times[2]!), to: ms(times[3]!, times[4]!) };
  }
  throw new Error(`No range of the card "${name}" in the inspector`);
}

describe.skipIf(!enabled)('the pictures of the manual site', () => {
  const steps: Record<string, () => Promise<void>> = {};

  beforeAll(async () => {
    await launchSiteApp({ connected: false, density: 2 });
  }, 300_000);

  afterEach(async () => {
    await page.mouse.up().catch(() => undefined);
    // A step that failed must not leave a dialog or the settings over the next one.
    await closeOpenDialogs(page).catch(() => undefined);
    if (await page.isVisible('.settings').catch(() => false)) await page.keyboard.press('Escape');
  });

  afterAll(async () => {
    await launched?.close();
  });

  it('has a step for every picture of the pages and a page for every step', async () => {
    const names = (await shotNames()).sort();
    expect(Object.keys(steps).sort()).toEqual(names);
  });

  // Page order of the app: the welcome (nothing imported yet), the settings, the library, the
  // player, then the studio (one play), the dialog and the thumbnail.
  steps['getting-started-welcome'] = async () => {
    await page.waitForSelector('#onboarding');
    await settle(['#onboarding']);
    await save('getting-started-welcome');
  };

  steps['getting-started-api'] = async () => {
    // Before: the wizard's first step; after: the connected state, one above the other in one picture.
    await openSettings('api');
    await page.waitForSelector('[data-api="wizard"][data-step="1"]');
    // The animation stands still, on its second step.
    await page.click('[data-action="key-steps-play"][aria-label="Pause"]');
    await page.click('[data-key-step="2"]');
    const part = async (height: number) => {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      const row = page.locator('[data-setting="api"]');
      await row.evaluate((element) => element.scrollIntoView({ block: 'start' }));
      await settle(['.settings']);
      const box = (await row.boundingBox())!;
      const clip = { x: box.x, y: box.y, width: Math.round(box.width), height };
      const png = await captureData(clip);
      return { png, width: clip.width, height };
    };
    const before = await part(460);
    await page.click('[data-action="api-next"]');
    await page.fill('#api-client-id', '12345');
    await page.fill('#api-secret', 'x'.repeat(40));
    await page.click('[data-action="api-next"]');
    await page.waitForSelector('[data-api="wizard"][data-step="3"]');
    await page.click('[data-action="api-connect"]');
    await page.waitForSelector('[data-api="wizard"] [data-note="success"]');
    await page.click('[data-action="api-finish"]');
    await page.waitForSelector('[data-api="connected"]');
    const after = await part(240);
    const images = [
      ['Before connecting', before],
      ['After connecting', after],
    ] as const;
    await page.evaluate((pictures) => {
      const cover = document.createElement('div');
      cover.id = 'site-shots-cover';
      cover.style.cssText =
        'position:fixed;left:0;top:0;z-index:99999;display:flex;flex-direction:column;gap:20px;padding:20px;background:#17181c;color:#cfd2da;font:600 13px sans-serif';
      for (const [label, { png, width, height }] of pictures) {
        const column = document.createElement('div');
        const caption = document.createElement('div');
        caption.textContent = label;
        caption.style.cssText = 'margin-bottom:8px';
        const img = new Image();
        img.src = `data:image/png;base64,${png}`;
        img.style.cssText = `display:block;width:${width}px;height:${height}px;border:1px solid #333`;
        column.append(caption, img);
        cover.append(column);
      }
      document.body.append(cover);
    }, images);
    await page.evaluate(async () => {
      await Promise.all(
        [...document.querySelectorAll<HTMLImageElement>('#site-shots-cover img')].map((img) =>
          img.decode(),
        ),
      );
    });
    await save('getting-started-api', { target: page.locator('#site-shots-cover'), margin: 0 });
    await page.evaluate(() => document.getElementById('site-shots-cover')?.remove());
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings', { state: 'detached' });
  };

  steps['settings-window'] = async () => {
    // The Playback category: it names no folder or account of this computer.
    await openSettings('playback');
    await page.waitForSelector('.settings');
    await settle(['.settings']);
    await save('settings-window');
    await page.fill('[data-setting-slider="background-dim"]', '90');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings', { state: 'detached' });
  };

  steps['library-overview'] = async () => {
    const replays = maps.sets.flatMap((set) => set.replays);
    await checkReplays(replays);
    const result = await importFiles(page, [...maps.sets.map((set) => set.archive), ...replays]);
    expect(result.ok).toBe(true);
    await page.waitForSelector(`#beatmap-sets[data-count="${maps.sets.length}"]`, {
      timeout: 120_000,
    });
    // The list's header shows a progress while the star ratings of the new sets are computed.
    await page.waitForFunction(() => !document.body.innerText.includes('Computing '), undefined, {
      timeout: 120_000,
    });
    await selectInLibrary(maps.detail);
    await page.waitForSelector('#detail [data-replay]');
    await settle(['#beatmap-sets', '#detail']);
    await save('library-overview');
  };

  steps['first-video-choose-replay'] = async () => {
    await selectInLibrary(maps.play);
    await page.waitForSelector('#detail [data-replay]');
    await settle(['#detail']);
    const detail = (await page.locator('#detail').boundingBox())!;
    const art = (await page.locator('#detail .detail__head').boundingBox())!;
    const top = art.y + art.height;
    await save('first-video-choose-replay', {
      target: { x: detail.x, y: top, width: detail.width, height: 500 },
      margin: 0,
    });
  };

  steps['library-replays'] = async () => {
    await page.click('[data-tab="replays"]');
    await replayRow(maps.play.set.title).click();
    await settle(['#replay-table', '#replay-panel']);
    await save('library-replays');
    await page.click('[data-tab="beatmaps"]');
  };

  steps['playback-overview'] = async () => {
    await selectInLibrary(maps.play);
    await page.waitForSelector('#detail [data-replay] [data-action="play-replay"]');
    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (now) => now.playing);
    const paused = await pausePlayback(page);
    // A click lands on a pixel of the bar, so it goes just before the moment and the rest is
    // stepped by frames.
    await clickTimeline(page, maps.playMomentMs - 200, paused.range);
    for (let i = 0; i < 40; i++) {
      if ((await playbackSnapshot(page))!.time >= maps.playMomentMs) break;
      await page.keyboard.press('Period');
    }
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await waitForPlayback(
      page,
      ({ widgets }) =>
        widgets?.leaderboard?.rows.some((row) => SITE_LEADERBOARD_NAMES.includes(row.username)) ===
        true,
    );
    await settle(['.playback-stage canvas']);
    await save('playback-overview');
  };

  steps['first-video-edit-button'] = async () => {
    // The bottom-right end of the player's controls, with the button that opens the studio.
    const button = (await page.locator('[data-player="studio"]').boundingBox())!;
    await settle(['[data-player="studio"]']);
    const left = button.x - 30;
    await save('first-video-edit-button', {
      target: { x: left, y: button.y, width: WINDOW.width - left, height: button.height },
      margin: 10,
    });
  };

  steps['studio-overview'] = async () => {
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await page.waitForSelector('.playback-stage .preview-canvas', { state: 'attached' });
    // The picture of the Showcase layout preset: more elements than the default has.
    await page.click('[data-tab="layouts"]');
    await page.click('[data-layout-preset="builtin:showcase"]');
    await page.waitForSelector('[data-layout-preset="builtin:showcase"][aria-pressed="true"]');
    await calm();
    await settle(['.playback-stage .preview-canvas', '[data-studio="timeline"]']);
    await save('studio-overview');
  };

  steps['first-video-export-button'] = async () => {
    // The right end of the studio's top bar, with the button that opens the export dialog.
    const button = (await page.locator('#export-video-button').boundingBox())!;
    await settle(['.playback-top']);
    const left = button.x - 220;
    await save('first-video-export-button', {
      target: { x: left, y: button.y, width: WINDOW.width - left, height: button.height },
      margin: 10,
    });
  };

  steps['studio-vertical'] = async () => {
    horizontalAtMs = await page.evaluate(() => window.__ordTestPreview!.time());
    await openShape('vertical');
    await page.click('[data-tab="layouts"]');
    await applyVertical('arc');
    const momentMs = 60 * 1000;
    await previewHash(page, momentMs);
    await settle(['.playback-stage .preview-canvas', '[data-studio="timeline"]']);
    await save('studio-vertical');
  };

  steps['vertical-video-switch'] = async () => {
    await page.mouse.move(2, 2);
    const name = page.locator('[data-studio="project-name"]');
    const shape = page.locator('[data-studio="shape"]');
    await save('vertical-video-switch', { target: await boxOf(name, shape), margin: 6 });
  };

  steps['vertical-video-studio'] = async () => {
    // Another layout and moment than the picture of the home page.
    await applyVertical('block');
    await previewHash(page, 45_000);
    await page.mouse.move(2, 2);
    await settle(['.playback-stage .preview-canvas', '[data-studio="timeline"]']);
    await save('vertical-video-studio');
    // Back to what the pictures after this one show.
    await applyVertical('arc');
    await previewHash(page, 60_000);
  };

  steps['studio-safe-areas'] = async () => {
    await chooseSafeAreas('shorts');
    // Open again, so that the picture names the other choices.
    await page.click('[data-select="platform-areas"] .select__btn');
    const menu = page.locator('[data-select="platform-areas"] [role="listbox"]');
    await menu.waitFor();
    await page.mouse.move(2, 2);
    await settle(['[data-select="platform-areas"] [role="listbox"]']);
    const canvas = (await page.locator('.playback-stage .preview-canvas').boundingBox())!;
    // Beside the picture, not over what it shades.
    expect((await menu.boundingBox())!.x).toBeGreaterThan(canvas.x + canvas.width);
    // Without most of the black beside a vertical picture.
    await save('studio-safe-areas', { target: await monitorFrom(canvas.x - 30), margin: 0 });
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });
    await chooseSafeAreas('off');
  };

  steps['layout-presets-vertical'] = async () => {
    const momentMs = 20 * 1000;
    const frames: string[] = [];
    for (const look of ['arc', 'hairline', 'facet']) {
      await applyVertical(look);
      await previewHash(page, momentMs);
      const url = await page.evaluate(() => window.__ordTestPreview!.png());
      const file = path.join(launched.tempDir, `vertical-${look}.png`);
      await writeFile(file, Buffer.from(url!.split(',')[1]!, 'base64'));
      frames.push(file);
    }
    // Two pixels for each CSS pixel, like the pictures of the window.
    const small = 'scale=1080:1920:flags=lanczos,format=rgba';
    const gap = 'pad=1140:1920:0:0:color=black@0';
    ffmpeg([
      ...frames.flatMap((file) => ['-i', file]),
      '-filter_complex',
      `[0]${small},${gap}[a];[1]${small},${gap}[b];[2]${small}[c];[a][b][c]hstack=3`,
      path.join(originalsDir, 'layout-presets-vertical.png'),
    ]);
    shown.add('layout-presets-vertical');
    // The next steps go on in the horizontal version, where it was left.
    await openShape('horizontal');
    await page.waitForSelector('[data-layout-preset="builtin:showcase"][aria-pressed="true"]');
    await previewHash(page, horizontalAtMs);
  };

  steps['studio-select-element'] = async () => {
    // The strain graph of the Showcase layout, at the left of the picture.
    const box = (await page.locator('.playback-stage .preview-canvas').boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.098, box.y + box.height * 0.267);
    await page.waitForSelector('[data-studio="selection"]:not([hidden])');
    await waitForInspector(page);
    // The inspector's heading names the clip that the click selected.
    expect(
      await page.locator('[data-studio="inspector"] .studio-insp__name').first().innerText(),
    ).toBe('Strain graph');
    await calm();
    await settle(['.playback-stage .preview-canvas']);
    await save('studio-select-element', { target: await monitorFrom(0), margin: 0 });
  };

  steps['studio-timeline'] = async () => {
    await page.keyboard.press('Control+Shift+KeyA');
    // Opens the groups of tracks, one at a time: the timeline draws its rows again as one opens.
    for (let tries = 0; tries < 4; tries++) {
      const pressed = await page.evaluate(() => {
        const button = document.querySelector<HTMLElement>(
          '[data-act="collapse"][aria-label^="Expand"]',
        );
        button?.click();
        return button !== null;
      });
      if (!pressed) break;
      await waitForStableLayout(page, ['[data-studio="timeline"]']);
    }
    await settle(['[data-studio="timeline"]']);
    await save('studio-timeline', { target: page.locator('[data-studio="timeline"]'), margin: 0 });
  };

  steps['style-packs-picker'] = async () => {
    // The player card at the start of the video: a card shows a picture of each style.
    const card = page.locator('[data-lane="cards"] [data-kind="scene"]').first();
    await card.click();
    await waitForInspector(page);
    await setStylesOpen(page, true);
    await settle(['[data-studio="style-picker"]']);
    await save('style-packs-picker', {
      target: page.locator('[data-studio="inspector"]'),
      margin: 0,
    });
  };

  steps['export-dialog'] = async () => {
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await settle(['dialog[data-dialog="export"]']);
    await save('export-dialog', {
      target: page.locator('dialog[data-dialog="export"]'),
      margin: 16,
    });
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  };

  steps['thumbnail-editor'] = async () => {
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.waitForSelector('.playback[data-workspace="thumbnail"] [data-thumb="canvas"]');
    // The button that is now where the click was opens its tooltip, over the switches.
    await page.waitForSelector('.tooltip.is-open');
    await page.mouse.move(WINDOW.width / 2, WINDOW.height - 10);
    await page.waitForSelector('.tooltip.is-open', { state: 'detached' });
    await settle(['[data-thumb="canvas"]']);
    await save('thumbnail-editor');
  };

  // The task pages: back in the video workspace, with the Showcase layout preset on the project.
  steps['first-video-layouts'] = async () => {
    await page.click('[data-segmented="studio-workspace"] [data-value="video"]');
    await page.waitForSelector('[data-studio="timeline"]');
    await page.click('[data-tab="layouts"]');
    await page.waitForSelector('[data-layout-preset="builtin:showcase"]');
    await calm();
    await settle(['.studio-lib']);
    await save('first-video-layouts', { target: page.locator('.studio-lib'), margin: 0 });
  };

  steps['first-video-in-out'] = async () => {
    // Under the buttons, so that both fit in one small picture.
    await markAt(page, 62_000, 'KeyI');
    await markAt(page, 80_000, 'KeyO');
    await page.waitForFunction(() =>
      document.querySelector('[data-studio="io-controls"]')?.textContent?.includes('OUT'),
    );
    await calm();
    await settle(['[data-studio="io-controls"]', '[data-studio="timeline"]']);
    const ruler = await rulerBox(page);
    const buttons = (await page.locator('[data-studio="io-controls"]').boundingBox())!;
    const x = buttons.x - 110;
    await save('first-video-in-out', {
      target: { x, y: buttons.y, width: 400, height: ruler.y + ruler.height - buttons.y },
      margin: 6,
    });
  };

  steps['first-video-export-end'] = async () => {
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.click('[data-segmented="export-range"] [data-value="marks"]');
    await settle(['dialog[data-dialog="export"]']);
    const dialog = (await page.locator('dialog[data-dialog="export"]').boundingBox())!;
    const range = (await page.locator('[data-segmented="export-range"]').boundingBox())!;
    const top = range.y - 12;
    await save('first-video-export-end', {
      target: { ...dialog, y: top, height: dialog.y + dialog.height - top },
      margin: 0,
    });
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    await page.click('button[aria-label="Clear In and Out"]');
    // Where the pictures after this one show the playhead.
    await clickRuler(24_000);
  };

  const saveDialog = 'dialog[data-dialog="layout-preset-save"]';
  steps['layout-presets-save'] = async () => {
    await page.click('[data-studio="save-layout-preset"]');
    await page.waitForSelector(`${saveDialog}[open]`);
    await page.fill('[data-field="layout-preset-name"]', 'My channel look');
    await page.click(`${saveDialog} summary`);
    await settle([saveDialog]);
    await save('layout-presets-save', { target: page.locator(saveDialog), margin: 16 });
    await page.click(`${saveDialog} [data-action="confirm"]`);
    await page.waitForSelector(saveDialog, { state: 'detached' });
    await page.waitForSelector('[data-layout-preset^="layoutPreset:"][aria-pressed="true"]');
    await calm();
  };

  steps['layout-presets-tab'] = async () => {
    await settle(['.studio-lib']);
    await save('layout-presets-tab', { target: page.locator('.studio-lib'), margin: 0 });
  };

  steps['layout-presets-modified'] = async () => {
    // Turning the pp counter off is a change since the layout preset was saved.
    const [pp] = await savedClipIdsOfType(page, 'pp');
    await page.evaluate(
      (id) => window.__ordTestEdit!({ op: 'setEnabled', clips: [id], enabled: false, alone: true }),
      pp!,
    );
    await page.waitForSelector('[data-studio="modified"]');
    await calm();
    await page.evaluate(() => {
      document.querySelector('[data-studio="library"]')!.scrollTop = 0;
    });
    await settle(['.studio-lib']);
    await save('layout-presets-modified', { target: page.locator('.studio-lib'), margin: 0 });
    // Back to the layout preset, so that the pictures after this one show it unchanged.
    await page.evaluate(
      (id) => window.__ordTestEdit!({ op: 'setEnabled', clips: [id], enabled: true, alone: true }),
      pp!,
    );
    await page.waitForSelector('[data-studio="modified"]', { state: 'detached' });
    await calm();
  };

  steps['timeline-razor'] = async () => {
    await page.click('[data-studio="razor-tool"]');
    await page.waitForSelector('[data-studio="razor-tool"][aria-pressed="true"]');
    await settle(['[data-studio="timeline"]']);
    await page.mouse.move(2, 2);
    const timeline = (await page.locator('[data-studio="timeline"]').boundingBox())!;
    const lane = (await page.locator('.tl-lane[data-lane="cards"]').boundingBox())!;
    // The tools at the left with the razor and Split, and the start of the first tracks.
    await save('timeline-razor', {
      target: { ...timeline, width: 430, height: lane.y + 2 * lane.height - timeline.y },
      margin: 0,
    });
    await page.click('[data-studio="select-tool"]');
  };

  steps['timeline-clip-menu'] = async () => {
    const clip = page.locator('.tl-clip[data-kind="playfield"]').first();
    await clip.scrollIntoViewIfNeeded();
    const before = (await clip.boundingBox())!;
    // Past the name of the clip, so that the menu does not cover it.
    await clip.click({ button: 'right', position: { x: 130, y: before.height / 2 } });
    await page.waitForSelector('[role="menu"] [data-item="ripple"]');
    await settle(['[role="menu"]']);
    const menu = (await page.locator('[role="menu"]').boundingBox())!;
    expect(menu.y + menu.height).toBeLessThanOrEqual(WINDOW.height);
    const named = { x: before.x - 12, y: before.y - 24, width: 142, height: before.height + 48 };
    await save('timeline-clip-menu', { target: union([named, menu]), margin: 8 });
    await page.keyboard.press('Escape');
    await page.waitForSelector('[role="menu"]', { state: 'detached' });
  };

  steps['timeline-transitions'] = async () => {
    await page.click('button[data-tab="transitions"]');
    await page.locator('[data-transition-row]').first().waitFor();
    await page.mouse.move(2, 2);
    await calm();
    await settle(['.studio-lib']);
    const panel = (await page.locator('.studio-lib').boundingBox())!;
    const last = (await page.locator('[data-transition-row]').last().boundingBox())!;
    await save('timeline-transitions', {
      target: { ...panel, height: last.y + last.height + 12 - panel.y },
      margin: 0,
    });
  };

  steps['timeline-transition-clip'] = async () => {
    await scrollTimelineToTop();
    const lanes = (await rulerBox(page)).x;
    const card = page.locator('[data-lane="cards"] .tl-clip', { hasText: 'Beatmap card' });
    const whole = (await card.boundingBox())!;
    // The playhead goes just past the card, off its transition.
    await page.mouse.click(whole.x + whole.width + 1, (await rulerBox(page)).y + 4);
    // The half second at the end of the card is then 100 pixels wide or more.
    await zoomTimeline(220);
    // The card from its start, where its name is.
    const by = (await card.boundingBox())!.x - lanes - 12;
    await page.evaluate((more) => {
      document.querySelector('[data-studio="timeline-scroll"]')!.scrollLeft += more;
      return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    }, by);
    await page.mouse.move(2, 2);
    await settle(['[data-studio="timeline"]']);
    const shown = (await card.boundingBox())!;
    // Without the ruler, whose times break over two lines this close.
    await save('timeline-transition-clip', {
      target: {
        x: lanes,
        y: shown.y - 8,
        width: shown.x + shown.width + 20 - lanes,
        height: shown.height + 16,
      },
      margin: 0,
    });
    await page.click('[data-studio="fit"]');
  };

  // The made-up video of the Media pictures: a test pattern with two sound tracks.
  const recording = (): string => path.join(launched.tempDir, 'screen-recording.mp4');

  steps['media-import-panel'] = async () => {
    ffmpeg([
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=640x360:rate=10:duration=4',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=48000:duration=4',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=660:sample_rate=48000:duration=4',
      '-map',
      '0:v',
      '-map',
      '1:a',
      '-map',
      '2:a',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-metadata:s:a:0',
      'title=Desktop sound',
      '-metadata:s:a:1',
      'title=Microphone',
      recording(),
    ]);
    // A file written a moment ago counts as still being recorded, which blocks linking it.
    const past = new Date(calendarNow() - 3_600_000);
    await utimes(recording(), past, past);
    await page.click('[data-tab="media"]');
    await answerImportDialog(launched.app, [recording()]);
    await page.click('[data-media-add="file"]');
    await page.waitForSelector(`${PANEL} [data-action="confirm"]`);
    // The path of this computer's temporary folder is replaced by one that names nothing real.
    await page.evaluate(() => {
      const path = document.querySelector('.ip-head__path');
      if (path !== null) path.textContent = '/home/demo/Videos/screen-recording.mp4';
    });
    await settle([PANEL]);
    await save('media-import-panel', { target: page.locator(PANEL), margin: 16 });
    await page.click(`${PANEL} [data-action="confirm"]:not([disabled])`);
    await page.waitForSelector(PANEL, { state: 'detached' });
    await page.waitForSelector('[data-media]');
  };

  steps['media-tab'] = async () => {
    await calm();
    await settle(['.studio-lib']);
    await save('media-tab', { target: page.locator('.studio-lib'), margin: 0 });
  };

  steps['media-row-menu'] = async () => {
    const row = page.locator('[data-media]', { hasText: 'screen-recording' }).first();
    await row.hover();
    await row.locator('[data-media-menu]').click();
    await page.waitForSelector('[role="menu"]');
    await save('media-row-menu', {
      target: await boxOf(row, page.locator('[role="menu"]')),
      margin: 10,
    });
    await page.keyboard.press('Escape');
    await page.waitForSelector('[role="menu"]', { state: 'detached' });
  };

  /** The video clip just placed: the selected clip of an element, whatever track it is on. */
  const placed = (): Locator => page.locator('.tl-clip[data-kind="element"][aria-selected="true"]');

  steps['media-on-timeline'] = async () => {
    // Close the groups of tracks, so that the new clip and its sound show together.
    for (let tries = 0; tries < 4; tries++) {
      const pressed = await page.evaluate(() => {
        const button = document.querySelector<HTMLElement>(
          '[data-act="collapse"][aria-label^="Collapse"]',
        );
        button?.click();
        return button !== null;
      });
      if (!pressed) break;
      await waitForStableLayout(page, ['[data-studio="timeline"]']);
    }
    const switchTrackHeight = async (): Promise<void> => {
      await page.click('button[aria-label="More tools"]');
      await page.click('[role="menu"] [data-item="track-height"]');
    };
    // Lower tracks, as the pictures after this one have them.
    await switchTrackHeight();
    const ruler = await rulerBox(page);
    await page.mouse.click(ruler.x + 2, ruler.y + ruler.height / 2);
    await putRowOnTimeline(page, 'screen-recording');
    await placed().first().waitFor();
    await calm();
    await zoomTimeline(80);
    // The names are cut off on the lower tracks, so this picture has the regular ones, in a time
    // line tall enough for the new track and its sound. The border moves with the arrows.
    await switchTrackHeight();
    const border = page.locator('[data-border="timeline"]');
    await border.focus();
    for (let step = 0; step < 8; step++) await page.keyboard.press('ArrowUp');
    await border.blur();
    await scrollTimelineToTop();
    await page.mouse.move(2, 2);
    await settle(['[data-studio="timeline"]']);
    const timeline = (await page.locator('[data-studio="timeline"]').boundingBox())!;
    await save('media-on-timeline', { target: { ...timeline, width: 800 }, margin: 0 });
    await page.click('[data-studio="fit"]');
    // Back to the heights of the pictures after this one.
    await switchTrackHeight();
    await border.dblclick();
  };

  steps['timeline-speed'] = async () => {
    await placed().first().click({ button: 'right' });
    await page.click('[role="menu"] [data-item="speed"]');
    await page.waitForSelector('dialog[data-dialog="clip-speed"][open]');
    // Half as fast: the duration follows the speed.
    await page.fill('dialog[data-dialog="clip-speed"] [data-field="Speed"]', '50');
    await page.keyboard.press('Tab');
    await settle(['dialog[data-dialog="clip-speed"]']);
    await save('timeline-speed', {
      target: page.locator('dialog[data-dialog="clip-speed"]'),
      margin: 16,
    });
    await page.keyboard.press('Escape');
  };

  // The Elements, Leaderboards, Cards, Skin and Projects pages: a new project of the other replay
  // of the same difficulty, so that nothing the steps above put on the time line shows.
  steps['elements-tab'] = async () => {
    await leaveToLibrary(page);
    await openSecondReplay();
    await applyLook('arc');
    await previewHash(page, momentMs());
    await page.click('[data-tab="elements"]');
    await calm();
    await settle(['.studio-lib']);
    const panel = (await page.locator('.studio-lib').boundingBox())!;
    await save('elements-tab', { target: { ...panel, height: 290 }, margin: 0 });
  };

  steps['elements-selected'] = async () => {
    const [combo] = await savedClipIdsOfType(page, 'combo');
    await selectClip(page, combo!);
    await calm();
    await settle(['[data-studio="inspector"]']);
    const library = (await page.locator('.studio-lib').boundingBox())!;
    const inspector = (await page.locator('[data-studio="inspector"]').boundingBox())!;
    const transport = (await page.locator('[data-studio="io-controls"]').boundingBox())!;
    const x = library.x + library.width;
    await save('elements-selected', {
      target: { x, y: inspector.y, width: WINDOW.width - x, height: transport.y - 8 - inspector.y },
      margin: 0,
    });
  };

  // For the home page: the whole studio, with the combo still selected.
  steps['studio-editing'] = async () => {
    await settle(['.playback-stage .preview-canvas', '[data-studio="timeline"]']);
    await save('studio-editing');
  };

  steps['elements-style-list'] = async () => {
    await setStylesOpen(page, true);
    await saveFromHeading('elements-style-list', 'fold-style', 314);
    await setStylesOpen(page, false);
  };

  steps['elements-theme'] = async () => {
    await setThemeOpen(page, true);
    await saveFromHeading('elements-theme', 'fold-theme', 546);
    await setThemeOpen(page, false);
  };

  const themeItem = async (clips: readonly string[], item: ThemeItemId, value: string | number) => {
    await edit({ op: 'setThemeItem', clips: [...clips], item, value });
  };

  for (const look of ['arc', 'block', 'riso', 'visor']) {
    steps[`elements-board-${look}`] = async () => {
      await applyLook(look);
      await previewHash(page, momentMs());
      const [board] = await savedClipIdsOfType(page, 'leaderboard');
      await saveSharpFrame(`elements-board-${look}`, await elementBox(board!));
    };
  }

  /** The bar at the top of the picture, where the Arc layout's accent colour shows. */
  const TOP_BAR = { x: 430, y: 0, width: 1060, height: 112 };

  steps['elements-accent-before'] = async () => {
    await applyLook('arc');
    await previewHash(page, momentMs());
    await saveFrame('elements-accent-before', TOP_BAR);
  };

  steps['elements-accent-after'] = async () => {
    const clips = (await savedElementClips(page)).map((clip) => clip.id);
    await themeItem(clips, 'accent', '#ff8a3d');
    await previewHash(page, momentMs());
    await saveFrame('elements-accent-after', TOP_BAR);
  };

  /** A box around the combo, wide enough for its outline and shadow. */
  const comboFrame = async (name: string) => {
    const [combo] = await savedClipIdsOfType(page, 'combo');
    const box = await elementBox(combo!);
    const x = Math.round(box.x + box.width / 2 - 125);
    const y = Math.round(box.y + box.height / 2 - 42);
    await saveSharpFrame(name, { x, y, width: 250, height: 84 });
  };

  steps['elements-text-plain'] = async () => {
    await applyLook('hairline');
    await previewHash(page, momentMs());
    await comboFrame('elements-text-plain');
  };

  steps['elements-text-outline'] = async () => {
    const [combo] = await savedClipIdsOfType(page, 'combo');
    await themeItem([combo!], 'textOutline', 0.08);
    await themeItem([combo!], 'textOutlineColour', '#4e5ce0');
    await comboFrame('elements-text-outline');
  };

  steps['elements-text-shadow'] = async () => {
    const [combo] = await savedClipIdsOfType(page, 'combo');
    await themeItem([combo!], 'textOutline', 0);
    await themeItem([combo!], 'textShadow', 1);
    await themeItem([combo!], 'shadowColour', '#4e5ce0');
    await themeItem([combo!], 'shadowDistance', 0.08);
    await themeItem([combo!], 'shadowBlur', 0);
    await comboFrame('elements-text-shadow');
  };

  steps['leaderboards-data'] = async () => {
    await applyLook('arc');
    await previewHash(page, momentMs());
    const [board] = await savedClipIdsOfType(page, 'leaderboard');
    await selectClip(page, board!);
    await calm();
    await saveSection('leaderboards-data', 'Data');
  };

  steps['leaderboards-rows'] = async () => {
    const rows =
      '[data-studio="inspector"] [data-studio="rows-list"] [data-row]:not([data-row="live"])';
    await page.locator(`${rows} .studio-rows__name`).nth(1).click();
    await calm();
    await saveSection('leaderboards-rows', 'Rows');
  };

  for (const [name, card, at] of [
    ['cards-player', 'Player card', 0.5],
    ['cards-beatmap', 'Beatmap card', 0.5],
    // Late, when the score has counted up.
    ['cards-results', 'Results', 0.85],
  ] as const) {
    steps[name] = async () => {
      const { from, to } = await cardRange(card);
      await previewHash(page, from + (to - from) * at);
      await saveFrame(name, { x: 0, y: 0, width: 1920, height: 1080 });
    };
  }

  steps['skin-section'] = async () => {
    await previewHash(page, momentMs());
    await page.locator('.tl-clip[data-kind="playfield"]').first().click();
    await waitForInspector(page);
    await calm();
    await saveSection('skin-section', 'Skin & gameplay');
  };

  steps['projects-versions'] = async () => {
    await openShape('vertical');
    await page.click('[data-tab="layouts"]');
    await applyVertical('arc');
    await openShape('horizontal');
    await calm();
    await page.click('[data-studio="project-name"]');
    await page.waitForSelector('[role="menu"]');
    await page.mouse.move(WINDOW.width - 2, WINDOW.height - 2);
    const shown = await boxOf(
      page.locator('[data-studio="project-name"]'),
      page.locator('[data-studio="shape"]'),
      page.locator('[role="menu"]'),
    );
    await save('projects-versions', { target: shown, margin: 10 });
    await page.keyboard.press('Escape');
    await page.waitForSelector('[role="menu"]', { state: 'detached' });
  };

  steps['library-projects'] = async () => {
    await leaveToLibrary(page);
    const others = maps.sets.filter((set) => set !== maps.play.set && set.replays.length > 0);
    for (const [at, set] of others.slice(0, 4).entries()) {
      await page.click('[data-tab="replays"]');
      await replayRow(set.title).click();
      await page.click('#replay-panel [data-action="open-replay-in-studio"]');
      await studioIsReady();
      await applyLook(['hairline', 'block', 'visor', 'riso'][at]!);
      if (at === 2) await openShape('vertical');
      await calm();
      await leaveToLibrary(page);
    }
    await page.click('[data-tab="projects"]');
    await page.waitForSelector('#project-list [data-play]');
    await settle(['#project-list']);
    await save('library-projects');
  };

  // The steps run in the order they are written above: each leaves the app where the next begins.
  for (const name of Object.keys(steps)) {
    it(`takes ${name}`, async () => {
      try {
        await steps[name]!();
      } catch (error) {
        // What the page looked like when the step failed, to see why.
        await page
          .screenshot()
          .then((png) => writeResult(`site-shots-${name}-failed.png`, png))
          .catch(() => undefined);
        throw error;
      }
      expect(shown.has(name)).toBe(true);
    });
  }
});
