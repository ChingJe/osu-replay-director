// End-to-end check of a project whose skin is in an osu! folder that goes away and comes back, with a
// made-up stable folder that is moved aside: the studio says so once and draws the default skin, the
// project's file does not change, an export asks once and is made with the default skin, and the skin
// is shown again when the folder is back, with the project still open. A skin deleted from the
// folder is replaced, and one Undo brings the choice back.
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { clipSkinOf, skinClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { osuDbFile } from '../test-support/osu-db.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { savedProject } from './saved.ts';
import { openAutoStudio, playerJob } from './studio-elements.ts';
import { savedWhen } from './timeline-parts.ts';
import { untilValue } from './timing.ts';

const SKIN = 'stable:Far Skin';
const DEFAULT_SKIN = 'builtin:clean';
const QUESTION = 'dialog[data-dialog="away-skins"]';

let launched: LaunchedApp;
let page: Page;
let osu: string;

const skinsIn = (timeline: EditTimeline): (string | undefined)[] => [
  ...new Set(skinClipsOf(timeline).map((clip) => clipSkinOf(clip)?.skinId)),
];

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
      await writeFile(path.join(osu, 'osu!.db'), osuDbFile({ entries: [] }));
      await writeFile(
        path.join(osu, 'Skins', 'Far Skin', 'skin.ini'),
        '[General]\nName: Far Away\nAuthor: e2e\n',
      );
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
});

afterAll(async () => {
  await launched?.close();
});

describe('a project whose skin is in an osu! folder that is away', () => {
  it('says so once, draws the default skin and leaves the project as it is', async () => {
    launched = await launched.restart(() => rename(osu, `${osu}-unplugged`));
    page = launched.page;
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
      .waitForSelector(`${QUESTION}[open]`)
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

describe('a project whose skin was deleted from the osu! folder', () => {
  it('takes the default skin when the studio opens, and one Undo brings the choice back', async () => {
    launched = await launched.restart(() =>
      rm(path.join(osu, 'Skins', 'Far Skin'), { recursive: true }),
    );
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
});
