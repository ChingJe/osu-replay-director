// End-to-end check of the player's segments mode on a synthetic map of about 40 s with a break:
// T opens the mode and the output panel; a drag on the timeline keeps a part, I / O keep another,
// S splits and Del deletes, Ctrl+Z / Ctrl+Shift+Z undo and redo; a transition chip opens the
// popover, whose choice changes the length of the video; the previews of a transition and of
// the whole video play and stop with Esc, leaving the playback where it was; an Esc with nothing
// to cancel keeps the mode open, an open dialog keeps its keys and a popover its Esc, and the
// mode's keys work with the focus on a slider. Screenshots of each state go to test-results/e2e.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { answerImportDialog, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { waitForPlayback } from './player.ts';
import type { PlaybackSnapshot } from './player.ts';
import { clickTrackWav } from './synthetic-map.ts';

let launched: LaunchedApp;
let page: Page;
let range: PlaybackSnapshot['range'];

/** Circles every 400 ms from 1 s to 40 s, with a break from 18 s to 24 s. */
function longOsuFile(): string {
  const hitObjects: string[] = [];
  for (let time = 1000; time <= 40_000; time += 400) {
    if (time > 17_000 && time < 24_000) continue;
    const k = hitObjects.length;
    hitObjects.push(`${80 + ((k * 97) % 350)},${80 + ((k * 61) % 220)},${time},1,0`);
  }
  return osuFile({
    general: { AudioFilename: 'click.wav', AudioLeadIn: 0, Mode: 0 },
    metadata: {
      Title: 'Segment Song',
      Artist: 'Synthetic Artist',
      Creator: 'Test Mapper',
      Version: 'Long',
    },
    difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 8 },
    events: ['2,18000,24000'],
    timingPoints: ['0,500,4,1,0,70,1,0'],
    hitObjects,
  });
}

/** The x of beatmap time `time` on the track, and the track's middle y. */
async function trackPoint(time: number): Promise<{ x: number; y: number }> {
  const box = await page.locator('[data-player="timeline"]').boundingBox();
  if (!box) throw new Error('The timeline is not visible.');
  const fraction = (time - range.start) / (range.end - range.start);
  return { x: box.x + box.width * fraction, y: box.y + box.height / 2 };
}

/** Drags on the track from `from` to `to` (beatmap ms). */
async function dragTrack(from: number, to: number): Promise<void> {
  const start = await trackPoint(from);
  const end = await trackPoint(to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let step = 1; step <= 8; step++) {
    await page.mouse.move(start.x + ((end.x - start.x) * step) / 8, start.y);
  }
  await page.mouse.up();
}

/** Clicks a free part of the track at `time`; the playback moves there, paused. */
async function seek(time: number): Promise<void> {
  const point = await trackPoint(time);
  await page.mouse.click(point.x, point.y);
  await waitForPlayback(page, (state) => !state.playing && Math.abs(state.time - time) < 80);
}

/** The kept segments as their letters' boxes show them. */
function segmentCount(): Promise<number> {
  return page.locator('.seg-box[data-segment]').count();
}

/** The length of the video the output panel shows, ms. */
async function total(): Promise<number> {
  const text = (await page.textContent('[data-segments="total"]')) ?? '';
  const [minutes, seconds] = text.split(':');
  return Math.round((Number(minutes) * 60 + Number(seconds)) * 1000);
}

async function shot(name: string): Promise<void> {
  await waitForStableLayout(page, ['.playback-stage canvas', '.seg-panel']);
  await page.screenshot({ path: path.join(screenshotDir, name) });
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1280, height: 720 });
  await mkdir(screenshotDir, { recursive: true });
  const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Segment Song.osz');
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    makeZip([
      {
        name: 'Synthetic Artist - Segment Song (Test Mapper) [Long].osu',
        data: longOsuFile(),
      },
      { name: 'click.wav', data: clickTrackWav(46_000), deflate: true },
    ]),
  );
  await answerImportDialog(launched.app, [archive]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  const state = await waitForPlayback(page, (now) => now.playing);
  range = state.range;
  await page.keyboard.press('Space');
  await waitForPlayback(page, (now) => !now.playing);
});

afterAll(async () => {
  await launched?.close();
});

