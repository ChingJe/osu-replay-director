// End-to-end check of what a practice must not do to the user's work: lose a change or a call made
// while it starts or leaves, end their export unasked, or save a file into their osu! folder.
import { mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { ExportJob, ExportWork, IpcResult } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sampleExportJob } from '../test-support/export-job.ts';
import { makeFakeStableInstall, snapshotTree } from '../test-support/stable-install.ts';
import { exportWorker } from './export-worker.ts';
import { answerImportDialog, invoke, invokeResult, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { practise, reloaded } from './practising.ts';
import { answerSaveDialog } from './save-dialog.ts';
import { openAutoStudio } from './studio-elements.ts';

const QUESTION = 'dialog[data-dialog="quit-running"]';
const SCENE = '[data-lane="cards"] [data-kind="scene"]';

let launched: LaunchedApp;
let page: Page;

interface Watched {
  /** Presses of Delete the page's own listeners heard. */
  heard: number;
  pressed: number;
  scenes: number;
  /** The library folders of the services that answered. */
  answeredBy: string[];
}

/** Presses Delete and calls the main process all the time from `begin` on until the page is gone. */
async function keepUsingWhile(begin: 'start' | 'leave'): Promise<Watched> {
  const navigated = page.waitForEvent('framenavigated');
  await page.evaluate(
    ([what, scene]) => {
      const seen = { heard: 0, pressed: 0, scenes: 0, answeredBy: [] as string[] };
      addEventListener('keydown', (event) => {
        if (event.key === 'Delete') seen.heard++;
      });
      addEventListener('pagehide', () => {
        seen.scenes = document.querySelectorAll(scene).length;
        sessionStorage.setItem('ordTestWatched', JSON.stringify(seen));
      });
      const use = (): void => {
        seen.pressed++;
        (document.activeElement ?? document.body).dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Delete',
            code: 'Delete',
            bubbles: true,
            cancelable: true,
          }),
        );
        void window.ord!.invoke('app.info', {}).then((answer) => {
          if (answer.ok) seen.answeredBy.push(answer.value.dataDir);
        });
      };
      if (what === 'start') void window.__ordTestPractise!();
      else document.querySelector<HTMLElement>('[data-action="practice-leave"]')!.click();
      use();
      setInterval(use, 2);
    },
    [begin, SCENE] as const,
  );
  await navigated;
  await reloaded(page);
  const text = await page.evaluate(() => sessionStorage.getItem('ordTestWatched'));
  return JSON.parse(text!) as Watched;
}

/** What the project file holds but the loudness, which the preview measures and keeps by itself. */
async function savedByUser(file: string): Promise<object> {
  const { loudness: _, ...rest } = JSON.parse(await readFile(file, 'utf8')) as {
    loudness: unknown;
  };
  return rest;
}

async function leave(): Promise<void> {
  const navigated = page.waitForEvent('framenavigated');
  await page.click('[data-action="practice-leave"]');
  await navigated;
  await reloaded(page);
}

async function closeWindow(): Promise<string> {
  await launched.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
  await page.waitForSelector(`${QUESTION}[open]`, { timeout: 30_000 });
  return (await page.textContent(QUESTION)) ?? '';
}

async function queueExport(): Promise<void> {
  await page.keyboard.press('Control+KeyE');
  await page.waitForSelector('dialog[data-dialog="export"][open]');
  await page.click('#export-start');
  await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
}

/** `Export` queues nothing in a practice: the call behind it puts a video in the practice's queue. */
async function queueInPractice(): Promise<ExportJob> {
  const [set] = await invoke(page, 'library.listBeatmapSets', {});
  const job = sampleExportJob();
  if (job.source.kind !== 'auto') throw new Error('The sample job plays Auto');
  const beatmap = { setId: set!.id, md5: set!.difficulties[0]!.md5 };
  job.source = { ...job.source, beatmap, mods: [] };
  const folder = path.join(launched.tempDir, 'practised');
  job.output = { folder, fileNameTemplate: 'practised', range: null };
  await invoke(page, 'export.enqueue', { job });
  return job;
}

const states = async () => (await invoke(page, 'export.queue', {})).items.map((item) => item.state);

const messageOf = (result: IpcResult<unknown>): string =>
  result.ok ? `saved: ${JSON.stringify(result.value)}` : result.error.message;

