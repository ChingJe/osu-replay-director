// End-to-end check of a project whose skin is in an osu! folder that goes away and comes back, or is
// deleted from it, with a made-up stable folder.
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ThumbnailDesign } from '@ord/core';
import type { Page } from 'playwright';
import { clipSkinOf, skinClipsOf, shapeOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { osuDbFile } from '../test-support/osu-db.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { answerSaveDialog, shownDefaultPaths } from './save-dialog.ts';
import { layoutPresetNamed, savedPrefs, savedProject, savedProjectWhen } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { closeSettings, openSettings, startNewProjectsFrom } from './settings-start-rows.ts';
import { openAutoStudio, playerJob } from './studio-elements.ts';
import { openThumbnailWorkspace } from './thumbnail-sets-rig.ts';
import { savedWhen } from './timeline-parts.ts';
import { untilValue } from './timing.ts';

const SKIN = 'stable:Far Skin';
const SKIN_INI = '[General]\nName: Far Away\nAuthor: e2e\n';
const DEFAULT_SKIN = 'builtin:clean';
const QUESTION = 'dialog[data-dialog="away-skins"]';
const SETTINGS_SKIN = '[data-setting="skin"] [data-select="skin"]';
const SAVE_LAYOUT = 'dialog[data-dialog="layout-preset-save"]';

let launched: LaunchedApp;
let page: Page;
let osu: string;

const skinsIn = (timeline: EditTimeline): (string | undefined)[] => [
  ...new Set(skinClipsOf(timeline).map((clip) => clipSkinOf(clip, shapeOf(timeline))?.skinId)),
];

const thumbnailSkin = (saved: SavedProject): string | undefined =>
  (saved.project.thumbnail as ThumbnailDesign).skinId;

const presence = async (): Promise<string> =>
  (await invoke(page, 'library.skinPresence', { ids: [SKIN] }))[0]!.state;

const toast = (text: string | RegExp) => page.locator('.toast .msg', { hasText: text });

/** Opens the studio of the only project, from the Projects tab. */
async function openStudio(): Promise<void> {
  await page.click('.tabs [data-tab="projects"]');
  await page.click('#project-list[data-state="ready"] [data-action="open-project"]');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  if ((await page.locator('.playback[data-studio]').count()) === 0)
    await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
}

beforeAll(async () => {
  launched = await launchApp(
    async ({ tempDir }) => {
      osu = path.join(tempDir, 'osu!');
      await mkdir(path.join(osu, 'Songs'), { recursive: true });
      await mkdir(path.join(osu, 'Skins', 'Far Skin'), { recursive: true });
      // A folder left without any skin would not prove that the other one was deleted.
      await mkdir(path.join(osu, 'Skins', 'Near Skin'));
      await writeFile(path.join(osu, 'osu!.db'), osuDbFile({ entries: [] }));
      await writeFile(path.join(osu, 'Skins', 'Far Skin', 'skin.ini'), SKIN_INI);
    },
    () => ({ ORD_STABLE_PATH: osu }),
  );
  page = launched.page;
  await untilValue(presence, (state) => state === 'here', { timeoutMs: 60_000 });
  await openAutoStudio(launched);
  const timeline = (await savedProject(page)).project.timeline;
  const refused = await page.evaluate((edit) => window.__ordTestEdit!(edit as never), {
    op: 'setClipSkin',
    clips: skinClipsOf(timeline).map((clip) => clip.id),
    skinId: SKIN,
  });
  expect(refused).toBeNull();
  await savedWhen(page, (saved) => skinsIn(saved).join() === SKIN);
  await page.click('[data-tab="layouts"]');
  await page.click('[data-studio="save-layout-preset"]');
  await page.waitForSelector(`${SAVE_LAYOUT}[open]`);
  await page.fill(`${SAVE_LAYOUT} [data-field="layout-preset-name"]`, 'Far look');
  await page.click(`${SAVE_LAYOUT} [data-action="confirm"]`);
  await page.waitForSelector(SAVE_LAYOUT, { state: 'detached' });
  // Before a layout preset with a skin of its own is chosen, which turns this row off.
  await openSettings(page, 'playback');
  await page.click(`${SETTINGS_SKIN} .select__btn`);
  await page.click(`${SETTINGS_SKIN} [role="option"][data-value="${SKIN}"]`);
  await closeSettings(page);
  await startNewProjectsFrom(
    page,
    `layoutPreset:${(await layoutPresetNamed(page, 'Far look')).id}`,
  );
});

afterAll(async () => {
  await launched?.close();
});

describe('a project whose skin is in an osu! folder that is away', () => {
  it('says so once, draws the default skin and leaves the project as it is', async () => {
    launched = await launched.restart(() => rename(osu, `${osu}-unplugged`));
    page = launched.page;
    await page.waitForSelector('#beatmap-sets[data-state="ready"]', { state: 'attached' });
    await openSettings(page, 'playback');
    await page.waitForSelector(
      `${SETTINGS_SKIN} .select__btn >> text=Far Away (cannot be read now)`,
    );
    await closeSettings(page);
    expect((await savedPrefs(page)).skinId).toBe(SKIN);
    await openStudio();
    await toast(
      'The skin “Far Away” is in a folder of osu! stable that cannot be read now.',
    ).waitFor({ timeout: 30_000 });
    expect(skinsIn((await savedProject(page)).project.timeline)).toEqual([SKIN]);
    expect(await page.getAttribute('[data-studio="undo"]', 'data-tip')).toBe('Nothing to undo');
    expect(await page.textContent('[data-player="skin"]')).toContain(
      'Far Away (cannot be read now)',
    );
  });

  it('asks before an export, which Cancel leaves and Export anyway makes with the default skin', async () => {
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector(`${QUESTION}[open]`);
    expect(await page.textContent(QUESTION)).toContain('This video would use Clean instead.');
    await page.click('[data-away-skins-action="cancel"]');
    await page.waitForSelector(QUESTION, { state: 'detached' });
    expect(await page.locator('dialog[data-dialog="export"]').count()).toBe(0);
    expect((await invoke(page, 'export.queue', {})).items).toEqual([]);

    page
      .waitForSelector(`${QUESTION}[open]`, { timeout: 30_000 })
      .then(() => page.click('[data-away-skins-action="export"]'))
      .catch(() => undefined);
    const job = await playerJob(page);
    expect(skinsIn(job.timeline)).toEqual([DEFAULT_SKIN]);
    expect(skinsIn((await savedProject(page)).project.timeline)).toEqual([SKIN]);
  });

  it('shows the skin again when the folder is back, with the project still open', async () => {
    await rename(`${osu}-unplugged`, osu);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await toast('The skin “Far Away” can be read again and is shown.').waitFor({ timeout: 60_000 });
    await page.waitForSelector('.playback[data-studio][data-state="ready"]', { timeout: 60_000 });
    const job = await playerJob(page);
    expect(skinsIn(job.timeline)).toEqual([SKIN]);
    expect(launched.consoleErrors).toEqual([]);
  });
});

describe('a thumbnail whose skin is in an osu! folder that is away', () => {
  it('is asked about before it is saved as a PNG, which Cancel does not do', async () => {
    await openThumbnailWorkspace(page, 'Synthetic Song');
    await page.click('[data-select="thumb-mod-icons"] .select__btn');
    await page.click(`[data-select="thumb-mod-icons"] [role="option"][data-value="${SKIN}"]`);
    await savedProjectWhen(page, (saved) => thumbnailSkin(saved) === SKIN);

    launched = await launched.restart(() => rename(osu, `${osu}-unplugged`));
    page = launched.page;
    await openStudio();
    await openThumbnailWorkspace(page, 'Synthetic Song');
    const file = path.join(launched.tempDir, 'away.png');
    await answerSaveDialog(launched.app, file);
    await page.click('[data-thumb="export"]');
    await page.waitForSelector(`${QUESTION}[open]`);
    expect(await page.textContent(QUESTION)).toContain(
      'This thumbnail would use text badges for the mod icons instead.',
    );
    await page.click('[data-away-skins-action="cancel"]');
    await page.waitForSelector(QUESTION, { state: 'detached' });
    await page.waitForSelector('[data-thumb="export"]:enabled');
    expect(await shownDefaultPaths(launched.app)).toEqual([]);

    await page.click('[data-thumb="export"]');
    await page.click(`${QUESTION}[open] [data-away-skins-action="export"]`);
    await toast(/Saved away\.png/).waitFor({ timeout: 30_000 });
    expect((await readFile(file)).subarray(1, 4).toString('latin1')).toBe('PNG');
    expect(thumbnailSkin(await savedProject(page))).toBe(SKIN);
    expect(launched.consoleErrors).toEqual([]);
  });
});

describe('a project whose skin was deleted from the osu! folder', () => {
  it('takes the default skin when the studio opens, and one Undo brings the choice back', async () => {
    launched = await launched.restart(async () => {
      await rename(`${osu}-unplugged`, osu);
      await rm(path.join(osu, 'Skins', 'Far Skin'), { recursive: true });
    });
    page = launched.page;
    await untilValue(presence, (state) => state === 'gone', { timeoutMs: 60_000 });
    await openStudio();
    await toast(/no longer in the library: .* Undo brings your choice back\./).waitFor({
      timeout: 30_000,
    });
    await savedWhen(page, (saved) => skinsIn(saved).join() === DEFAULT_SKIN);
    await page.waitForSelector('.playback[data-studio][data-state="ready"]', { timeout: 60_000 });
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (saved) => skinsIn(saved).join() === SKIN);
  });

  it('is exported with the default skin at the first press, as one step', async () => {
    await page.waitForSelector('.playback[data-studio][data-state="ready"]', { timeout: 60_000 });
    const before = await page.waitForSelector('.playback[data-studio]');
    const job = await playerJob(page);
    expect(skinsIn(job.timeline)).toEqual([DEFAULT_SKIN]);
    await savedWhen(page, (saved) => skinsIn(saved).join() === DEFAULT_SKIN);
    // The screen the export was asked on gives way to one drawn with the default skin.
    await before.waitForElementState('hidden', { timeout: 60_000 });
    await page.waitForSelector('.playback[data-studio][data-state="ready"]', { timeout: 60_000 });
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (saved) => skinsIn(saved).join() === SKIN);
    expect(launched.consoleErrors).toEqual([]);
  });
});

