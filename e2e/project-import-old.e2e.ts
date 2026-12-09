// End-to-end check of importing a .ordproject file that an earlier version wrote (format 1): the
// project is stored as it came, and the page upgrades it the first time it opens it, in the
// accent of the user's settings, saving it at once as format 2 with the first file kept beside it.
// A synthetic map and an Auto play; the settings' accent is not the default one. The old project
// is the sample of that version's cards and thumbnail with the time line of a project made here
// (a time line has to fit the play it is opened for).
import { readFileSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { projectArchiveBytes, sampleProjectArchive } from '../test-support/project-archives.ts';
import { answerImportDialog, importFiles, invoke, launchApp, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { savedProject } from './saved.ts';
import { addElement } from './studio-elements.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';

const ACCENT = '#ff5fa2';

let launched: LaunchedApp;
let page: Page;
let library: string;
let archive: string;

const OLD_PROJECT = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL('../packages/core/test/fixtures/v0.2.2/project-no-leaderboard.json', import.meta.url),
    ),
    'utf-8',
  ),
) as Record<string, unknown>;

/** A project's file as text, its format version and its project (the file is one JSON object). */
async function fileOf(id: string): Promise<{ version: number; text: string; project: unknown }> {
  const text = await readFile(path.join(library, 'projects', `${id}.json`), 'utf-8');
  const file = JSON.parse(text) as { version: number; project: unknown };
  return { version: file.version, text, project: file.project };
}

beforeAll(async () => {
  launched = await launchApp(undefined, ({ tempDir }) => {
    const data = path.join(tempDir, 'xdg');
    return { ORD_DATA_DIR: '', XDG_DATA_HOME: data, LOCALAPPDATA: data };
  });
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  library = path.join(launched.tempDir, 'xdg', 'osu-replay-director', 'library');
  const picked = path.join(launched.tempDir, 'picked');
  await mkdir(picked, { recursive: true });
  const set = path.join(picked, 'Synthetic Artist - Synthetic Song.osz');
  await writeFile(
    set,
    makeZip([
      {
        name: 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu',
        data: syntheticOsuFile('click.wav'),
      },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  expect((await importFiles(page, [set])).ok).toBe(true);
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  // A project made here, for a time line that fits the play.
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await page.keyboard.press('Space');
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
  await addElement(page, 'text');
  const made = await savedProject(page);
  await page.click('button:has-text("Library")');
  await page.waitForSelector('.library-top');
  // The user's accent is not the classic theme's.
  await invoke(page, 'settings.writePortable', { settings: { export: { accent: ACCENT } } });
  await page.reload();
  await page.waitForSelector('#beatmap-sets[data-count="1"]', { timeout: 60_000 });
  const key = `auto:${made.meta.plays[0]!.kind === 'auto' ? (made.meta.plays[0] as { md5: string }).md5 : ''}`;
  const sample = sampleProjectArchive(key, {
    version: 1,
    project: { ...OLD_PROJECT, timeline: made.project.timeline, media: made.project.media },
  });
  archive = path.join(launched.tempDir, 'out', 'old.ordproject');
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    projectArchiveBytes({ ...sample, meta: { ...sample.meta, beatmapMd5: made.meta.beatmapMd5 } }),
  );
  // Out of the way: the old project is the only one.
  await invoke(page, 'projects.delete', { id: made.id! });
});

afterAll(async () => {
  await launched?.close();
});

describe('a project of an earlier version, imported', () => {
  it('is stored as it came, and upgraded in the user’s accent the first time it is opened', async () => {
    await page.click('.tabs [data-tab="projects"]');
    await page.waitForSelector('#project-list[data-state="ready"]');
    await answerImportDialog(launched.app, [archive]);
    await page.click('[data-action="import-project"]');
    await page.waitForSelector('dialog[data-dialog="import-project"]');
    await page.click('dialog[data-dialog="import-project"] [data-action="import"]');
    await page.waitForSelector('#project-list[data-count="1"]');
    const [listed] = await invoke(page, 'projects.list', {});
    const id = listed!.id;
    // Nothing has opened it: the file is the project of format 1, untouched.
    const imported = await fileOf(id);
    expect(imported.version).toBe(1);
    expect(await readdir(path.join(library, 'projects'))).toEqual([`${id}.json`]);

    await page.locator(`#project-list [data-project="${id}"] [data-action="open-project"]`).click();
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    // Saved at once as format 2, the file it replaces kept, in the accent of the settings.
    const upgraded = await until(
      () => fileOf(id),
      (file) => file.version === 2,
      { timeoutMs: 30_000 },
    );
    expect(await readFile(path.join(library, 'projects', `${id}.json.v1-backup`), 'utf-8')).toBe(
      imported.text,
    );
    const project = upgraded.project as {
      scenes: { playerCard: { theme: { accent: string } }[] };
    };
    expect(project.scenes.playerCard[0]!.theme.accent).toBe(ACCENT);
  });
});
