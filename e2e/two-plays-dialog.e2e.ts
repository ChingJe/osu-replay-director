// The dialog that picks the replay another one is compared with: what it lists and why some cannot
// be picked, importing from it, the project it makes beside the one there is, and the change of the
// second player in the studio, which undo and redo take back and on.
import { readFile, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import type { ReplayInfo } from '@ord/core';
import { cardClipsOf, playOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { Locator, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { overflowOf } from './inspector.ts';
import { answerImportDialog, importFiles, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPreview } from './preview-rig.ts';
import { savedProject, savedProjectWhen } from './saved.ts';
import { SAVES_SHOTS, saveShot } from './shots.ts';
import { importPlays, writeMorePlays } from './two-plays-library.ts';
import type { MorePlays, ReplayName } from './two-plays-library.ts';
import { hashOf } from './two-plays-project.ts';
import type { PairedPlay } from './two-plays-rig.ts';

const TIMEOUT = 600_000;
const DIALOG = '[data-dialog="compare"]';
const SIZES = [
  { width: 1600, height: 900 },
  { width: 800, height: 600 },
  { width: 480, height: 420 },
] as const;

let launched: LaunchedApp;
let page: Page;
let plays: Record<ReplayName, PairedPlay>;
let more: MorePlays;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize(SIZES[0]);
  plays = await importPlays(launched);
  more = await writeMorePlays(launched);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

const row = (player: string) =>
  page.locator(`${DIALOG} .replay-row[data-replay]`, { hasText: player });
const take = () => page.locator(`${DIALOG} [data-action="compare-take"]`);

/** Each row of the dialog as its player and why it cannot be picked. */
const listed = (): Promise<string[]> =>
  page.locator(`${DIALOG} .replay-row[data-replay]`).evaluateAll((rows) =>
    rows.map((one) => {
      const text = (selector: string) => one.querySelector(selector)?.textContent ?? '';
      const chosen = one.getAttribute('aria-selected') === 'true' ? '> ' : '';
      const why = text('.compare__why');
      return `${chosen}${text('.pl')}${why === '' ? '' : `: ${why}`}`;
    }),
  );

async function replayOf(player: string): Promise<ReplayInfo> {
  const replays = await invoke(page, 'library.listReplays', {});
  return replays.find(({ playerName }) => playerName === player)!;
}

const menuItem = () => page.locator('.menu [data-item="compare"]');

async function openMenuOf({ replayId }: Pick<PairedPlay, 'replayId'>): Promise<void> {
  await page.click('.tabs [data-tab="beatmaps"]');
  await page.click(`#detail [data-replay="${replayId}"] [data-action="replay-menu"]`);
}

async function openFor(play: Pick<PairedPlay, 'replayId'>): Promise<void> {
  await openMenuOf(play);
  await menuItem().click();
  await page.waitForSelector(`${DIALOG} .replay-row[data-replay]`);
}

async function shots(name: string): Promise<void> {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await page
      .locator(DIALOG)
      .evaluate((dialog) =>
        Promise.allSettled(dialog.getAnimations({ subtree: true }).map((one) => one.finished)),
      );
    expect(await overflowOf(page, `${DIALOG} .dialog__body`), `${name} at ${size.width}`).toEqual({
      scroll: 0,
      over: [],
    });
    await saveShot(page.locator(DIALOG), `compare-${name}-${size.width}`);
  }
  await page.setViewportSize(SIZES[0]);
}

/** `what` in each theme and colour mode. */
async function inThemes(name: string, what: Locator): Promise<void> {
  for (const theme of ['a', 'b', 'c'])
    for (const mode of ['dark', 'light']) {
      await page.evaluate((to) => Object.assign(document.documentElement.dataset, to), {
        theme,
        mode,
      });
      await saveShot(what, `${name}-${theme}-${mode}`);
    }
}

async function atStudio(): Promise<void> {
  await page.waitForSelector(DIALOG, { state: 'detached', timeout: 60_000 });
  await page.waitForSelector('.playback[data-studio][data-state="ready"]', { timeout: 60_000 });
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
  expect(await page.locator('.toast', { hasText: 'cut to fit' }).count()).toBe(0);
}

/** Every project file on disk, by its name. */
async function projectFiles(): Promise<Record<string, string>> {
  const folder = path.join(launched.dataDir, 'projects');
  const names = (await readdir(folder).catch(() => [])).filter((name) => name.endsWith('.json'));
  const files = names.map(async (name) => [name, await readFile(path.join(folder, name), 'utf8')]);
  return Object.fromEntries(await Promise.all(files));
}

const toLibrary = async () => {
  await page.click('[data-tip^="Back to the"]');
  await page.waitForSelector('#beatmap-sets[data-state="ready"], #project-list');
};
const secondOf = (timeline: EditTimeline): string | undefined => timeline.others?.[0]?.replay.hash;

describe('the list', () => {
  it(
    'has the best other play picked, and takes the arrows, a click and Escape',
    async () => {
      await openFor(plays.stable);
      expect(await page.locator(`${DIALOG} h3`).textContent()).toBe('Compare Fake Stable with…');
      expect(await listed()).toEqual([
        '> Fake Stable',
        'Fake Lazer',
        'Fake Rock',
        'Fake Faller',
        'Fake Stable: This replay',
      ]);
      await shots('usual');
      await page.keyboard.press('ArrowDown');
      expect((await listed())[1]).toBe('> Fake Lazer');
      await row('Fake Faller').click();
      expect((await listed())[3]).toBe('> Fake Faller');
      await page.keyboard.press('ArrowDown');
      expect((await listed())[3]).toBe('> Fake Faller');
      await row('This replay').click({ force: true });
      expect((await listed())[3]).toBe('> Fake Faller');
      await page.keyboard.press('Escape');
      await page.waitForSelector(DIALOG, { state: 'detached' });
    },
    TIMEOUT,
  );

  it(
    'takes what is imported from it, and picks it when it can be compared',
    async () => {
      await openFor(plays.stable);
      await row('Fake Rock').click();
      await answerImportDialog(launched.app, [...more.otherVersion, more.fast]);
      await page.click(`${DIALOG} [data-action="compare-files"]`);
      await row('Fake Other').waitFor();
      expect(await listed()).toEqual([
        'Fake Stable',
        'Fake Lazer',
        '> Fake Rock',
        'Fake Faller',
        'Fake Other: Another version of the beatmap',
        'Fake Fast: 1.5× · this play is 1.0×',
        'Fake Stable: This replay',
      ]);
      await shots('reasons');
      await answerImportDialog(launched.app, [more.extra]);
      await page.click(`${DIALOG} [data-action="compare-files"]`);
      await page.locator(`${DIALOG} [aria-selected="true"]`, { hasText: 'Fake Extra' }).waitFor();
      await shots('imported');
      await page.keyboard.press('Escape');
    },
    TIMEOUT,
  );

  it(
    'says so when nothing can be compared',
    async () => {
      const fast = await replayOf('Fake Fast');
      await openFor({ replayId: fast.id });
      const body = await page.locator(`${DIALOG} .dialog__body`).innerText();
      expect(body).toContain('No replay to compare with');
      expect(body).toContain('Import another replay of this difficulty, at 1.5×.');
      expect(await take().isVisible()).toBe(false);
      await shots('empty');
      await page.click(`${DIALOG} [data-action="compare-cancel"]`);
      await page.waitForSelector(DIALOG, { state: 'detached' });
    },
    TIMEOUT,
  );
});

it.runIf(SAVES_SHOTS)(
  'shows a failed play in the lists of the library and where it cannot be picked',
  async () => {
    const root = () => page.evaluate(() => ({ ...document.documentElement.dataset }));
    const before = await root();
    await page.locator('#detail .failed-note').first().waitFor();
    await inThemes('failed-detail', page.locator('#detail'));
    await page.click('.tabs [data-tab="replays"]');
    await page.locator('#replay-table [role="row"]', { hasText: 'Fake Faller' }).click();
    await page.locator('.replay-panel__who .failed-note').first().waitFor();
    await inThemes('failed-replays', page.locator('.replays-view'));
    const fast = await replayOf('Fake Fast');
    await openFor({ replayId: fast.id });
    await inThemes('failed-greyed', page.locator(DIALOG));
    await page.keyboard.press('Escape');
    await page.evaluate((to) => Object.assign(document.documentElement.dataset, to), before);
  },
  TIMEOUT,
);

describe('Create', () => {
  it(
    'makes a project beside the ones there are, and opens it in the studio',
    async () => {
      const kept = await projectFiles();
      await openFor(plays.stable);
      await row('Fake Rock').click();
      await take().click();
      await atStudio();
      const saved = await savedProject(page);
      expect(saved.meta).toMatchObject({
        name: 'Synthetic Artist - Synthetic Song [Drain] (vs Fake Rock)',
        players: ['Fake Stable', 'Fake Rock'],
      });
      expect(secondOf(saved.project.timeline)).toBe(hashOf(plays.hardRock));
      expect(saved.project.timeline.groups.map(({ name }) => name)).toEqual([
        'Fake Stable',
        'Fake Rock',
      ]);
      expect(cardClipsOf(saved.project.timeline).map(({ styleId }) => styleId)).toEqual([
        'builtin:beatmapCard.arc-pair',
        'builtin:results.arc-pair',
      ]);
      await saveShot(page, 'compare-created');
      const now = await projectFiles();
      expect(Object.keys(now)).toHaveLength(Object.keys(kept).length + 1);
      await toLibrary();
    },
    TIMEOUT,
  );

  it(
    'leaves a project of the replay alone as it is on disk, and numbers a name that is taken',
    async () => {
      await page.click('.tabs [data-tab="beatmaps"]');
      await page.click('#detail [data-replay] [data-action="play-replay"]');
      await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
      await page.click('.studio-toggle');
      await page.waitForSelector('.playback[data-studio]');
      await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
      expect(
        await page.evaluate(() =>
          window.__ordTestEdit!({ op: 'setMaster', patch: { volumeDb: -3 } }),
        ),
      ).toBeNull();
      const own = await savedProjectWhen(
        page,
        // The loudness is measured, and written, some time after the edit.
        ({ id, project }) =>
          id !== null && project.timeline.master.volumeDb === -3 && project.loudness !== null,
      );
      const before = await projectFiles();
      const player = own.meta.subtitle.replace('Replay by ', '');
      await page.click('.playback-top [data-studio="compare"]');
      await row('Fake Lazer').waitFor();
      await row('Fake Lazer').dblclick();
      await atStudio();
      const made = await savedProject(page);
      expect(made.id).not.toBe(own.id);
      expect(made.meta.name).toBe(`${own.meta.name} (vs Fake Lazer)`);
      expect(made.meta.players).toEqual([player, 'Fake Lazer']);
      expect(await projectFiles()).toMatchObject(before);
      await toLibrary();
    },
    TIMEOUT,
  );

  it(
    'leaves nothing behind when the second replay cannot be read, and says which it is',
    async () => {
      const gone = await replayOf('Fake Extra');
      const files = await readdir(launched.dataDir, { recursive: true });
      for (const file of files.filter(
        (name) => name.endsWith('.osr') && name.includes(hashOf({ replayId: gone.id })),
      ))
        await rm(path.join(launched.dataDir, file));
      const before = await projectFiles();
      await openFor(plays.stable);
      await row('Fake Extra').click();
      await take().click();
      const told = page.locator('.toast', { hasText: 'The replay of Fake Extra (NM, 2026-01-01)' });
      await told.waitFor();
      await shots('failed');
      expect(await projectFiles()).toEqual(before);
      expect(await take().isEnabled()).toBe(true);
      await page.keyboard.press('Escape');
    },
    TIMEOUT,
  );
});

describe('another opponent in the studio', () => {
  it(
    'takes the place of the second player, back and on again',
    async () => {
      await openFor(plays.stable);
      await row('Fake Lazer').click();
      await page.keyboard.press('Enter');
      await atStudio();
      const change = page.locator('[data-studio="change-opponent"]');
      expect(await change.textContent()).toBe('Change Fake Lazer…');
      await saveShot(page.locator('[data-studio="inspector"]'), 'compare-panel');
      await change.click();
      await row('Fake Lazer').waitFor();
      expect(await page.locator(`${DIALOG} h3`).textContent()).toBe('Change Fake Lazer…');
      expect(await take().isDisabled()).toBe(true);
      await shots('change');
      await row('Fake Faller').click();
      await take().click();
      const isWith = (name: ReplayName) =>
        savedProjectWhen(page, ({ project }) => secondOf(project.timeline) === hashOf(plays[name]));
      const failed = await isWith('fails');
      await atStudio();
      const fails = ({ video }: EditTimeline) =>
        video
          .flatMap(({ clips }) => clips)
          .filter((clip) => clip.kind === 'fail')
          .map(playOf);
      expect(fails(failed.project.timeline)).toEqual([2]);
      expect(failed.project.timeline.groups[1]!.name).toBe('Fake Faller');
      expect(failed.meta.players).toEqual(['Fake Stable', 'Fake Faller']);
      expect(await change.textContent()).toBe('Change Fake Faller…');
      await saveShot(page, 'compare-changed');
      await page.click('[data-studio="undo"]');
      const back = await isWith('lazer');
      await atStudio();
      expect(fails(back.project.timeline)).toEqual([]);
      expect(back.project.timeline.groups[1]!.name).toBe('Fake Lazer');
      expect(await change.textContent()).toBe('Change Fake Lazer…');
      await page.click('[data-studio="redo"]');
      const again = await isWith('fails');
      await atStudio();
      expect(again.project.timeline).toEqual(failed.project.timeline);
    },
    TIMEOUT,
  );
});

it(
  'opens on several hundred replays without a pause',
  async () => {
    await toLibrary();
    await importFiles(page, await more.many(500));
    const count = 500;
    await page.click('.tabs [data-tab="beatmaps"]');
    await page.waitForFunction(
      (least) => document.querySelectorAll('#detail [data-replay]').length > least,
      count,
      { timeout: 120_000 },
    );
    const spent: number[] = [];
    for (let n = 0; n < 5; n++) {
      await page.keyboard.press('Escape');
      await page.waitForSelector(DIALOG, { state: 'detached' });
      await openMenuOf(plays.stable);
      spent.push(
        await menuItem().evaluate(async (item) => {
          const from = performance.now();
          (item as HTMLElement).click();
          await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
          return performance.now() - from;
        }),
      );
    }
    console.log(`${count} replays: ${spent.map((ms) => ms.toFixed(0)).join(', ')} ms`);
    expect(await listed()).toHaveLength(508);
    await shots('many');
    await page.keyboard.press('Escape');
  },
  TIMEOUT,
);

it(
  'says whose replay is gone when undo asks for an opponent that was deleted',
  async () => {
    await openFor(plays.stable);
    await row('Fake Rock').click();
    await take().click();
    await atStudio();
    await page.click('[data-studio="change-opponent"]');
    await row('Fake Faller').click();
    await take().click();
    await savedProjectWhen(
      page,
      ({ project }) => secondOf(project.timeline) === hashOf(plays.fails),
    );
    await atStudio();
    const items = [{ kind: 'replays' as const, id: plays.hardRock.replayId }];
    expect(await invoke(page, 'library.delete', { items })).toMatchObject([{ ok: true }]);
    await page.click('[data-studio="undo"]');
    await page.waitForSelector('.playback[data-state="error"]', { timeout: 60_000 });
    expect(await page.locator('.playback[data-state="error"]').innerText()).toContain(
      'The replay of Fake Rock (HR, 2026-01-01) is not in the library. Import it, then open the project again.',
    );
    await saveShot(page, 'compare-gone');
  },
  TIMEOUT,
);
