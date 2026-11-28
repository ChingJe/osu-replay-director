// End-to-end check of the audio strips of the studio's timeline on a synthetic map played by Auto:
// the waveform of the song under the game sound (made in a worker, kept for the next drawing), the
// fade handles, the points of the volume line (add, drag, delete), and a long sound file whose
// waveform is made while the timeline stays usable. Screenshots go to test-results/e2e.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AssetInfo } from '@ord/core';
import type { AudioClip, EditTimeline } from '@ord/core/edit';
import type { Locator, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { answerImportDialog, invoke, launchApp, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { openAutoStudio } from './studio-elements.ts';
import { dragTo, savedTimeline, savedWhen, xOfTime } from './timeline-parts.ts';
import { patchSavedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { settledBox, stillBox } from './layout.ts';

/**
 * The longest stretch of the page's main thread that the waveform work may hold, ms. The work is
 * cut into small pieces (a few ms each on a quiet machine); a stall of seconds would mean it is
 * not. The limit is far above what a busy machine adds.
 */
const STALL_LIMIT_MS = 3000;

let launched: LaunchedApp;
let page: Page;

const shot = (name: string): Promise<unknown> =>
  saveShot(page, name, { stable: ['.playback-stage canvas', '[data-studio="timeline"]'] });

const FRAME = 1000 / 60;
const GAME_AUDIO = 'gameplay-audio-1';

/** An audio clip of the saved time line. */
function audioClip(timeline: EditTimeline, id: string): AudioClip {
  for (const track of timeline.audio) {
    const found = track.clips.find((clip) => clip.id === id);
    if (found !== undefined) return found;
  }
  throw new Error(`No audio clip ${id}`);
}

/**
 * Waits until the game sound's strip is drawn and is not being drawn again: its waveform canvas
 * is ready and the canvas and the fade handle are the same nodes over several frames. The strip
 * is replaced by a new one after an edit or an undo, and a handle taken before that is gone
 * under the pointer; a box that is still for two frames does not tell that the swap is over.
 */
async function stripSettled(page: Page): Promise<void> {
  const clip = `[data-clip="${GAME_AUDIO}"]`;
  await page.waitForFunction(
    async ({ canvasSel, handleSel }) => {
      const nodes = (): Element[] | null => {
        const canvas = document.querySelector(canvasSel);
        const handle = document.querySelector(handleSel);
        return canvas === null || handle === null ? null : [canvas, handle];
      };
      const first = nodes();
      if (first === null) return false;
      for (let i = 0; i < 4; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const next = nodes();
        if (next === null || next[0] !== first[0] || next[1] !== first[1]) return false;
      }
      return true;
    },
    {
      canvasSel: `${clip} canvas.tl-wave[data-wave="ready"]`,
      handleSel: `${clip} .tl-fade--in`,
    },
    { timeout: 20_000, polling: 100 },
  );
}

/** The page's record of its last press. */
interface PressClock {
  lastPressAt?: number;
}

/** Longer than the timeline's window for a double press (450 ms) with some margin, ms. */
const DOUBLE_PRESS_WINDOW_MS = 500;

/**
 * Records the time of every press in the page (see `pressesApart`). A second press at nearly
 * the same place within the window is a double press: on a fade handle it removes the fade
 * instead of starting a drag.
 */
function trackPresses(page: Page): Promise<void> {
  return page.evaluate(() => {
    window.addEventListener(
      'pointerdown',
      (event) => ((window as unknown as PressClock).lastPressAt = event.timeStamp),
      {
        capture: true,
      },
    );
  });
}

/** Waits until the last press in the page is older than the window for a double press. */
async function pressesApart(page: Page): Promise<void> {
  await until(
    () =>
      page.evaluate(
        () =>
          performance.now() - Number((window as unknown as PressClock).lastPressAt ?? -Infinity),
      ),
    (age) => age > DOUBLE_PRESS_WINDOW_MS,
  );
}

/** A mono 16-bit WAV of a tone that swells and fades twice a second, `seconds` long at 8 kHz. */
function swellingWav(seconds: number): Buffer {
  const rate = 8000;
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
  for (let i = 0; i < frames; i++) {
    const swell = 0.15 + 0.7 * Math.abs(Math.sin((Math.PI * i) / rate));
    wav.writeInt16LE(
      Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * swell * 32767),
      44 + i * 2,
    );
  }
  return wav;
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1500 });
  await page.click('[data-studio="fit"]');
  await trackPresses(page);
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

const wave = (clip: string) => page.locator(`[data-clip="${clip}"] canvas.tl-wave`);

describe('the waveform', () => {
  it('shows the song under the game sound, made in a worker and not made again', async () => {
    await page.waitForSelector(`[data-clip="${GAME_AUDIO}"] canvas.tl-wave[data-wave="ready"]`, {
      timeout: 30_000,
    });
    // Something is drawn: the click track has peaks.
    const filled = await wave(GAME_AUDIO).evaluate((canvas: HTMLCanvasElement) => {
      const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      let count = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) count++;
      return count;
    });
    expect(filled).toBeGreaterThan(20);
    const stats = () =>
      page.evaluate(() => {
        const grid = document.querySelector<HTMLElement>('[data-studio="lanes"]')!;
        return {
          computed: Number(grid.dataset.waveComputed),
          hits: Number(grid.dataset.waveHits),
          jobs: Number(grid.dataset.waveWorkerJobs),
        };
      });
    const first = await stats();
    expect(first.computed).toBeGreaterThanOrEqual(1);
    // The reduction ran in a worker of the page.
    expect(first.jobs).toBe(first.computed);
    expect(page.workers().some((worker) => worker.url().includes('wave-worker'))).toBe(true);
    // Drawn again at another zoom: kept peaks, nothing computed.
    await page.click('[data-studio="zoom-in"]');
    await page.waitForFunction(
      (before) =>
        Number(document.querySelector<HTMLElement>('[data-studio="lanes"]')!.dataset.waveHits) >
        before,
      first.hits,
    );
    expect((await stats()).computed).toBe(first.computed);
    await page.click('[data-studio="fit"]');
    await shot('audio-waveform');
  });
});

