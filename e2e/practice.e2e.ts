// End-to-end check of practising: the sample library on services of its own, and coming back to
// the user's own files, screen and export as they were. The render window is stood in for.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ExportWork } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { snapshotTree } from '../test-support/stable-install.ts';
import { appProcessId } from './close-app.ts';
import { centreOf, letGo, pickUpFiles } from './drop-files.ts';
import { exportWorker } from './export-worker.ts';
import { invoke, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { playbackSnapshot } from './player.ts';
import { practise, reloaded } from './practising.ts';
import { openAutoStudio } from './studio-elements.ts';
import { seekTo } from './timeline-parts.ts';
import { saveShot } from './shots.ts';
import { untilValue } from './timing.ts';

let launched: LaunchedApp;
let page: Page;
/** What the start and the leave took, written to `practice-times.txt` of the screenshots. */
const measured: string[] = [];

const BAR = '.practice-bar';
const SETTINGS = [
  'settings.json',
  'machine-settings.json',
  'app-settings.json',
  'export-queue.json',
  'dialog-folders.json',
];

async function usersFiles(): Promise<Record<string, string>> {
  const files = await snapshotTree(launched.dataDir);
  const players = path.join(launched.tempDir, 'cache', 'osu-api');
  for (const [name, entry] of Object.entries(await snapshotTree(players).catch(() => ({}))))
    files[`players/${name}`] = entry;
  const videos = path.join(launched.tempDir, 'videos');
  for (const [name, entry] of Object.entries(await snapshotTree(videos).catch(() => ({}))))
    files[`videos/${name}`] = entry;
  for (const name of SETTINGS) {
    const text = await readFile(path.join(launched.tempDir, 'user-data', name), 'utf8').catch(
      () => 'absent',
    );
    files[`settings/${name}`] = text;
  }
  return files;
}

/** What the user's own export changed: its queue, its video, and the partial file it replaced. */
async function theirExport(): Promise<string[]> {
  const [video] = await readdir(path.join(launched.tempDir, 'videos'));
  return ['settings/export-queue.json', `videos/${video}`, `videos/${video}.part`];
}

/** The user's files that are not as they were in `before`, added and removed ones too. */
async function changedSince(before: Record<string, string>): Promise<string[]> {
  const after = await usersFiles();
  // A folder's time changes with what is written in it; the files in it tell what changed.
  for (const files of [before, after])
    for (const [name, entry] of Object.entries(files))
      if (entry.endsWith(' dir')) files[name] = 'dir';
  const names = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...names].filter((name) => before[name] !== after[name]).sort();
}

async function practiceRuns(): Promise<string[]> {
  return readdir(path.join(launched.tempDir, 'cache', 'practice')).catch(() => []);
}

async function logLines(pattern: RegExp): Promise<string[]> {
  const logs = await launched.app.evaluate(({ app }) => app.getPath('logs'));
  const text = await readFile(path.join(logs, 'ord.log'), 'utf8').catch(() => '');
  return text.split('\n').filter((line) => pattern.test(line));
}

const projectFile = (id: string) => path.join(launched.dataDir, 'projects', `${id}.json`);
const scenesIn = (text: string) => text.match(/"kind":\s*"scene"/g)?.length ?? 0;

async function deleteScene(): Promise<void> {
  await page.locator('[data-lane="cards"] [data-kind="scene"]').first().click();
  await page.keyboard.press('Delete');
}