describe('the segments mode', () => {
  it('opens with T beside the picture, keeping the whole replay', async () => {
    await page.locator('.playback-stage').click();
    await page.keyboard.press('KeyT');
    await page.waitForSelector('.playback[data-segments]');
    expect(await page.getAttribute('[data-player="segments"]', 'aria-pressed')).toBe('true');
    expect(await page.textContent('[data-segments="chips"]')).toContain('Whole replay kept.');
    expect(await segmentCount()).toBe(0);
    // The panel is at the right, beside the picture; nothing scrolls sideways at 1280 × 720.
    const panel = await page.locator('[data-segments="panel"]').boundingBox();
    const stage = await page.locator('.playback-view').boundingBox();
    expect(panel!.x).toBeGreaterThanOrEqual(stage!.x + stage!.width - 1);
    expect(panel!.x + panel!.width).toBeLessThanOrEqual(1281);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    // Intro and outro on, the whole play: the video is longer than the play.
    expect(await total()).toBeGreaterThan(40_000);
    await shot('segments-empty.png');
  });

  it('keeps a part dragged on the timeline and one set with I and O', async () => {
    const whole = await total();
    // Free placement, so that the edges are where the mouse puts them.
    await page.click('[data-switch="segment-snap"]');
    await dragTrack(4000, 14_000);
    await page.waitForSelector('.seg-box[data-segment="0"]');
    expect(await segmentCount()).toBe(1);
    expect(await total()).toBeLessThan(whole);

    await seek(26_000);
    await page.keyboard.press('KeyI');
    await page.waitForSelector('.seg-in');
    await seek(36_000);
    await page.keyboard.press('KeyO');
    await page.waitForSelector('.seg-box[data-segment="1"]');
    expect(await segmentCount()).toBe(2);
    // One transition between them, a cut by default.
    const chip = page.locator('[data-transition="0"]');
    expect(await chip.getAttribute('data-kind')).toBe('cut');
    expect(await page.locator('[data-segments="list"] .seg-row--segment').count()).toBe(2);
    // Outside the segments, the picture is greyed out.
    await seek(20_000);
    expect(await page.getAttribute('.playback-stage', 'data-skipped')).toBe('');
    await shot('segments-two.png');
  });

  it('changes a transition in its popover, which changes the length', async () => {
    const before = await total();
    await page.click('[data-transition="0"]');
    const popover = page.locator('[data-segments="transition"]');
    await popover.waitFor({ state: 'visible' });
    await shot('segments-transition-popover.png');
    await popover.locator('[data-kind="fade"]').click();
    await page.waitForSelector('[data-transition="0"][data-kind="fade"]');
    expect(await total()).toBe(before + 600);
    // About 12 s skipped at 16×: about 750 ms.
    await popover.locator('[data-speed="16"]').click();
    await page.waitForSelector('[data-transition="0"][data-kind="fastForward"]');
    expect(Math.abs((await total()) - (before + 750))).toBeLessThanOrEqual(100);
    await page.keyboard.press('Escape');
    await popover.waitFor({ state: 'hidden' });
  });

  it('undoes and redoes with Ctrl+Z and Ctrl+Shift+Z', async () => {
    await page.locator('.playback-stage').click();
    await page.keyboard.press('Control+KeyZ');
    await page.waitForSelector('[data-transition="0"][data-kind="fade"]');
    await page.keyboard.press('Control+KeyZ');
    await page.waitForSelector('[data-transition="0"][data-kind="cut"]');
    await page.keyboard.press('Control+Shift+KeyZ');
    await page.waitForSelector('[data-transition="0"][data-kind="fade"]');
  });

  it('splits with S and deletes the selected segment with Del', async () => {
    await seek(9000);
    await page.keyboard.press('KeyS');
    await page.waitForSelector('.seg-box[data-segment="2"]');
    expect(await segmentCount()).toBe(3);
    // The second half is selected; Del deletes it.
    expect(await page.getAttribute('.seg-box.is-selected', 'data-segment')).toBe('1');
    await page.keyboard.press('Delete');
    await page.waitForSelector('.seg-box[data-segment="2"]', { state: 'detached' });
    expect(await segmentCount()).toBe(2);
    await page.keyboard.press('Control+KeyZ');
    await page.waitForSelector('.seg-box[data-segment="2"]');
  });

  it('previews a transition and the whole video, and Esc stops it where it was', async () => {
    await seek(30_000);
    await page.click('[data-transition="1"]');
    const popover = page.locator('[data-segments="transition"]');
    await popover.locator('[data-kind="card"] [data-preview]').click();
    await page.waitForSelector('[data-segments="preview-tag"]', { state: 'visible' });
    await page.waitForSelector('.playback-stage[data-preview="card"]', { timeout: 10_000 });
    await page.screenshot({ path: path.join(screenshotDir, 'segments-preview-card.png') });
    await page.waitForSelector('.toast:has-text("Transition preview finished")', {
      timeout: 15_000,
    });
    await waitForPlayback(page, (now) => !now.playing && Math.abs(now.time - 30_000) < 80);

    await page.click('[data-preview-speed="1"]');
    await page.click('[data-segments="preview-whole"]');
    await page.waitForSelector('[data-segments="preview-tag"]', { state: 'visible' });
    // The intro's scenes first, then the play from the first segment's start.
    await page.waitForSelector('.playback-stage[data-preview="scene"]');
    await page.screenshot({ path: path.join(screenshotDir, 'segments-preview-scene.png') });
    await page.waitForSelector('.playback-stage[data-preview="gameplay"]', { timeout: 15_000 });
    await waitForPlayback(page, (now) => now.playing && now.time > 4000 && now.time < 9500);
    await page.screenshot({ path: path.join(screenshotDir, 'segments-preview-gameplay.png') });
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-segments="preview-tag"]', { state: 'hidden' });
    await waitForPlayback(page, (now) => !now.playing && Math.abs(now.time - 30_000) < 80);
    expect(await page.getAttribute('.playback-stage', 'data-preview')).toBeNull();
  });

  it('stays open on Esc with nothing to cancel, and leaves the keys to an open dialog', async () => {
    await page.locator('.playback-stage').click();
    // The first Esc drops the selection; the next ones have nothing to cancel.
    for (let i = 0; i < 3; i++) await page.keyboard.press('Escape');
    expect(await page.locator('.playback[data-segments]').count()).toBe(1);
    expect(await page.locator('.playback[data-state="ready"]').isVisible()).toBe(true);
    // Under a modal dialog (one that keeps its keys from the screen behind, as the app's do),
    // S does not split, and Esc closes the dialog, not the mode.
    const count = await segmentCount();
    await seek(31_000);
    await page.evaluate(() => {
      const dialog = document.createElement('dialog');
      dialog.dataset.dialog = 'test';
      dialog.append(Object.assign(document.createElement('button'), { textContent: 'OK' }));
      dialog.addEventListener('keydown', (event) => event.stopPropagation());
      dialog.addEventListener('close', () => dialog.remove());
      document.body.append(dialog);
      dialog.showModal();
    });
    await page.keyboard.press('KeyS');
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[data-dialog="test"]', { state: 'detached' });
    expect(await segmentCount()).toBe(count);
    expect(await page.locator('.playback[data-segments]').count()).toBe(1);
  });

  it('lets the keys of the mode through a slider, and a popover take its Esc', async () => {
    const before = await page.textContent('[data-segments="list"]');
    await page.click('[data-player="volume"]');
    await page.waitForSelector('[data-volume="popover"]', { state: 'visible' });
    expect(await page.evaluate(() => document.activeElement?.matches('input[type="range"]'))).toBe(
      true,
    );
    // I at 31 s, inside the third segment, moves its start there.
    await page.keyboard.press('KeyI');
    await page.waitForFunction(
      (text) => document.querySelector('[data-segments="list"]')?.textContent !== text,
      before,
    );
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-volume="popover"]', { state: 'hidden' });
    expect(await page.locator('.playback[data-segments]').count()).toBe(1);
    await page.keyboard.press('Control+KeyZ');
    await page.waitForFunction(
      (text) => document.querySelector('[data-segments="list"]')?.textContent === text,
      before,
    );
  });

  it('ignores the editing keys while an edge is dragged', async () => {
    const length = await total();
    const edge = await page.locator('.seg-edge[data-segment="2"][data-edge="end"]').boundingBox();
    const x = edge!.x + edge!.width / 2;
    const y = edge!.y + edge!.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 40, y);
    await page.mouse.move(x - 80, y);
    for (const key of ['Delete', 'Control+KeyZ', 'KeyS', 'KeyT']) await page.keyboard.press(key);
    expect(await segmentCount()).toBe(3);
    expect(await page.locator('.playback[data-segments]').count()).toBe(1);
    // Esc still cancels the drag, putting the edge back.
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await segmentCount()).toBe(3);
    expect(await total()).toBe(length);
  });

  it('closes with T and keeps the segments for when it opens again', async () => {
    await page.locator('.playback-stage').click();
    await page.keyboard.press('KeyT');
    await page.waitForSelector('.playback:not([data-segments])');
    expect(await page.locator('.seg-box').count()).toBe(0);
    expect(await page.isVisible('[data-segments="panel"]')).toBe(false);
    await page.keyboard.press('KeyT');
    await page.waitForSelector('.seg-box[data-segment="2"]');
    expect(launched.consoleErrors).toEqual([]);
  });
});