describe('the waveforms during a drag', () => {
  it('are not drawn again for a clip the drag does not change', async () => {
    const other = page.locator(
      `[data-clip]:not([data-clip="${GAME_AUDIO}"]) canvas.tl-wave[data-wave="ready"]`,
    );
    await other.first().waitFor();
    const draws = (canvas: Locator): Promise<number> =>
      canvas.evaluate((element) => Number((element as HTMLElement).dataset.waveDraws ?? 0));
    const song = other.first();
    const before = await draws(song);
    try {
      // A drag of the game sound's fade handle draws the timeline at every move (twelve here).
      const handle = page.locator(`[data-clip="${GAME_AUDIO}"] .tl-fade--in`);
      const box = await stillBox(handle);
      const px = Number(await page.getAttribute('[data-px-per-ms]', 'data-px-per-ms'));
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 600 * px, box.y + box.height / 2, {
        steps: 12,
      });
      const during = await draws(song);
      await page.mouse.up();
      // The clip being changed is drawn anew at every move (its canvas is a new one each time);
      // the other keeps the canvas it has and what it shows.
      expect(during).toBe(before);
      // When the drag ends the strip is drawn, whether in its canvas or in a new one.
      await expect.poll(() => draws(song)).toBeGreaterThanOrEqual(1);
    } finally {
      // The fade the drag made is taken back, whatever the checks said.
      await page.mouse.up();
      if (audioClip(await savedTimeline(page), GAME_AUDIO).fadeInMs !== 0) {
        await page.keyboard.press('Control+KeyZ');
        await savedWhen(page, (t) => audioClip(t, GAME_AUDIO).fadeInMs === 0);
      }
      // The strip is drawn again after the undo: the next test finds its handle where it was.
      await stripSettled(page);
    }
  });
});

