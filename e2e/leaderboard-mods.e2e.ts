// End-to-end check of the leaderboard's mods filter: the inspector's Data section of the
// leaderboard (Order, Mods: Global, Same as replay, Custom; the NM toggle, "Add combination", the
// chosen combinations with their request counts, the variant switches, the number of website
// requests and the limit of 30), and what the playback then draws: a leaderboard of the records of
// the combinations chosen only, asked for as the filter names them. The website is stood in for
// by made-up answers in the main process (`fakeOnlineAnswers`); the players are fictional.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { fakeOnlineAnswers, leaderboardAsks } from './fake-online.ts';
import type { FakeFilteredBoards } from './fake-online.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { savedProjectWhen } from './saved.ts';
import { saveShot } from './shots.ts';
import { selectElement } from './studio-elements.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticReplayFile } from './synthetic-replay.ts';

let launched: LaunchedApp;
let page: Page;

const OSU_TEXT = syntheticOsuFile('click.wav');

/** The made-up records by the mods they were set with. */
const BOARDS: FakeFilteredBoards = {
  DT: [
    ['Fake DT A', 300],
    ['Fake DT B', 200],
  ],
  NC: [['Fake NC C', 250]],
  DTHD: [
    ['Fake DT A', 320],
    ['Fake HD D', 100],
  ],
  // Asked for only by "same as replay": the replay has no mods.
  NM: [['Fake NM E', 150]],
  HD: [['Fake HD F', 90]],
  // Never asked for.
  HR: [['Fake HR G', 500]],
};

/** The requests of a custom filter with `DT` and the three variants, in the order they are sent. */
const DT_REQUESTS = [
  'DT',
  'DTSD',
  'DTPF',
  'DTHD',
  'DTHDSD',
  'DTHDPF',
  'NC',
  'NCSD',
  'NCPF',
  'NCHD',
  'NCHDSD',
  'NCHDPF',
];

const MODE = '[data-segmented="leaderboard-mods-mode"]';
const ROWS = '[data-studio="inspector"]';

/** The mode button of the Mods control. */
const mode = (value: 'global' | 'replay' | 'custom'): string => `${MODE} [data-value="${value}"]`;

/** Waits until the "Website requests" line says `text` (the panel is drawn on the next frame). */
async function expectRequests(text: string): Promise<void> {
  await page.waitForFunction(
    (expected) =>
      document.querySelector('[data-studio="leaderboard-requests"] b')?.textContent === expected,
    text,
    { timeout: 5000 },
  );
}

/** Picks `mods` in the combination builder (a toggle each) and adds the combination. */
async function addCombination(...mods: string[]): Promise<void> {
  for (const mod of mods) await page.click(`[data-studio="leaderboard-mods"] [data-mod="${mod}"]`);
  await page.click('[data-studio="leaderboard-add"]');
  // The panel is drawn again from the layout: the combination is in the list.
  await page.waitForSelector(`[data-combo="${mods.join('') || 'NM'}"]`);
}

const isPressed = async (selector: string): Promise<boolean> =>
  (await page.getAttribute(selector, 'aria-pressed')) === 'true';

/** The names of the leaderboard's rows but the play's own, as the playback draws them. */
async function drawnPlayers(): Promise<string[]> {
  const state = await waitForPlayback(page, (now) => now.widgets?.leaderboard != null);
  return state.widgets!.leaderboard!.rows.filter((row) => !row.live).map((row) => row.username);
}

/** Leaves the studio and plays the replay again, so that the leaderboard is loaded as the layout says. */
async function reopenPlayback(): Promise<void> {
  await page.click('[data-tip="Back to the library"]');
  await page.waitForSelector('#detail [data-replay] [data-action="play-replay"]');
  await page.click('#detail [data-replay] [data-action="play-replay"]');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, (now) => now.playing);
  await page.keyboard.press('Space');
  await waitForPlayback(page, (now) => !now.playing);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  await fakeOnlineAnswers(launched, { boards: BOARDS });
});

afterAll(async () => {
  await launched?.close();
});

