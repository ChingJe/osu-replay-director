// End-to-end checks of the local osu! installations on the library screen,
// with fake stable and lazer folders (and a fake helper for lazer): both
// sources listed, the same set merged into one row with a faint second
// label, the sources in the filter panel, the scan line during a rescan, the osu! folders
// dialog, playing a beatmap with Auto and a replay from each source (to the
// counts of its header), and the welcome when no osu! is found. The fake
// folders must be unchanged afterwards.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { osrFile } from '../test-support/osr.ts';
import { snapshotTree } from '../test-support/stable-install.ts';
import { LAZER_SET, STABLE_FOLDER, makePlayableLazer, makePlayableStable } from './fake-osu.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { waitForPlayback } from './player.ts';
import { SYNTHETIC_REPLAY_RESULT } from './synthetic-replay.ts';
import { saveShot } from './shots.ts';

/**
 * The fake lazer helper runs through a script with a shebang, which Windows
 * cannot start (nor a `.cmd`, which Node does not spawn without a shell): the
 * lazer tests are skipped there, and listed as skipped. stable needs no
 * helper and is tested on every platform.
 */
const onWindows = process.platform === 'win32';

const STABLE_SET = `stable:${STABLE_FOLDER}`;
const LAZER_SET_ID = `lazer:${LAZER_SET}`;

async function shot(page: Page, name: string): Promise<void> {
  await saveShot(page, name);
}

/** Waits until no installation is being read (the scan line is gone). */
async function waitForScans(page: Page): Promise<void> {
  await page.waitForFunction(async () => {
    const result = await window.ord?.invoke('sources.status', {});
    return result?.ok === true && result.value.every((status) => status.state !== 'scanning');
  });
  await page.waitForSelector('#scan-line[data-state="idle"]', { state: 'attached' });
}

async function expectReplayEnd(page: Page): Promise<void> {
  await waitForPlayback(page, (state) => state.playing);
  await page.keyboard.press('Digit6');
  const end = await waitForPlayback(
    page,
    (state) => !state.playing && state.time >= state.range.end,
  );
  const { counts, maxCombo } = SYNTHETIC_REPLAY_RESULT;
  expect(end.status).toBe('completed');
  expect(end.counts).toEqual({
    count300: counts.n300,
    count100: counts.n100,
    count50: counts.n50,
    countMiss: counts.miss,
  });
  expect(end.maxCombo).toBe(maxCombo);
}

/** Turns the source `source` on or off in the filter panel (opened and closed around it). */
async function toggleSource(page: Page, source: string): Promise<void> {
  await page.click('#filter-button');
  await page.click(`#filter-panel [data-source-chip="${source}"]`);
  await page.click('#filter-button');
  await page.waitForSelector('#filter-panel', { state: 'hidden' });
}

/** How many replays the replays tab lists, and how many of them have no beatmap. */
async function replaysTab(page: Page): Promise<{ count: string | null; unknown: number }> {
  await page.click('[data-tab="replays"]');
  const count = await page.getAttribute('#replay-table', 'data-count');
  const unknown = await page.locator('#replay-table [data-unknown]').count();
  await page.click('[data-tab="beatmaps"]');
  return { count, unknown };
}

/** Selects the set `setId` and plays its (only) difficulty with Auto. */
async function playSet(page: Page, setId: string): Promise<void> {
  await page.click(`#beatmap-sets [data-set-id="${setId}"]`);
  await page.dblclick(`#detail [data-set="${setId}"][data-difficulty]`);
}

async function backToLibrary(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await page.waitForSelector('#beatmap-sets[data-state="ready"] [data-set-id]');
}

