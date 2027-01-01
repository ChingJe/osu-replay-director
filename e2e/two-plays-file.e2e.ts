// A project of two plays taken to a computer with nothing of its own: what the dialogs tell of its
// two replays, and that the video made there is the one made here.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  afterExportStart,
  drawnFrameHashes,
  exportEnd,
  hashDrawnFrames,
  mixedAudioHash,
  rememberQueuedJobs,
  watchRenderWindow,
} from './export-run.ts';
import { waitForStableLayout } from './layout.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPreview } from './preview-rig.ts';
import { newestStoredProject, savedProject } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { importPlays } from './two-plays-library.ts';
import { openProjectOfTwo } from './two-plays-project.ts';
import { pairJobs } from './two-plays-rig.ts';

const PLAYERS = ['Fake Stable', 'Fake Lazer'] as const;
const SIZES = [
  { width: 1280, height: 720 },
  { width: 800, height: 600 },
] as const;
const USUAL = { width: 1600, height: 900 };

let here: LaunchedApp;
let there: LaunchedApp;
/** The project file with both replays, and the one without the second. */
let whole: string;
let without: string;

interface Made {
  project: SavedProject;
  frames: string[];
  sound: string;
}
let made: Made;

/** Screenshots of the dialog `name` at each size. */
async function shot(page: Page, dialog: string, name: string): Promise<void> {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await waitForStableLayout(page, [`dialog[data-dialog="${dialog}"]`]);
    await saveShot(page, `two-plays-file-${name}-${size.width}`);
  }
  await page.setViewportSize(USUAL);
}

async function projectsTab(page: Page): Promise<void> {
  if (await page.isVisible('.playback')) await page.click('[data-tip^="Back to the"]');
  await page.click('.tabs [data-tab="projects"]');
  await page.waitForSelector('#project-list[data-state="ready"]');
}

/** Exports the video of the project the studio has open, as the user does. */
async function videoOf(page: Page): Promise<Omit<Made, 'project'>> {
  await hashDrawnFrames(page);
  await page.evaluate(() => localStorage.setItem('ordTestKeepAudio', '1'));
  await rememberQueuedJobs(page);
  await page.keyboard.press('Control+KeyE');
  await page.waitForSelector('dialog[data-dialog="export"][open]');
  await page.click('[data-segmented="export-range"] [data-value="marks"]');
  await page.click('#export-start');
  await afterExportStart(page);
  await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  const queued = (await invoke(page, 'export.queue', {})).items.at(-1)!;
  const item = await exportEnd(page, queued.id);
  if (item.state !== 'done') throw new Error(`The export ended ${item.state}: ${item.error}`);
  return { frames: await drawnFrameHashes(page, item), sound: await mixedAudioHash(page, item) };
}

async function writeProjectFile(id: string, file: string, choose: () => Promise<void>) {
  const { app, page } = here;
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = (async () => ({
      canceled: false,
      filePath,
    })) as typeof dialog.showSaveDialog;
  }, file);
  await page.click(`#project-list [data-project="${id}"] [data-action="project-menu"]`);
  await page.click('.menu [data-item="export-project"]');
  await page.waitForSelector('dialog[data-dialog="export-project"]');
  await choose();
  await page.click('dialog[data-dialog="export-project"] [data-action="export"]');
  await page.waitForSelector('dialog[data-dialog="export-project"]', { state: 'detached' });
  await page.waitForSelector(`.toast:has-text("Exported ${path.basename(file)}")`);
}

/** Opens the import dialog of `file` on the other computer; what it says, line by line. */
async function importDialog(file: string): Promise<string[]> {
  const { app, page } = there;
  await answerImportDialog(app, [file]);
  await page.click('[data-action="import-project"]');
  await page.waitForSelector('dialog[data-dialog="import-project"]');
  return page.locator('dialog[data-dialog="import-project"] li').allTextContents();
}