describe('the leaderboard mods filter', () => {
  it('opens the studio on the synthetic replay', async () => {
    const picked = path.join(launched.tempDir, 'picked');
    await mkdir(picked, { recursive: true });
    const set = path.join(picked, 'Synthetic Artist - Synthetic Song.osz');
    const replay = path.join(picked, 'Synthetic Player - Synthetic Song.osr');
    await writeFile(
      set,
      makeZip([
        {
          name: 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu',
          data: OSU_TEXT,
        },
        { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
      ]),
    );
    await writeFile(replay, syntheticReplayFile(OSU_TEXT));
    await answerImportDialog(launched.app, [set, replay]);
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.click('#import-button');
    await page.click('[data-item="import-files"]');
    await page.waitForSelector('#beatmap-sets[data-count="1"]');
    await page.waitForSelector('#detail [data-replay]');
    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (now) => now.playing);
    await page.keyboard.press('Space');
    await waitForPlayback(page, (now) => !now.playing);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
  });

  it('draws the global leaderboard before any filter is chosen', async () => {
    const players = await drawnPlayers();
    expect(players).toHaveLength(6);
    expect(players.every((name) => name.startsWith('Fake Rival'))).toBe(true);
    // The global leaderboard is one request without mods: none of the filtered ones.
    expect(await leaderboardAsks(launched)).toEqual([]);
  });

  it('shows Order and Mods in a Data section, global first', async () => {
    await selectElement(page, 'leaderboard');
    const inspector = page.locator(ROWS);
    expect(await inspector.locator('.studio-sec', { hasText: /^Data$/ }).count()).toBe(1);
    expect(await page.isVisible('[data-segmented="leaderboard-order"]')).toBe(true);
    expect(
      await page.getAttribute(
        '[data-segmented="leaderboard-order"] [data-value="score"]',
        'aria-checked',
      ),
    ).toBe('true');
    expect(await page.getAttribute(mode('global'), 'aria-checked')).toBe('true');
    await expectRequests('1 request');
    // Global has no combinations and no variants; the generic form no longer draws the filter.
    expect(await page.isVisible('[data-studio="leaderboard-mods"]')).toBe(false);
    expect(await page.isVisible('[data-switch="leaderboard-hd"]')).toBe(false);
    expect(await page.isVisible('[data-field="option-modsMode"]')).toBe(false);
    expect(await page.isVisible('[data-field="option-order"]')).toBe(false);
    // Rows stays an option of the style.
    expect(await page.isVisible('[data-field="option-rows"]')).toBe(true);
  });

  it('keeps every row of the section inside the panel', async () => {
    await page.click(mode('custom'));
    await page.waitForSelector('[data-studio="leaderboard-mods"]');
    await addCombination('DT');
    const panel = (await page.locator('[data-studio="inspector"]').boundingBox())!;
    const parts = page.locator(
      '[data-studio="leaderboard-mods"], .studio-combo, .studio-requests, [data-segmented^="leaderboard"], [data-switch^="leaderboard"]',
    );
    expect(await parts.count()).toBeGreaterThan(6);
    for (const box of await parts.evaluateAll((nodes) =>
      nodes.map((node) => {
        const { left, right } = node.getBoundingClientRect();
        return { left, right };
      }),
    )) {
      expect(box.left).toBeGreaterThanOrEqual(panel.x);
      expect(box.right).toBeLessThanOrEqual(panel.x + panel.width);
    }
    await page.click('[data-combo="DT"] [data-studio="leaderboard-remove"]');
    await page.waitForSelector('[data-combo="DT"]', { state: 'detached' });
    await page.click(mode('global'));
    await page.waitForSelector('[data-studio="leaderboard-mods"]', { state: 'detached' });
  });

  it('counts the requests of "same as replay" and shows the three variant switches', async () => {
    await page.click(mode('replay'));
    await page.waitForSelector('[data-switch="leaderboard-hd"]');
    // The replay has no mods: NM, each without and with HD, without, with SD or PF.
    await expectRequests('6 requests');
    for (const key of ['hd', 'sd', 'pf']) {
      expect(await page.getAttribute(`[data-switch="leaderboard-${key}"]`, 'aria-checked')).toBe(
        'true',
      );
    }
    await page.click('[data-switch="leaderboard-hd"]');
    await expectRequests('3 requests');
    await page.click('[data-switch="leaderboard-hd"]');
    await expectRequests('6 requests');
    expect(await page.isVisible('[data-studio="leaderboard-mods"]')).toBe(false);
  });

  it('builds combinations: NM first, any other mod ends NM, NM clears the others', async () => {
    await page.click(mode('custom'));
    await page.waitForSelector('[data-studio="leaderboard-mods"]');
    const toggles = await page
      .locator('[data-studio="leaderboard-mods"] [data-mod]')
      .allTextContents();
    expect(toggles).toEqual(['NM', 'EZ', 'NF', 'HT', 'HR', 'DT', 'FL', 'SO']);
    const nm = '[data-studio="leaderboard-mods"] [data-mod="NM"]';
    const dt = '[data-studio="leaderboard-mods"] [data-mod="DT"]';
    const hr = '[data-studio="leaderboard-mods"] [data-mod="HR"]';
    expect(await isPressed(nm)).toBe(true);
    expect(await page.textContent('[data-studio="leaderboard-picked"]')).toBe('NM');
    await page.click(hr);
    await page.click(dt);
    expect(await isPressed(nm)).toBe(false);
    expect(await page.textContent('[data-studio="leaderboard-picked"]')).toBe('HRDT');
    await page.click(nm);
    expect(await isPressed(hr)).toBe(false);
    expect(await isPressed(dt)).toBe(false);
    expect(await page.textContent('[data-studio="leaderboard-picked"]')).toBe('NM');
    expect(await page.textContent('[data-studio="inspector"] .studio-note')).toContain(
      'No combinations',
    );
    await expectRequests('0 requests');
  });

  it('adds and removes combinations, with the requests each takes', async () => {
    await addCombination();
    await page.waitForSelector('[data-combo="NM"]');
    expect(await page.textContent('[data-combo="NM"] .studio-combo__count')).toBe('6 requests');
    // NM is in the list: it cannot be added twice.
    expect(await page.isDisabled('[data-studio="leaderboard-add"]')).toBe(true);
    expect(await page.getAttribute('[data-studio="leaderboard-add"]', 'data-tip')).toContain(
      'in the list already',
    );
    await addCombination('HR');
    await addCombination('DT');
    await page.waitForSelector('[data-combo="DT"]');
    expect(await page.textContent('[data-combo="DT"] .studio-combo__count')).toBe('12 requests');
    expect(await page.textContent('[data-combo="HR"] .studio-combo__count')).toBe('6 requests');
    await expectRequests('24 requests');
    await page.click('[data-combo="NM"] [data-studio="leaderboard-remove"]');
    await page.waitForSelector('[data-combo="NM"]', { state: 'detached' });
    await expectRequests('18 requests');
    await page.click('[data-combo="HR"] [data-studio="leaderboard-remove"]');
    await page.waitForSelector('[data-combo="HR"]', { state: 'detached' });
    await expectRequests('12 requests');
    const kept = await savedProjectWhen(page, (saved) =>
      saved.project.layout.elements.some(
        (element) => element.id === 'leaderboard' && element.options.modsCombos === 'DT',
      ),
    );
    const board = kept.project.layout.elements.find((element) => element.id === 'leaderboard')!;
    expect(board.options).toMatchObject({
      modsMode: 'custom',
      modsCombos: 'DT',
      modsHd: true,
      modsSd: true,
      modsPf: true,
    });
  });

  it('stops at 30 requests: Add and a switch that would pass it are off, with the reason', async () => {
    await addCombination('HR');
    await addCombination('EZ');
    await addCombination('NF');
    await page.waitForSelector('[data-combo="NF"]');
    // 12 + 6 + 6 + 6.
    await expectRequests('30 requests');
    await page.click('[data-studio="leaderboard-mods"] [data-mod="FL"]');
    expect(await page.isDisabled('[data-studio="leaderboard-add"]')).toBe(true);
    expect(await page.getAttribute('[data-studio="leaderboard-add"]', 'data-tip')).toContain(
      'more than 30',
    );
    // With PF off the combinations take fewer requests; another can be added, and turning PF on
    // again would pass the limit.
    await page.click('[data-switch="leaderboard-pf"]');
    await expectRequests('20 requests');
    await addCombination('FL');
    await addCombination('SO');
    await expectRequests('28 requests');
    expect(await page.isDisabled('[data-switch="leaderboard-pf"]')).toBe(true);
    expect(await page.getAttribute('[data-switch="leaderboard-pf"]', 'aria-checked')).toBe('false');
    // Leaving the list at DT alone.
    for (const combination of ['HR', 'EZ', 'NF', 'FL', 'SO']) {
      await page.click(`[data-combo="${combination}"] [data-studio="leaderboard-remove"]`);
      await page.waitForSelector(`[data-combo="${combination}"]`, { state: 'detached' });
    }
    await page.click('[data-switch="leaderboard-pf"]');
    await expectRequests('12 requests');
  });

  it('keeps the filter when the leaderboard is drawn in another style', async () => {
    await saveShot(page.locator('.studio-insp'), 'leaderboard-mods-inspector');
    await page.click('[data-style="builtin:leaderboard.compact"]');
    await page.waitForSelector('[data-style="builtin:leaderboard.compact"][aria-pressed="true"]');
    expect(await page.getAttribute(mode('custom'), 'aria-checked')).toBe('true');
    await expectRequests('12 requests');
    await page.click('[data-style="builtin:leaderboard.classic"]');
    await page.waitForSelector('[data-style="builtin:leaderboard.classic"][aria-pressed="true"]');
    await expectRequests('12 requests');
  });

  it('draws only the records of the combination chosen, asked for as the filter names them', async () => {
    await reopenPlayback();
    const players = await drawnPlayers();
    // One row per player, by their better record, best first: DT A has two (300 and 320).
    expect(players).toEqual(['Fake DT A', 'Fake NC C', 'Fake DT B', 'Fake HD D']);
    expect(await leaderboardAsks(launched)).toEqual(DT_REQUESTS);
  });

  it('draws the records of the replay’s own combination for "same as replay"', async () => {
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await selectElement(page, 'leaderboard');
    await page.click(mode('replay'));
    await page.waitForSelector('[data-switch="leaderboard-hd"]');
    await savedProjectWhen(page, (saved) =>
      saved.project.layout.elements.some(
        (element) => element.id === 'leaderboard' && element.options.modsMode === 'replay',
      ),
    );
    await reopenPlayback();
    expect(await drawnPlayers()).toEqual(['Fake NM E', 'Fake HD F']);
    expect((await leaderboardAsks(launched)).slice(DT_REQUESTS.length)).toEqual([
      'NM',
      'SD',
      'PF',
      'HD',
      'HDSD',
      'HDPF',
    ]);
  });

  it('logged no console errors', async () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