describe('local osu! stable, on every platform', () => {
  let launched: LaunchedApp;
  let page: Page;
  let stableRoot: string;
  let before: Record<string, string>;

  beforeAll(async () => {
    launched = await launchApp(
      async ({ tempDir }) => {
        stableRoot = path.join(tempDir, 'osu!');
        await makePlayableStable(stableRoot);
        // A replay whose beatmap is in no source.
        await mkdir(path.join(stableRoot, 'Replays'), { recursive: true });
        await writeFile(
          path.join(stableRoot, 'Replays', 'unmatched.osr'),
          osrFile({ beatmapMd5: 'f'.repeat(32), timestamp: Date.UTC(2026, 4, 1) }),
        );
        before = await snapshotTree(stableRoot);
      },
      () => ({ ORD_STABLE_PATH: stableRoot }),
    );
    page = launched.page;
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  afterAll(async () => {
    await launched?.close();
  });

  it('lists the stable set and the replay without a beatmap, filtered by source', async () => {
    await page.waitForSelector(`[data-set-id="${STABLE_SET}"]`, { timeout: 60_000 });
    await waitForScans(page);
    const count = () => page.getAttribute('#beatmap-sets', 'data-count');
    expect(await count()).toBe('1');
    expect(await replaysTab(page)).toEqual({ count: '2', unknown: 1 });
    await toggleSource(page, 'lazer');
    expect(await count()).toBe('0');
    expect(await page.textContent('#filter-chips')).toContain('Source: lazer');
    expect(await replaysTab(page)).toEqual({ count: '0', unknown: 0 });
    await toggleSource(page, 'stable');
    expect(await count()).toBe('1');
    expect(await replaysTab(page)).toEqual({ count: '2', unknown: 1 });
    await page.click('#filter-chips [data-chip-remove="sources"]');
    expect(await page.isHidden('#filter-chips')).toBe(true);
  });

  it('plays a stable beatmap with Auto and its replay', async () => {
    await playSet(page, STABLE_SET);
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (state) => state.playing && state.time > 1200);
    await backToLibrary(page);
    await page.click(`#detail [data-replay^="stable:"] [data-action="play-replay"]`);
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await expectReplayEnd(page);
    await backToLibrary(page);
  });

  it('left the stable folder as it was', async () => {
    expect(await snapshotTree(stableRoot)).toEqual(before);
    expect(launched.consoleErrors).toEqual([]);
  });
});

describe.skipIf(onWindows)('local osu! stable and lazer (lazer needs a POSIX fake helper)', () => {
  let launched: LaunchedApp;
  let page: Page;
  let stableRoot: string;
  let lazerRoot: string;
  let before: { stable: Record<string, string>; lazer: Record<string, string> };

  beforeAll(async () => {
    let helper = '';
    launched = await launchApp(
      async ({ tempDir }) => {
        stableRoot = path.join(tempDir, 'osu!');
        lazerRoot = path.join(tempDir, 'lazer');
        await makePlayableStable(stableRoot);
        // A slow read, so that the scan line can be seen.
        helper = await makePlayableLazer(lazerRoot, path.join(tempDir, 'helper'), {
          delayMs: { 'lazer.readIndex': 1500 },
          progress: 3,
        });
        before = { stable: await snapshotTree(stableRoot), lazer: await snapshotTree(lazerRoot) };
      },
      () => ({ ORD_STABLE_PATH: stableRoot, ORD_LAZER_PATH: lazerRoot, ORD_HELPER_PATH: helper }),
    );
    page = launched.page;
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  afterAll(async () => {
    await launched?.close();
  });

  it('lists both sources, the shared set once with a faint second label', async () => {
    await page.waitForSelector(`[data-set-id="${LAZER_SET_ID}"]`, { timeout: 60_000 });
    await waitForScans(page);
    const rows = await page.$$eval('.library-set[data-set-id]', (sets) =>
      sets.map((set) => ({
        id: set.getAttribute('data-set-id'),
        sources: [...set.querySelectorAll('.library-set__sources .src')].map(
          (badge) =>
            `${badge.getAttribute('data-source')}${badge.hasAttribute('data-also') ? ' (also)' : ''}${badge.querySelector('svg') ? ' lock' : ''}`,
        ),
      })),
    );
    expect(rows).toEqual(
      expect.arrayContaining([
        { id: STABLE_SET, sources: ['stable lock', 'lazer (also) lock'] },
        { id: LAZER_SET_ID, sources: ['lazer lock'] },
      ]),
    );
    expect(rows).toHaveLength(2);
    await page.click('#filter-button');
    const chips = await page.$$eval('#filter-panel [data-source-chip]', (buttons) =>
      buttons.map((button) => [
        button.getAttribute('data-source-chip'),
        button.querySelector('b')?.textContent,
      ]),
    );
    expect(chips).toEqual([
      ['stable', '1'],
      ['lazer', '2'],
      ['imported', '0'],
    ]);
    await page.click('#filter-button');
    // stable's replay is lazer's too: listed once, under the stable set.
    await page.click('[data-tab="replays"]');
    await page.waitForSelector('#replay-table[data-count="2"]');
    const replays = await page.$$eval('#replay-table [data-replay]', (items) =>
      items.map((item) => item.getAttribute('data-replay')?.split(':')[0]),
    );
    expect(replays.sort()).toEqual(['lazer', 'stable']);
    await page.click('[data-tab="beatmaps"]');
    await shot(page, 'sources-library-1440.png');
    await page.setViewportSize({ width: 1280, height: 720 });
    await shot(page, 'sources-library-1280.png');
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  it('filters by the sources in the filter panel', async () => {
    const count = () => page.getAttribute('#beatmap-sets', 'data-count');
    await page.click('#filter-button');
    const chip = (source: string) => `#filter-panel [data-source-chip="${source}"]`;
    await page.click(chip('stable'));
    expect(await count()).toBe('1');
    expect(await page.getAttribute(chip('stable'), 'aria-pressed')).toBe('true');
    await shot(page, 'sources-chip-stable.png');
    await page.click(chip('imported'));
    expect(await count()).toBe('1');
    await page.click(chip('stable'));
    expect(await count()).toBe('0');
    await page.click(chip('lazer'));
    expect(await count()).toBe('2');
    await page.click(chip('lazer'));
    await page.click(chip('imported'));
    expect(await count()).toBe('2');
    await page.click('#filter-button');
  });

  it('shows the scan line while rescanning, then sums it up', async () => {
    await page.click('#rescan-button');
    await page.waitForSelector('#scan-line[data-state="scanning"]');
    await page.waitForSelector('#scan-text[data-state="scanning"]');
    await page.waitForFunction(() =>
      /Reading lazer database|Copying lazer database/.test(
        document.querySelector('#scan-text')?.textContent ?? '',
      ),
    );
    expect(await page.isDisabled('#rescan-button')).toBe(true);
    await shot(page, 'sources-scanning.png');
    // The scan text gives way in a narrower window; nothing is pushed off the screen.
    await page.setViewportSize({ width: 1280, height: 720 });
    expect(
      await page.evaluate(
        () =>
          (document.querySelector('#play-button')?.getBoundingClientRect().right ?? Infinity) <=
          window.innerWidth,
      ),
    ).toBe(true);
    await shot(page, 'sources-scanning-1280.png');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForSelector(
      '.toast >> text=/Scan finished: stable 1 set, lazer 2 sets, nothing new/',
      {
        timeout: 30_000,
      },
    );
    await waitForScans(page);
    expect(await page.isDisabled('#rescan-button')).toBe(false);
  });

  it('shows the folders in the settings’ osu! folders', async () => {
    await page.click('#settings-button');
    await page.click('[data-category="folders"]');
    await page.waitForSelector('.settings [data-folder="lazer"]');
    const rows = await page.$$eval('.settings [data-folder]', (items) =>
      items.map((item) => [
        item.getAttribute('data-folder'),
        item.querySelector('[data-field="path"]')?.textContent,
      ]),
    );
    expect(rows).toEqual([
      ['stable', stableRoot],
      ['lazer', lazerRoot],
    ]);
    const states = await page.$$eval('.settings [data-folder] [data-status]', (items) =>
      items.map((item) => item.textContent),
    );
    expect(states).toEqual([
      'Detected · 1 beatmap set · 1 replay',
      'Detected · 2 beatmap sets · 2 replays',
    ]);
    expect(await page.textContent('[data-setting="read-only"]')).toContain(
      'Nothing in your osu! folders is ever written, moved or deleted.',
    );
    await waitForStableLayout(page, ['.settings__page']);
    await shot(page, 'sources-folders-settings.png');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings', { state: 'detached' });
  });

  it('plays a lazer beatmap with Auto and its replay', async () => {
    await playSet(page, LAZER_SET_ID);
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (state) => state.playing && state.time > 1200);
    await shot(page, 'sources-lazer-playing.png');
    await backToLibrary(page);
    await page.click(`#detail [data-replay^="lazer:"] [data-action="play-replay"]`);
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await expectReplayEnd(page);
    await backToLibrary(page);
  });

  it('left the osu! folders as they were', async () => {
    expect(await snapshotTree(stableRoot)).toEqual(before.stable);
    expect(await snapshotTree(lazerRoot)).toEqual(before.lazer);
    expect(launched.consoleErrors).toEqual([]);
  });
});

describe('without osu!', () => {
  let launched: LaunchedApp;
  let page: Page;

  beforeAll(async () => {
    launched = await launchApp();
    page = launched.page;
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  afterAll(async () => {
    await launched?.close();
  });

  it('greets with four ways to start, the score link needing the osu! API', async () => {
    await page.waitForSelector('#onboarding');
    const cards = await page.$$eval('[data-card]', (items) =>
      items.map((item) => [item.getAttribute('data-card'), (item as HTMLButtonElement).disabled]),
    );
    expect(cards).toEqual([
      ['files', false],
      ['score-link', false],
      ['locate', false],
      ['use-library', false],
    ]);
    expect(await page.textContent('[data-card="score-link"]')).toContain('Needs osu! API');
    // The welcome mark is the app icon's drawing, loaded and painted from the app's own files.
    const mark = await page.$eval('.onboarding__logo', async (logo) => {
      const url = /url\("?([^")]+)"?\)/.exec(getComputedStyle(logo).backgroundImage)?.[1] ?? '';
      const image = new Image();
      image.src = url;
      await image.decode();
      return { svg: url.includes('svg'), width: image.naturalWidth, height: image.naturalHeight };
    });
    expect(mark).toEqual({ svg: true, width: 256, height: 256 });
    await shot(page, 'sources-onboarding-1440.png');
    await page.setViewportSize({ width: 1280, height: 720 });
    await shot(page, 'sources-onboarding-1280.png');
  });

  it('opens the settings’ osu! folders from the welcome', async () => {
    await page.click('[data-card="locate"]');
    await page.waitForSelector('.settings [data-folder="lazer"]');
    const states = await page.$$eval('.settings [data-folder] [data-status]', (items) =>
      items.map((item) => item.textContent),
    );
    expect(states).toEqual(['Not found', 'Not found']);
    await waitForStableLayout(page, ['.settings__page']);
    await shot(page, 'sources-folders-not-found.png');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings', { state: 'detached' });
    expect(launched.consoleErrors).toEqual([]);
  });
});