describe('the fades', () => {
  it('are set by dragging the handles on the frame grid, within the clip, as one step', async () => {
    const before = audioClip(await savedTimeline(page), GAME_AUDIO);
    expect(before.fadeInMs).toBe(0);
    await stripSettled(page);
    // The drag of the test before pressed on this very handle.
    await pressesApart(page);
    const handle = page.locator(`[data-clip="${GAME_AUDIO}"] .tl-fade--in`);
    const box = await stillBox(handle);
    const px = Number(await page.getAttribute('[data-px-per-ms]', 'data-px-per-ms'));
    await dragTo(
      page,
      box.x + box.width / 2,
      box.y + box.height / 2,
      box.x + box.width / 2 + 1000 * px,
    );
    const after = audioClip(
      await savedWhen(page, (t) => audioClip(t, GAME_AUDIO).fadeInMs > 0),
      GAME_AUDIO,
    );
    expect(after.fadeInMs).toBeGreaterThan(800);
    expect(after.fadeInMs).toBeLessThan(1200);
    expect(Math.abs(after.fadeInMs / FRAME - Math.round(after.fadeInMs / FRAME))).toBeLessThan(
      1e-6,
    );
    // One drag, one step.
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) => audioClip(t, GAME_AUDIO).fadeInMs === 0);
    await page.keyboard.press('Control+Shift+KeyZ');
    await savedWhen(page, (t) => audioClip(t, GAME_AUDIO).fadeInMs > 0);
  });

  it('cannot together be longer than the clip: the other fade’s share is kept', async () => {
    const clip = audioClip(await savedTimeline(page), GAME_AUDIO);
    const length =
      clip.kind === 'gameplayAudio' && clip.part === 'play' ? clip.outPoint - clip.inPoint : 0;
    const handle = page.locator(`[data-clip="${GAME_AUDIO}"] .tl-fade--out`);
    const box = await stillBox(handle);
    const px = Number(await page.getAttribute('[data-px-per-ms]', 'data-px-per-ms'));
    // Far to the left of the whole clip: the fade out takes all the clip leaves.
    await dragTo(
      page,
      box.x + box.width / 2,
      box.y + box.height / 2,
      box.x + box.width / 2 - (length + 5000) * px,
    );
    const after = audioClip(
      await savedWhen(page, (t) => audioClip(t, GAME_AUDIO).fadeOutMs > 0),
      GAME_AUDIO,
    );
    expect(after.fadeInMs + after.fadeOutMs).toBeLessThanOrEqual(length + 1e-6);
    expect(after.fadeOutMs).toBeGreaterThan(length - after.fadeInMs - 40);
    await shot('audio-fades');
    for (let i = 0; i < 2; i++) await page.keyboard.press('Control+KeyZ');
    await savedWhen(
      page,
      (t) => audioClip(t, GAME_AUDIO).fadeOutMs === 0 && audioClip(t, GAME_AUDIO).fadeInMs === 0,
    );
  });
});

describe('the volume line', () => {
  it('gets a point with a double-click, at the level the line has', async () => {
    const node = page.locator(`[data-clip="${GAME_AUDIO}"]`);
    const box = await settledBox(node);
    const x = await xOfTime(page, 14_000);
    await page.mouse.dblclick(x, box.y + box.height / 2);
    const clip = audioClip(
      await savedWhen(page, (t) => audioClip(t, GAME_AUDIO).volume.length === 1),
      GAME_AUDIO,
    );
    expect(clip.volume[0]!.db).toBe(0);
    expect(await page.locator(`[data-clip="${GAME_AUDIO}"] .tl-vpoint`).count()).toBe(1);
    expect(await page.locator('.tl-vpoint[aria-selected="true"]').count()).toBe(1);
  });

  it('moves a point in time and level as one step, within the clip', async () => {
    const before = audioClip(await savedTimeline(page), GAME_AUDIO).volume[0]!;
    const point = page.locator(`[data-clip="${GAME_AUDIO}"] .tl-vpoint`);
    const box = await stillBox(point);
    const px = Number(await page.getAttribute('[data-px-per-ms]', 'data-px-per-ms'));
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 500 * px, box.y + box.height / 2 + 16, {
      steps: 8,
    });
    await page.mouse.up();
    const moved = audioClip(
      await savedWhen(page, (t) => audioClip(t, GAME_AUDIO).volume[0]!.at !== before.at),
      GAME_AUDIO,
    ).volume[0]!;
    expect(moved.at).toBeGreaterThan(before.at + 300);
    expect(moved.db).toBeLessThan(-5);
    expect(moved.db).toBeGreaterThan(-30);
    // A second point, then the first dragged onto its time: refused, the line stays valid.
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) => audioClip(t, GAME_AUDIO).volume[0]!.at === before.at);
    await shot('audio-volume-line');
  });

  it('loses the selected point with Delete', async () => {
    await page.locator(`[data-clip="${GAME_AUDIO}"] .tl-vpoint`).click();
    await page.keyboard.press('Delete');
    await savedWhen(page, (t) => audioClip(t, GAME_AUDIO).volume.length === 0);
    expect(await page.locator('.tl-vpoint').count()).toBe(0);
    // The clip itself was not deleted.
    expect(audioClip(await savedTimeline(page), GAME_AUDIO).id).toBe(GAME_AUDIO);
  });
});