describe('a new project from a layout preset whose skin is in an osu! folder that is away', () => {
  it('keeps the skin of the layout preset, says so and has nothing to undo', async () => {
    launched = await launched.restart(async () => {
      await mkdir(path.join(osu, 'Skins', 'Far Skin'));
      await writeFile(path.join(osu, 'Skins', 'Far Skin', 'skin.ini'), SKIN_INI);
    });
    page = launched.page;
    await untilValue(presence, (state) => state === 'here', { timeoutMs: 60_000 });
    launched = await launched.restart(() => rename(osu, `${osu}-unplugged`));
    page = launched.page;
    for (const { id } of await invoke(page, 'projects.list', {}))
      await invoke(page, 'projects.delete', { id });
    // The library opens on the tab it was left on, which is the projects'.
    await page.click('.tabs [data-tab="beatmaps"]');
    await page.waitForSelector('#beatmap-sets[data-count="1"]');
    await page.click('#beatmap-sets [data-set-id]');
    await page.click('#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    if ((await page.locator('.playback[data-studio]').count()) === 0)
      await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await toast(
      'The skin “Far Away” is in a folder of osu! stable that cannot be read now.',
    ).waitFor({ timeout: 30_000 });
    expect(skinsIn((await savedProject(page)).project.timeline)).toEqual([SKIN]);
    expect(await page.getAttribute('[data-studio="undo"]', 'data-tip')).toBe('Nothing to undo');
    expect(launched.consoleErrors).toEqual([]);
  });
});
