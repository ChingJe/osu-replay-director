// End-to-end check that the monitor's picture stays where it belongs while an export runs.
// Turning motion blur on in the export dialog changes what the preview is made for, so the studio
// makes it again, and a paused frame is then drawn by a second renderer at the export's size with
// its own canvas. That canvas must not show (at its own size, beside the picture) before it is
// the one on show: it moved the whole monitor picture right and down until the first exact frame
// was drawn, which a busy export made a long time.
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { exportEnd, queuedJob, videoFile, watchRenderWindow } from './export-run.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPreview } from './preview-rig.ts';
import { openAutoStudio } from './studio-elements.ts';
import { markAt } from './timeline-parts.ts';

/**
 * The part of the video the jobs write, as In and Out marks: what the test looks at is the monitor
 * while a job is made and runs, which a few seconds of video with motion blur keep busy enough.
 */
const IN = 11_000;
const OUT = 14_000;

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };

/** What the in-page watcher found: the frames it looked at and every one that was wrong. */
interface Watched {
  readonly looked: number;
  /** The most canvases the preview's holder had at once. */
  readonly canvases: number;
  readonly wrong: readonly string[];
}

/**
 * Starts a watcher in the page that, every animation frame, checks the canvases in the preview's
 * holder: exactly one is displayed, it is centred in the stage, and the monitor's frame (what the
 * selection boxes are placed in) is on it.
 */
async function startWatching(): Promise<void> {
  await page.evaluate(() => {
    const found = { looked: 0, canvases: 0, stage: '', wrong: [] as string[] };
    (window as unknown as { __monitorWatch: typeof found }).__monitorWatch = found;
    const near = (a: number, b: number) => Math.abs(a - b) <= 2;
    const look = () => {
      const holder = document.querySelector<HTMLElement>('.preview-holder');
      const frame = document.querySelector<HTMLElement>('[data-studio="monitor"]');
      if (holder !== null && !holder.hidden && frame !== null) {
        const all = [...holder.querySelectorAll('canvas')];
        // Between a preview taken down and the next made there is no canvas to place.
        if (all.length === 0) {
          requestAnimationFrame(look);
          return;
        }
        found.canvases = Math.max(found.canvases, all.length);
        const shown = all.filter((canvas) => getComputedStyle(canvas).display !== 'none');
        const stage = holder.getBoundingClientRect();
        // The canvas and the frame follow a new stage from a ResizeObserver, which runs after
        // this callback in the same frame: a stage that has just changed is looked at next time.
        const size = `${stage.width}x${stage.height}`;
        const changed = size !== found.stage;
        found.stage = size;
        if (changed) {
          requestAnimationFrame(look);
          return;
        }
        found.looked += 1;
        const problem = (text: string) => {
          if (found.wrong.length < 8) found.wrong.push(text);
        };
        if (shown.length !== 1) {
          problem(`${shown.length} canvases displayed of ${all.length}`);
        } else {
          const box = shown[0]!.getBoundingClientRect();
          const dx = box.left + box.width / 2 - (stage.left + stage.width / 2);
          const dy = box.top + box.height / 2 - (stage.top + stage.height / 2);
          if (!near(dx, 0) || !near(dy, 0)) {
            const how = all.map((c) => `${c.className}:${c.style.width}`).join(' | ');
            problem(
              `picture off centre by ${dx}, ${dy} at ${Math.round(performance.now())} (${how})`,
            );
          }
          if (box.right > stage.right + 2 || box.bottom > stage.bottom + 2) {
            problem(
              `picture runs past the stage: ${box.width}x${box.height} in ${stage.width}x${stage.height}`,
            );
          }
          const on = frame.getBoundingClientRect();
          if (!near(on.left, box.left) || !near(on.top, box.top) || !near(on.width, box.width)) {
            problem(
              `frame ${on.left},${on.top},${on.width} is not on the picture ${box.left},${box.top},${box.width}`,
            );
          }
        }
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
}

const watched = (): Promise<Watched> =>
  page.evaluate(() => (window as unknown as { __monitorWatch: Watched }).__monitorWatch);

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  render = watchRenderWindow(launched);
  await openAutoStudio(launched);
  await markAt(page, IN, 'KeyI');
  await markAt(page, OUT, 'KeyO');
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('the monitor while an export runs', () => {
  it('keeps the picture in place from the click on Export to the end of the job', async () => {
    await startWatching();
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.click('[data-select="export-resolution"] .select__btn');
    await page.click('[data-select="export-resolution"] [role="option"][data-value="1280x720"]');
    await page.click('[data-select="export-fps"] .select__btn');
    await page.click('[data-select="export-fps"] [role="option"][data-value="30"]');
    await page.click('[data-switch="export-motion-blur"]');
    await page.click('[data-segmented="export-range"] [data-value="marks"]');
    await page.click('#export-start');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    const queued = (await invoke(page, 'export.queue', {})).items.at(-1)!;
    expect(queuedJob(queued).output.range).not.toBeNull();
    // The preview is made again for the new frame rate and blur, and its exact frame is drawn.
    await waitForPreview(page, (now) => now.ready && now.exact, 300_000);
    const item = await exportEnd(page, queued.id);
    expect(item.state).toBe('done');
    expect(probeFile(item)).toBeTruthy();
    const seen = await watched();
    // The second renderer was made in the window the watcher looked at, so this is not vacuous.
    expect(seen.canvases).toBe(2);
    expect(seen.looked).toBeGreaterThan(30);
    expect(seen.wrong).toEqual([]);
    expect(render.errors).toEqual([]);
  }, 600_000);

  it('keeps it in place when the window is resized and a second job is queued', async () => {
    await page.setViewportSize({ width: 1280, height: 760 });
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.click('[data-segmented="export-range"] [data-value="marks"]');
    await page.click('#export-start');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    await page.setViewportSize({ width: 1700, height: 940 });
    const queued = (await invoke(page, 'export.queue', {})).items.at(-1)!;
    expect(queuedJob(queued).output.range).not.toBeNull();
    await waitForPreview(page, (now) => now.ready && now.exact, 300_000);
    await exportEnd(page, queued.id);
    expect((await watched()).wrong).toEqual([]);
  }, 600_000);
});

/** The video file of a finished item (it exists in the run's folder). */
function probeFile(item: Parameters<typeof videoFile>[1]): string {
  return videoFile(path.join(launched.tempDir, 'videos'), item);
}