const closeImport = async (action: 'cancel' | 'import'): Promise<void> => {
  await there.page.click(`dialog[data-dialog="import-project"] [data-action="${action}"]`);
  await there.page.waitForSelector('dialog[data-dialog="import-project"]', { state: 'detached' });
};

beforeAll(async () => {
  here = await launchApp();
  const { page } = here;
  const render = watchRenderWindow(here);
  await page.setViewportSize(USUAL);
  const plays = await importPlays(here);
  await page.click('#detail [data-replay] [data-action="play-replay"]');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  const base = await savedProject(page);
  const pair = [plays.stable, plays.lazer] as const;
  const { both } = pairJobs(path.join(here.tempDir, 'out'), 'both', ...pair);
  const id = await openProjectOfTwo(page, base, pair, both.timeline, PLAYERS);
  const video = await videoOf(page);
  expect(render.errors).toEqual([]);
  await projectsTab(page);

  const folder = path.join(here.tempDir, 'files');
  await mkdir(folder, { recursive: true });
  whole = path.join(folder, 'whole.ordproject');
  without = path.join(folder, 'without.ordproject');
  await writeProjectFile(id, whole, async () => {
    await page.check('[data-field="include-beatmap-set"]');
    await shot(page, 'export-project', 'export-dialog');
  });
  await writeProjectFile(id, without, async () => {
    await page.locator('[data-pack-replay]').nth(1).uncheck();
  });
  made = { ...video, project: (await newestStoredProject(page))! };
}, 600_000);

afterAll(async () => {
  await here?.close();
  await there?.close();
});

describe('a project of two plays on a computer with nothing of its own', () => {
  it('names the player whose replay is in neither the file nor the library', async () => {
    await here.app.close();
    there = await launchApp();
    await there.page.setViewportSize(USUAL);
    await projectsTab(there.page);
    expect((await importDialog(without)).slice(0, 2)).toEqual([
      'The replay of Fake Stable is in the file and is imported with it.',
      'The replay of Fake Lazer is not in the file or the library. Import it, then open the project.',
    ]);
    await shot(there.page, 'import-project', 'import-missing');
    await closeImport('cancel');
  });

  it('arrives as it was', async () => {
    const { page } = there;
    expect((await importDialog(whole)).slice(0, 2)).toEqual(
      PLAYERS.map((player) => `The replay of ${player} is in the file and is imported with it.`),
    );
    expect(await page.textContent('dialog[data-dialog="import-project"]')).toContain(
      'Fake Stable vs Fake Lazer',
    );
    await shot(page, 'import-project', 'import-included');
    await closeImport('import');
    await page.waitForSelector('#project-list[data-count="1"]');
    const arrived = (await newestStoredProject(page))!;
    expect(arrived.project).toEqual(made.project.project);
    expect({ ...arrived.meta, createdAt: 0 }).toEqual({ ...made.project.meta, createdAt: 0 });
    expect(await invoke(page, 'library.listReplays', {})).toHaveLength(2);
  }, 120_000);

  it('makes the same video there', async () => {
    const { page } = there;
    const render = watchRenderWindow(there);
    await page.click('#project-list [data-action="open-project"]');
    await page.waitForSelector('.playback[data-studio][data-state="ready"]', { timeout: 60_000 });
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    const video = await videoOf(page);
    expect(video.frames.length).toBeGreaterThan(100);
    expect(new Set(video.frames).size).toBeGreaterThan(30);
    expect(video.frames).toEqual(made.frames);
    expect(video.sound).toBe(made.sound);
    expect(render.errors).toEqual([]);
  }, 600_000);

  it('says of both that the library has them', async () => {
    await projectsTab(there.page);
    expect((await importDialog(whole)).slice(0, 2)).toEqual(
      PLAYERS.map((player) => `The replay of ${player} is in the library.`),
    );
    await shot(there.page, 'import-project', 'import-in-library');
    await closeImport('cancel');
    expect(there.consoleErrors).toEqual([]);
  });
});
