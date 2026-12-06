// End-to-end check that text fits its box at a small and a large window: the
// source labels of a replay held by several sources in the replays tab, and
// the player's skin menu and its list with a skin of a short name and one of
// a long name, and the hints about Auto's mods: the tooltip of the player's
// mods and the "?" popover of the library's Auto tab. Each is photographed at
// 1280×720 and 1920×1080.
import { playfieldClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { STABLE_FOLDER, SHARED_OSU, makePlayableLazer, makePlayableStable } from './fake-osu.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { syntheticReplayFile } from './synthetic-replay.ts';
import { saveShot } from './shots.ts';

/** The fake lazer helper is a POSIX script (see sources.e2e.ts); Windows reads stable only. */
const onWindows = process.platform === 'win32';

const SIZES = [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
] as const;

const STABLE_SET = `stable:${STABLE_FOLDER}`;
const SHORT_SKIN = 'A';
const LONG_SKIN = 'A Skin With A Rather Long Name That Does Not Fit In The List Of Skins';

let launched: LaunchedApp;
let page: Page;

/**
 * The elements matching `selector` that stick out of `container` (the closest ancestor matching
 * it), or whose content is wider or taller than their box unless `clipped` allows that (text cut
 * with an ellipsis): their outer HTML, cut short.
 */
function overflowing(selector: string, container: string, clipped = false): Promise<string[]> {
  return page.$$eval(
    selector,
    (elements, [within, cut]) =>
      elements
        .filter((element) => {
          if (!(element instanceof HTMLElement) || element.getClientRects().length === 0)
            return false;
          const box = element.getBoundingClientRect();
          const outer = element.closest(within)?.getBoundingClientRect();
          const sticksOut =
            outer !== undefined &&
            (box.left < outer.left - 0.5 ||
              box.right > outer.right + 0.5 ||
              box.top < outer.top - 0.5 ||
              box.bottom > outer.bottom + 0.5);
          const tooBig =
            element.scrollWidth > element.clientWidth + 1 ||
            element.scrollHeight > element.clientHeight + 1;
          return sticksOut || (tooBig && !cut);
        })
        .map((element) => element.outerHTML.slice(0, 200)),
    [container, clipped] as const,
  );
}

beforeAll(async () => {
  let helper = '';
  let stableRoot = '';
  let lazerRoot = '';
  launched = await launchApp(
    async ({ tempDir }) => {
      stableRoot = path.join(tempDir, 'osu!');
      lazerRoot = path.join(tempDir, 'lazer');
      await makePlayableStable(stableRoot);
      if (!onWindows) {
        helper = await makePlayableLazer(lazerRoot, path.join(tempDir, 'helper'));
      }
    },
    () => ({
      ORD_STABLE_PATH: stableRoot,
      ...(onWindows ? {} : { ORD_LAZER_PATH: lazerRoot, ORD_HELPER_PATH: helper }),
    }),
  );
  page = launched.page;
  await page.setViewportSize(SIZES[0]);
  const picked = path.join(launched.tempDir, 'picked');
  await mkdir(picked, { recursive: true });
  const replay = path.join(picked, 'stable replay.osr');
  // The replay stable and lazer hold too: one replay with three sources.
  await writeFile(replay, syntheticReplayFile(SHARED_OSU));
  const skins = [SHORT_SKIN, LONG_SKIN].map((name) => path.join(picked, `${name}.osk`));
  for (const skin of skins) {
    await writeFile(skin, makeZip([{ name: 'cursor.png', data: 'not an image' }]));
  }
  await answerImportDialog(launched.app, [replay, ...skins]);
  await page.waitForSelector(`[data-set-id="${STABLE_SET}"]`, { timeout: 60_000 });
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForFunction(async () => {
    const result = await window.ord?.invoke('library.listReplays', {});
    return result?.ok === true && result.value.some((replay) => replay.id.startsWith('imported:'));
  });
});

afterAll(async () => {
  await launched?.close();
});

describe('text fits its box', () => {
  it('in the replays tab, with a replay of several sources', async () => {
    await page.click('[data-tab="replays"]');
    await page.waitForSelector('#replay-table .replay-table__row');
    // The replay's own label, and the other sources in one `+N` named in its tooltip.
    const more = page.locator('#replay-table [data-replay^="imported:"] .c-source .src--more');
    expect(await more.textContent()).toBe(onWindows ? '+1' : '+2');
    expect(await more.getAttribute('data-tip')).toBe(
      onWindows ? 'Also in osu! stable' : 'Also in osu! stable and osu! lazer',
    );
    for (const size of SIZES) {
      await page.setViewportSize(size);
      await page.click('#replay-table .replay-table__row');
      await waitForStableLayout(page, ['#replay-table', '#replay-panel']);
      await saveShot(page, `fit-replays-${size.width}.png`);
      // Theme C's frame corners reach past the row on purpose; they hold no text.
      expect(
        await overflowing(
          '#replay-table .replay-table__row > span:not(.corners)',
          '.replay-table__row',
          true,
        ),
      ).toEqual([]);
      expect(
        await overflowing('#replay-table .c-source, #replay-table .c-source > *', '.c-source'),
      ).toEqual([]);
      expect(await overflowing('#replay-panel .replay-panel__who *', '.replay-panel')).toEqual([]);
      // The beatmap's length, in the panel always and in the table when there is room.
      expect(await page.textContent('#replay-panel [data-value="Length"] .kv__value')).toMatch(
        /^\d+:\d\d$/,
      );
      const lengthCell = page.locator('#replay-table .replay-table__row .c-length').first();
      expect(await lengthCell.isVisible()).toBe(size.width > 1400);
      if (size.width > 1400) expect(await lengthCell.textContent()).toMatch(/^\d+:\d\d$/);
    }
    await page.click('[data-tab="beatmaps"]');
    expect(launched.consoleErrors).toEqual([]);
  });

  it("in the player's skin menu and its list, with a short and a long name", async () => {
    await page.click(`#beatmap-sets [data-set-id="${STABLE_SET}"]`);
    await page.click('#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    const menu = '[data-select="player-skin"]';
    for (const skin of [SHORT_SKIN, LONG_SKIN]) {
      await page.click(`${menu} .select__btn`);
      await page.click(`${menu} [role="option"][data-value="imported:${skin}"]`);
      await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
      await page.waitForFunction(
        ([selector, name]) => document.querySelector(`${selector} .val`)?.textContent === name,
        [menu, skin] as const,
      );
      for (const size of SIZES) {
        await page.setViewportSize(size);
        await waitForStableLayout(page, ['.playback-top', menu]);
        expect(await overflowing(`${menu} .select__btn`, '.select')).toEqual([]);
        expect(await overflowing(`${menu} .select__btn *`, '.select__btn', true)).toEqual([]);
        expect(await overflowing('.playback-top > *', '.playback-top', true)).toEqual([]);
        // The list stays in the window, and long names are cut short inside it.
        await page.click(`${menu} .select__btn`);
        await waitForStableLayout(page, [`${menu} .menu.is-open`]);
        const name = skin === SHORT_SKIN ? 'short' : 'long';
        await saveShot(page, `fit-player-skin-${name}-${size.width}.png`);
        expect(await overflowing(`${menu} .menu.is-open`, 'body')).toEqual([]);
        expect(await overflowing(`${menu} .menu.is-open [role="option"]`, '.menu')).toEqual([]);
        expect(
          await overflowing(`${menu} .menu.is-open [role="option"] *`, '[role="option"]', true),
        ).toEqual([]);
        await page.keyboard.press('Escape');
        await page.waitForSelector(`${menu} .menu.is-open`, { state: 'detached' });
      }
    }
    // Two gameplay clips with different skins: the menu says Mixed and still fits the bar.
    const timeline = await page.evaluate(
      () => (window.__ordTestProject!()!.project as { timeline: EditTimeline }).timeline,
    );
    const [whole] = playfieldClipsOf(timeline);
    const refused = await page.evaluate(
      ([id, at]) => window.__ordTestEdit!({ op: 'split', clips: [id!], at: at!, alone: false }),
      [whole!.id, whole!.start + 1000] as const,
    );
    expect(refused).toBeNull();
    const [, second] = playfieldClipsOf(
      await page.evaluate(
        () => (window.__ordTestProject!()!.project as { timeline: EditTimeline }).timeline,
      ),
    );
    await page.evaluate(
      ([id, skinId]) =>
        window.__ordTestEdit!({ op: 'setPlayfieldLook', clips: [id!], patch: { skinId: skinId! } }),
      [second!.id, `imported:${SHORT_SKIN}`] as const,
    );
    await page.waitForFunction(
      (selector) => document.querySelector(`${selector} .val`)?.textContent === 'Mixed',
      menu,
    );
    for (const size of SIZES) {
      await page.setViewportSize(size);
      await waitForStableLayout(page, ['.playback-top', menu]);
      expect(await overflowing(`${menu} .select__btn`, '.select')).toEqual([]);
      expect(await overflowing('.playback-top > *', '.playback-top', true)).toEqual([]);
      await saveShot(page, `fit-player-skin-mixed-${size.width}.png`);
    }
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    expect(launched.consoleErrors).toEqual([]);
  });

  it("in the hints about Auto's mods: the player's tooltip and the Auto tab's popover", async () => {
    await page.click('#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    for (const size of SIZES) {
      await page.setViewportSize(size);
      await page.mouse.move(0, size.height / 2);
      await page.waitForSelector('.tooltip.is-open', { state: 'detached' });
      await page.hover('[data-player="auto-mods"]');
      await page.waitForSelector('.tooltip.is-open');
      await waitForStableLayout(page, ['.tooltip.is-open']);
      await saveShot(page, `fit-auto-mods-tip-${size.width}.png`);
      expect(await page.textContent('.tooltip.is-open')).toContain("library's Auto tab");
      expect(await overflowing('.tooltip.is-open', 'body')).toEqual([]);
    }
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');

    await page.click('[data-subtab="auto"]');
    for (const size of SIZES) {
      await page.setViewportSize(size);
      await page.click('[data-help="auto-mods"]');
      await waitForStableLayout(page, ['.popover.is-open', '#detail']);
      await saveShot(page, `fit-auto-help-${size.width}.png`);
      expect(await overflowing('.popover.is-open, .popover.is-open *', 'body')).toEqual([]);
      expect(await overflowing('#detail [data-field="auto-tab"] *', '#detail')).toEqual([]);
      await page.keyboard.press('Escape');
    }
    expect(launched.consoleErrors).toEqual([]);
  });
});
