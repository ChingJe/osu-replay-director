// End-to-end check that text fits its box at a small and a large window: the
// source labels of a replay held by several sources in the replays tab. Each
// is photographed at 1280×720 and 1920×1080.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STABLE_FOLDER, SHARED_OSU, makePlayableLazer, makePlayableStable } from './fake-osu.ts';
import { answerImportDialog, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { syntheticReplayFile } from './synthetic-replay.ts';

/** The fake lazer helper is a POSIX script (see sources.e2e.ts); Windows reads stable only. */
const onWindows = process.platform === 'win32';

const SIZES = [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
] as const;

const STABLE_SET = `stable:${STABLE_FOLDER}`;

let launched: LaunchedApp;
let page: Page;

async function shot(name: string): Promise<void> {
  await mkdir(screenshotDir, { recursive: true });
  await page.screenshot({ path: path.join(screenshotDir, name) });
}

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
          if (!(element instanceof HTMLElement) || element.offsetParent === null) return false;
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
  await answerImportDialog(launched.app, [replay]);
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
      await shot(`fit-replays-${size.width}.png`);
      expect(
        await overflowing('#replay-table .replay-table__row > span', '.replay-table__row', true),
      ).toEqual([]);
      expect(
        await overflowing('#replay-table .c-source, #replay-table .c-source > *', '.c-source'),
      ).toEqual([]);
      expect(await overflowing('#replay-panel .replay-panel__who *', '.replay-panel')).toEqual([]);
    }
    await page.click('[data-tab="beatmaps"]');
    expect(launched.consoleErrors).toEqual([]);
  });
});