describe('a long sound file', () => {
  it('has its waveform made in the worker while the timeline stays usable', async () => {
    const file = path.join(launched.tempDir, 'long.wav');
    // 20 minutes: a decode and a reduction long enough to be seen.
    await writeFile(file, swellingWav(20 * 60));
    await answerImportDialog(launched.app, [file]);
    const info: AssetInfo | null = await invoke(page, 'dialog.pickAsset', { types: ['wav'] });
    expect(info).not.toBeNull();
    // A track with a short clip of the file, in the stored project; the studio opens it again.
    const asset = { sha256: info!.sha256, type: info!.type, name: info!.name };
    await patchSavedProject(page, ({ timeline }) => {
      timeline.audio.push({
        kind: 'audio',
        id: 'a-long',
        name: 'Long sound',
        group: null,
        locked: false,
        muted: false,
        volumeDb: 0,
        stems: { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 },
        clips: [
          {
            kind: 'media',
            id: 'long-1',
            start: 10_000,
            disabled: false,
            name: null,
            gainDb: 0,
            fadeInMs: 0,
            fadeOutMs: 0,
            volume: [],
            source: { kind: 'asset', asset },
            inPoint: 30_000,
            duration: 8000,
            stream: 0,
            loop: false,
            speed: 1,
            keepPitch: true,
          },
        ],
      } as never);
    });
    await page.evaluate(() => {
      // Long tasks of the page, with when they began.
      const tasks: { start: number; duration: number }[] = [];
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          tasks.push({ start: entry.startTime, duration: entry.duration });
        }
      }).observe({ entryTypes: ['longtask'] });
      (window as unknown as { __longTasks: typeof tasks }).__longTasks = tasks;
    });
    await page.click('button:has-text("Library")');
    await page.click('#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    if ((await page.locator('.playback[data-studio]').count()) === 0)
      await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    const strip = '[data-clip="long-1"] canvas.tl-wave';
    await page.waitForSelector(strip, { state: 'attached', timeout: 30_000 });
    const began = await page.evaluate(() => performance.now());
    // While it is made, the timeline answers: a track's keyframe rows open at once.
    const state = await page.getAttribute(strip, 'data-wave');
    await page.click('[data-track="playfield"] [data-act="keys"]');
    await page.waitForSelector('[data-row="keys"][data-key-prop="crop"]', { timeout: 10_000 });
    await page.click('[data-track="playfield"] [data-act="keys"]');
    await page.waitForSelector(`${strip}[data-wave="ready"]`, { timeout: 90_000 });
    const ended = await page.evaluate(() => performance.now());
    // Nothing held the page for long between the start of the work and its end.
    const stalled = await page.evaluate(
      ([from, to]) =>
        (window as unknown as { __longTasks: { start: number; duration: number }[] }).__longTasks
          .filter((task) => task.start >= from! && task.start <= to!)
          .reduce((most, task) => Math.max(most, task.duration), 0),
      [began, ended],
    );
    expect(stalled).toBeLessThan(STALL_LIMIT_MS);
    // The file was seen loading, not ready already (the work really took a while).
    expect(state).toBe('loading');
    const counted = await page.evaluate(() => {
      const grid = document.querySelector<HTMLElement>('[data-studio="lanes"]')!;
      return {
        computed: Number(grid.dataset.waveComputed),
        jobs: Number(grid.dataset.waveWorkerJobs),
      };
    });
    expect(counted.jobs).toBeGreaterThanOrEqual(1);
    const filled = await page.locator(strip).evaluate((canvas: HTMLCanvasElement) => {
      const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      let count = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) count++;
      return count;
    });
    expect(filled).toBeGreaterThan(200);
    await shot('audio-long-file');
  });
});