/** The page's JavaScript heap in use, MB. */
const heap = async () =>
  page.evaluate(
    () =>
      ((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ??
        0) /
      1024 /
      1024,
  );

const place = async () => ({
  project: (await page.evaluate(() => window.__ordTestProject?.()))?.id ?? null,
  time: await page.evaluate(() => window.__ordTestPreview?.time() ?? null),
});

beforeAll(async () => {
  launched = await launchApp(undefined, () => ({ ORD_TEST_EXPORT_WORKER: '1' }));
  page = launched.page;
  await openAutoStudio(launched);
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

describe('practising', () => {
  let before: Record<string, string>;
  /** The one file of the user's the practice may change: the project it wrote before starting. */
  let saved: string;
  let where: { project: string | null; time: number | null };
  let work: ExportWork;

  it('writes the studio’s change first, and shows the sample library with the bar', async () => {
    await deleteScene();
    await page.keyboard.press('Control+KeyS');
    await page.waitForSelector('[data-studio="save-status"][data-state="saved"]');
    const project = (await page.evaluate(() => window.__ordTestProject?.()))!.id!;
    const scenes = scenesIn(await readFile(projectFile(project), 'utf8'));
    await seekTo(page, 2000);
    await untilValue(
      async () => (await place()).time ?? 0,
      (time) => Math.abs(time - 2000) < 100,
    );
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.click('#export-start');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    work = (await exportWorker<ExportWork | null>(launched.app, 'exportWorker.next', {}))!;
    expect(work).not.toBeNull();
    await deleteScene();
    where = await place();
    expect(where.project).toBe(project);
    saved = `projects/${project}.json`;
    before = await usersFiles();
    expect(before[saved]).toBeDefined();

    const heapBefore = await heap();
    const took = await practise(page);
    measured.push(`Start, as the page sees it: ${took} ms.`);
    measured.push(
      `Page heap: ${heapBefore.toFixed(1)} MB before, ${(await heap()).toFixed(1)} MB practising.`,
    );
    expect(await changedSince(before)).toEqual([saved]);
    expect(scenesIn(await readFile(projectFile(project), 'utf8'))).toBe(scenes - 1);

    expect(await page.textContent(BAR)).toContain(
      'Practice: sample beatmaps and replays. Nothing here is saved.',
    );
    for (const control of ['#settings-button', '#import-button', '#rescan-button']) {
      expect(await page.getAttribute(control, 'aria-disabled')).toBe('true');
      expect(await page.getAttribute(control, 'data-tip')).toBe('Not available while practising');
    }
    await saveShot(page, 'practice-library', { stable: [BAR, '#beatmap-sets'] });
    const sets = await invoke(page, 'library.listBeatmapSets', {});
    expect(sets.map((set) => set.title).sort()).toEqual(['Sample March', 'Sample Waltz']);
    expect(await practiceRuns()).toHaveLength(1);
  });

  it('plays a sample replay, keeps the user’s export going, and touches none of their files', async () => {
    await page.evaluate(() => {
      const told = { count: 0 };
      (window as unknown as { __ordTestUserQueue?: typeof told }).__ordTestUserQueue = told;
      window.ord!.on('export.changed', () => told.count++);
    });
    const dropped = path.join(launched.tempDir, 'dropped', 'Dropped Artist - Dropped Song.osz');
    await mkdir(path.dirname(dropped), { recursive: true });
    await writeFile(dropped, 'not a beatmap');
    await pickUpFiles(page, [dropped]);
    await letGo(page, await centreOf(page, '#beatmap-sets'));
    await page
      .locator('.toast .msg', { hasText: 'Not available while practising' })
      .waitFor({ timeout: 10_000 });
    await page.waitForSelector('#detail [data-replay]');
    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await untilValue(
      async () => (await playbackSnapshot(page))?.framesDrawn ?? 0,
      (frames) => frames > 5,
    );
    await saveShot(page, 'practice-replay');
    const progress = { phase: 'video', frame: 10, frames: 20, renderFps: 30, etaSeconds: 1 };
    expect(
      await exportWorker(launched.app, 'exportWorker.progress', { id: work.id, progress }),
    ).toEqual({ cancelled: false });
    await launched.app.evaluate(
      (_electron, id) =>
        (
          globalThis as unknown as {
            ordTestExportWorker: (channel: string, request: unknown) => Promise<unknown>;
          }
        ).ordTestExportWorker('exportWorker.writeFile', {
          id,
          position: 0,
          data: new Uint8Array([0, 0, 0, 8, 102, 116, 121, 112]).buffer,
        }),
      work.id,
    );
    await exportWorker(launched.app, 'exportWorker.finish', {
      id: work.id,
      warnings: [],
      peakLimited: null,
    });
    expect(await changedSince(before)).toEqual([saved, ...(await theirExport())].sort());
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { __ordTestUserQueue: { count: number } }).__ordTestUserQueue.count,
      ),
    ).toBe(0);
  });

  it('leaves with Esc to where the studio was, and removes the practice’s folder', async () => {
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-count="2"]');
    const other = page.locator('#beatmap-sets [data-set-id][aria-selected="false"]').first();
    const startedAt = performance.now();
    const navigated = page.waitForEvent('framenavigated');
    // A setting changes (the set chosen), and the practice is left before it is written.
    await other.click();
    await page.keyboard.press('Escape');
    await navigated;
    await reloaded(page);
    await page.waitForSelector('.playback[data-studio]', { timeout: 60_000 });
    const back = await untilValue(place, (now) => now.time !== null && now.time > 0, {
      timeoutMs: 30_000,
    });
    measured.push(`Leave, as the page sees it: ${Math.round(performance.now() - startedAt)} ms.`);
    expect(await page.$(BAR)).toBeNull();
    measured.push(`Page heap after leaving: ${(await heap()).toFixed(1)} MB.`);
    expect(back.project).toBe(where.project);
    expect(back.time).toBeCloseTo(where.time!, 3);
    expect(await page.getAttribute('#player-settings-button', 'aria-disabled')).toBeNull();
    expect(await practiceRuns()).toEqual([]);
    const { items } = await invoke(page, 'export.queue', {});
    expect(items.map((item) => item.state)).toEqual(['done']);
    expect(await readdir(path.join(launched.tempDir, 'videos'))).toHaveLength(1);
    expect(await changedSince(before)).toEqual([saved, ...(await theirExport())].sort());
    const times = await logLines(/Practice (started|left) in/);
    await mkdir(screenshotDir, { recursive: true });
    await writeFile(
      path.join(screenshotDir, 'practice-times.txt'),
      [...measured, ...times].join('\n'),
    );
    expect(times).toHaveLength(2);
  });

  it('removes what a practice left when the app was ended during it', async () => {
    before = await usersFiles();
    await practise(page);
    expect(await practiceRuns()).toHaveLength(1);
    process.kill(await appProcessId(launched.app), 'SIGKILL');
    launched = await launched.restart();
    page = launched.page;
    await page.waitForSelector('#beatmap-sets[data-state="ready"]', { timeout: 60_000 });
    expect(await untilValue(practiceRuns, (runs) => runs.length === 0)).toEqual([]);
    expect(await page.$(BAR)).toBeNull();
    expect(await changedSince(before)).toEqual([]);
  });
});