beforeAll(async () => {
  launched = await launchApp(undefined, ({ tempDir }) => ({
    ORD_TEST_EXPORT_WORKER: '1',
    ORD_STABLE_PATH: path.join(tempDir, 'osu!'),
  }));
  page = launched.page;
  await openAutoStudio(launched);
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

describe('a practice and the user’s work', () => {
  it('takes no input from the start until the page loads again, so no change is lost', async () => {
    await page.locator(SCENE).first().click();
    await page.keyboard.press('Control+KeyS');
    await page.waitForSelector('[data-studio="save-status"][data-state="saved"]');
    const id = (await page.evaluate(() => window.__ordTestProject?.()))!.id!;
    const file = path.join(launched.dataDir, 'projects', `${id}.json`);
    const before = { shown: await page.locator(SCENE).count(), saved: await savedByUser(file) };
    expect(before.shown).toBeGreaterThan(0);

    const seen = await keepUsingWhile('start');
    expect(seen.pressed).toBeGreaterThan(1);
    expect(seen.heard).toBe(0);
    expect(seen.scenes).toBe(before.shown);
    expect(seen.answeredBy.filter((folder) => folder !== launched.dataDir)).toEqual([]);
    expect(await savedByUser(file)).toEqual(before.saved);
    await page.waitForSelector('#beatmap-sets[data-count="2"]', { timeout: 30_000 });
  });

  it('takes no input and sends no call to the user’s services while it leaves', async () => {
    const seen = await keepUsingWhile('leave');
    expect(seen.pressed).toBeGreaterThan(1);
    expect(seen.heard).toBe(0);
    expect(seen.answeredBy.filter((folder) => folder === launched.dataDir)).toEqual([]);
    await page.waitForSelector('.playback[data-studio]', { timeout: 60_000 });
    expect((await invoke(page, 'app.info', {})).dataDir).toBe(launched.dataDir);
  });

  it('asks about the user’s export before the window closes, not about the practice’s', async () => {
    await page.waitForSelector(SCENE, { timeout: 60_000 });
    await queueExport();
    const work = await exportWorker<ExportWork | null>(launched.app, 'exportWorker.next', {});
    expect(work).not.toBeNull();
    const [mine] = (await invoke(page, 'export.queue', {})).items;
    await practise(page);
    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await queueExport();
    expect(await states()).toEqual([]);
    await queueInPractice();
    expect(await states()).toEqual(['queued']);

    const text = await closeWindow();
    expect(text).toContain('1 export will be stopped');
    expect(text).toContain(`“${mine!.title}” is still being made.`);
    expect(text).not.toContain('Exports that are waiting');
    await page.click(`${QUESTION} [data-action="cancel"]`);
    await page.waitForSelector(QUESTION, { state: 'detached' });
    await leave();
    expect(await states()).toEqual(['running']);

    await practise(page);
    await closeWindow();
    const closed = launched.app.waitForEvent('close', { timeout: 60_000 });
    await page.click(`${QUESTION} [data-action="confirm"]`);
    await closed;
  });

  it('saves nothing into the user’s osu! folder, whichever way the folder is chosen', async () => {
    const osu = path.join(launched.tempDir, 'osu!');
    launched = await launched.restart(async () => {
      await makeFakeStableInstall(osu);
    });
    page = launched.page;
    expect(await states()).toEqual(['cancelled']);
    expect(await readdir(path.join(launched.tempDir, 'cache', 'practice'))).toEqual([]);
    await practise(page);
    const sources = await invoke(page, 'sources.status', {});
    expect(sources.map((status) => status.path)).toEqual([null, null]);
    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await page.keyboard.press('Control+KeyS');
    await page.waitForSelector('[data-studio="save-status"][data-state="saved"]');
    const [project] = await invoke(page, 'projects.list', {});
    const job = await queueInPractice();

    const before = await snapshotTree(osu);
    const folder = path.join(osu, 'Songs', 'mine');
    await answerSaveDialog(launched.app, folder);
    await answerImportDialog(launched.app, [path.join(osu, 'Songs')]);
    const png = await page.evaluateHandle(async () => {
      const canvas = new OffscreenCanvas(1280, 720);
      canvas.getContext('2d')!.fillRect(0, 0, 10, 10);
      return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
    });
    const answers = {
      picture: await page.evaluate(
        (bytes) => window.ord!.invoke('thumbnail.save', { png: bytes, name: 'mine' }),
        png,
      ),
      project: await invokeResult(page, 'projects.exportFile', {
        id: project!.id,
        pack: { assets: [], replays: [], beatmapSet: false, website: false },
      }),
      projects: await invokeResult(page, 'projects.pickExportFolder', {}),
      settings: await invokeResult(page, 'settings.exportFile', { settings: {} }),
      look: await invokeResult(page, 'styleFolders.createLook', {
        from: { kind: 'builtin', id: 'arc' },
      }),
    };
    for (const [what, answer] of Object.entries(answers)) {
      expect(messageOf(answer), what).toBe(
        'Nothing can be saved inside an osu! folder. Choose another folder.',
      );
    }
    const video = await invokeResult(page, 'export.enqueue', {
      job: { ...job, output: { ...job.output, folder: path.join(osu, 'Songs') } },
    });
    expect(messageOf(video)).toContain('The folder for videos cannot be inside an osu! folder');
    expect(await snapshotTree(osu)).toEqual(before);

    const elsewhere = path.join(launched.tempDir, 'mine');
    await mkdir(elsewhere);
    await answerSaveDialog(launched.app, path.join(elsewhere, 'mine.png'));
    expect(
      await page.evaluate(
        (bytes) => window.ord!.invoke('thumbnail.save', { png: bytes, name: 'mine' }),
        png,
      ),
    ).toMatchObject({ ok: true });
    expect(await readdir(elsewhere)).toEqual(['mine.png']);
  });
});
