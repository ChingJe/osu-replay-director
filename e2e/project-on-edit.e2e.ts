// End-to-end check of when a project becomes a file: a play that is only watched (in the player or
// opened in the studio) leaves none, and exports what the rules lay out for it, the same every
// time; the first change writes it; exporting the project as a file writes it too.
import type { ExportJob } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { flushSaves, savedProjectWhen } from './saved.ts';
import { addElement, openAutoPlay, playerJob } from './studio-elements.ts';

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoPlay(launched);
});

afterAll(async () => {
  await launched?.close();
});

/** The projects the library has files of. */
async function files(): Promise<number> {
  await flushSaves(page);
  return (await invoke(page, 'projects.list', {})).length;
}

/** What an export of the play as it is would draw (its source and settings are the same each time). */
async function drawn(): Promise<Pick<ExportJob, 'look' | 'timeline'>> {
  const job = await playerJob(page);
  return { look: job.look, timeline: job.timeline };
}

async function reopen(): Promise<void> {
  await page.click('[data-tip="Back to the library"]');
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
}

describe('when a project becomes a file', () => {
  let first: Pick<ExportJob, 'look' | 'timeline'>;

  it('leaves no file for a play that is only watched', async () => {
    expect(await files()).toBe(0);
    // The studio opened on it, and a look at its parts, change nothing either.
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await page.click('[data-tab="elements"]');
    expect(await files()).toBe(0);
    first = await drawn();
    expect(first.timeline.video.length).toBeGreaterThan(0);
    expect(await files()).toBe(0);
  });

  it('exports the same video when the play is opened again with no file', async () => {
    await reopen();
    expect(await files()).toBe(0);
    expect(await drawn()).toEqual(first);
  });

  it('writes the project at the first change', async () => {
    if (!(await page.isVisible('.playback[data-studio]'))) await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    const text = await addElement(page, 'text');
    const saved = await savedProjectWhen(page, (project) =>
      project.project.timeline.video.some((track) => track.clips.some((clip) => clip.id === text)),
    );
    expect(await files()).toBe(1);
    // The default time line, and the clip of the added element on top of it.
    const tracks = (project: { timeline: { video: { clips: unknown[] }[] } }): number =>
      project.timeline.video.reduce((sum, track) => sum + track.clips.length, 0);
    expect(tracks(saved.project)).toBe(tracks(first) + 1);
  });

  it('writes the project of a play not changed when it is exported as a file', async () => {
    const [stored] = await invoke(page, 'projects.list', {});
    await invoke(page, 'projects.delete', { id: stored!.id });
    expect(await files()).toBe(0);
    await reopen();
    expect(await files()).toBe(0);
    await page.click('#project-menu-button');
    await page.click('.menu [data-item="export-project"]');
    await page.waitForSelector('dialog[data-dialog="export-project"]');
    // The file is written as the dialog opens, a moment after it.
    await expect.poll(files).toBe(1);
  });
});
