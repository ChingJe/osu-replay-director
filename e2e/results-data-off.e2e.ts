// End-to-end check of the Data section of a results card clip that draws no place on the map: with
// its Top plays turned off the section's controls are disabled (they show the values the clip
// stores, and a tip says why), and the values come back editable with the same values when Top
// plays is turned on again; with two results cards, one with Top plays off, the other's section
// stays usable and an edit of it reaches only that card. The osu! API is answered with made-up data
// (see fake-online.ts), so the card lists the player's best scores while Top plays is on.
import { cardClipsOf, elementClipsOf } from '@ord/core/edit';
import type { SceneClip, TimelineEdit } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeOnlineAnswers, leaderboardAsks } from './fake-online.ts';
import type { FakeFilteredBoards } from './fake-online.ts';
import { waitForInspector } from './inspector.ts';
import { settledBox } from './layout.ts';
import { launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { patchSavedProject, savedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { openStudioWith } from './preview-setup.ts';
import { openAutoStudio, openSyntheticReplayStudio } from './studio-elements.ts';
import { savedWhen, selectClipAndShow } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;

const INSPECTOR = '[data-studio="inspector"]';
const ROW = (key: string): string => `${INSPECTOR} [data-prop="option:${key}"]`;
const ORDER = `${INSPECTOR} [data-segmented="leaderboard-order"] button`;
const SIZE = `${INSPECTOR} [data-segmented="leaderboard-size"] button`;
const MODS = `${INSPECTOR} [data-segmented="leaderboard-mods-mode"] button`;
const VARIANTS = ['hd', 'sd', 'pf'].map((key) => `${INSPECTOR} [data-switch="leaderboard-${key}"]`);
const TOP_PLAYS = `${ROW('topPlays')} [role="switch"]`;
const PLACE = `${INSPECTOR} [data-prop="player:place"] [data-field="player-place"]`;
/** The Data keys a results card stores that these tests set. */
const DATA_KEYS = ['order', 'boardSize', 'modsMode'] as const;

const BEST: readonly (readonly [string, number])[] = [
  ['Fake Song One', 300],
  ['Fake Song Two', 200],
  ['Fake Song Three', 60],
];

/** The records the website lists for the filters the boards test asks for (the mods they were set with). */
const BOARDS: FakeFilteredBoards = {
  DT: [['Fake DT A', 300]],
  HR: [['Fake HR B', 250]],
};

/** The results cards of the saved project, in time order. */
async function resultsCards(): Promise<SceneClip[]> {
  const { timeline } = (await savedProject(page)).project;
  return cardClipsOf(timeline).filter((card) => card.scene === 'results') as SceneClip[];
}

/** The Data keys the card `id` has stored. */
async function dataKeysOf(id: string): Promise<Record<string, unknown>> {
  const card = (await resultsCards()).find((entry) => entry.id === id)!;
  return Object.fromEntries(DATA_KEYS.map((key) => [key, card.options[key]]));
}

/** Selects the results card `id` and waits for its inspector, drawn for it, with the Data section. */
async function showCard(id: string): Promise<void> {
  await selectClipAndShow(page, `[data-clip="${id}"]`);
  await waitForInspector(page, id);
  await page.waitForSelector(ORDER);
}

/** Whether every control of the Data section that is in view is disabled (true), or none is (false); null when mixed. */
async function dataDisabled(): Promise<boolean | null> {
  const states = await page.$$eval([ORDER, SIZE, MODS, ...VARIANTS].join(', '), (nodes) =>
    nodes.map((node) => (node as HTMLButtonElement).disabled),
  );
  expect(states.length).toBeGreaterThan(0);
  return states.every(Boolean) ? true : states.some(Boolean) ? null : false;
}

/** The value (the pressed choice) of a segmented control's buttons. */
function choiceOf(selector: string): Promise<string | null> {
  return page.$$eval(
    selector,
    (nodes) =>
      nodes
        .find((node) => node.getAttribute('aria-checked') === 'true')
        ?.getAttribute('data-value') ?? null,
  );
}

/** Moves the pointer onto the middle of `selector` and reads the tip that shows. */
async function tipOf(selector: string): Promise<string> {
  const box = await settledBox(page.locator(selector));
  await page.mouse.move(box.x - 40, box.y - 40);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  const tip = page.locator('.tooltip.is-open');
  await tip.waitFor({ timeout: 5000 });
  return (await tip.textContent()) ?? '';
}

/** Turns the selected card's Top plays on or off and waits until the card stores it. */
async function setTopPlays(id: string, on: boolean): Promise<void> {
  const state = await page.getAttribute(TOP_PLAYS, 'aria-checked');
  if (state !== String(on)) await page.click(TOP_PLAYS);
  await untilValue(
    async () => (await resultsCards()).find((card) => card.id === id)!.options.topPlays,
    (value) => value === on,
  );
  await waitForInspector(page, id);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  await fakeOnlineAnswers(launched, { topPlays: BEST, boards: BOARDS });
  await openSyntheticReplayStudio(launched);
}, 240_000);

afterAll(async () => {
  await launched?.close();
});

describe('the Data section of a results card that draws no place', () => {
  let first = '';
  let second = '';
  let kept: Record<string, unknown> = {};

  it('is usable while the card lists the best scores, and greyed out with its values when Top plays is off', async () => {
    first = (await resultsCards())[0]!.id;
    await showCard(first);
    expect(await dataDisabled()).toBe(false);
    // Values that are not the defaults, with the mods choice that has the variant switches.
    await page.click(`${ORDER}[data-value="score"]`);
    await page.click(`${SIZE}[data-value="50"]`);
    await page.click(`${MODS}[data-value="replay"]`);
    kept = await untilValue(
      () => dataKeysOf(first),
      (keys) =>
        keys.order === 'score' && keys.boardSize !== undefined && keys.modsMode === 'replay',
    );
    await untilValue(
      () => page.$$eval(VARIANTS[0]!, (nodes) => nodes.length),
      (count) => count === 1,
    );

    await setTopPlays(first, false);
    await untilValue(dataDisabled, (state) => state === true);
    // The card still shows what it stores.
    expect(await choiceOf(ORDER)).toBe('score');
    expect(await choiceOf(SIZE)).toBe('50');
    expect(await choiceOf(MODS)).toBe('replay');
    expect(await dataKeysOf(first)).toEqual(kept);
    const tip = await tipOf(ROW('order'));
    expect(tip).toContain('draws no place on the map');
    expect(tip).toContain('stay with the clip');
    await saveShot(page, 'results-data-off');
  });

  it('comes back editable with the same values when Top plays is turned on again', async () => {
    await setTopPlays(first, true);
    await untilValue(dataDisabled, (state) => state === false);
    expect(await choiceOf(ORDER)).toBe('score');
    expect(await dataKeysOf(first)).toEqual(kept);
    await page.click(`${ORDER}[data-value="pp"]`);
    await untilValue(
      () => dataKeysOf(first),
      (keys) => keys.order === 'pp',
    );
    // Back to the values the next tests expect.
    await page.click(`${ORDER}[data-value="score"]`);
    await untilValue(
      () => dataKeysOf(first),
      (keys) => keys.order === 'score',
    );
  });

  it('greys out the Place row of the card, and keeps what was typed in it', async () => {
    await page.waitForSelector(PLACE);
    expect(await page.isDisabled(PLACE)).toBe(false);
    await page.fill(PLACE, '7');
    await page.locator(PLACE).blur();
    await untilValue(
      async () => (await resultsCards()).find((card) => card.id === first)!.player?.place,
      (place) => place === 7,
    );
    await setTopPlays(first, false);
    await untilValue(
      () => page.isDisabled(PLACE),
      (disabled) => disabled,
    );
    expect(await page.inputValue(PLACE)).toBe('7');
    expect(await tipOf(`${INSPECTOR} [data-prop="player:place"]`)).toContain('draws no place');
    await setTopPlays(first, true);
    await untilValue(
      () => page.isDisabled(PLACE),
      (disabled) => !disabled,
    );
    expect(await page.inputValue(PLACE)).toBe('7');
  });

  it('is judged for each card alone: with two results cards, the other one’s Data stays usable', async () => {
    await page.keyboard.press('Control+KeyK');
    const split = await savedWhen(
      page,
      (timeline) => cardClipsOf(timeline).filter((card) => card.scene === 'results').length === 2,
    );
    [first, second] = cardClipsOf(split)
      .filter((card) => card.scene === 'results')
      .map((card) => card.id) as [string, string];
    await showCard(first);
    await setTopPlays(first, false);
    await untilValue(dataDisabled, (state) => state === true);
    await showCard(second);
    await untilValue(dataDisabled, (state) => state === false);
    const firstBefore = await dataKeysOf(first);
    await page.click(`${ORDER}[data-value="pp"]`);
    await untilValue(
      () => dataKeysOf(second),
      (keys) => keys.order === 'pp',
    );
    expect(await dataKeysOf(first)).toEqual(firstBefore);
    await showCard(first);
    await untilValue(dataDisabled, (state) => state === true);
    expect(await choiceOf(ORDER)).toBe('score');
  });
});

/** Applies `edit` to the open studio as the user's controls do; fails when it is refused. */
async function applyEdit(edit: TimelineEdit): Promise<void> {
  const refused = await page.evaluate((applied) => window.__ordTestEdit!(applied), edit);
  if (refused !== null) throw new Error(`The edit ${edit.op} was refused: ${refused}`);
}

/** Gives the card `id` the custom mods filter `combos` (its own Data, as an edit that reaches only it). */
async function filterCard(id: string, combos: string): Promise<void> {
  for (const option of [
    { key: 'modsMode', value: 'custom' },
    { key: 'modsCombos', value: combos },
  ]) {
    await applyEdit({ op: 'setLook', clips: [id], option });
  }
}

/** How many board marks the clip `id` has on the time line. */
function markCount(id: string): Promise<number> {
  return page.$$eval(`[data-clip="${id}"] .tl-clip__board`, (nodes) => nodes.length);
}

describe('the boards of results cards', () => {
  it('are asked of the website for a card that draws a place, and not for one that does not', async () => {
    const [first, second] = (await resultsCards()).map((card) => card.id) as [string, string];
    await showCard(first);
    await setTopPlays(first, false);
    await showCard(second);
    await setTopPlays(second, true);
    await untilValue(
      () => Promise.all([markCount(first), markCount(second)]),
      ([off, on]) => off === 0 && on === 1,
    );
    const before = (await leaderboardAsks(launched)).length;
    // The card that draws no place gets a board of its own: nothing asks the website for it.
    await filterCard(first, 'DT');
    // The other card's board is asked for after it (one load takes every board that is missing).
    await filterCard(second, 'HR');
    await untilValue(
      async () => (await leaderboardAsks(launched)).slice(before),
      (asked) => asked.includes('HR'),
    );
    const asked = (await leaderboardAsks(launched)).slice(before);
    expect(asked.filter((mods) => mods.includes('DT') || mods.includes('NC'))).toEqual([]);
    // Each card is its own: the first's Data holds what was set, the second's the other.
    expect((await resultsCards()).map((card) => card.options.modsCombos)).toEqual(['DT', 'HR']);

    // The card draws its place again: its board is asked for as usual.
    await showCard(first);
    await setTopPlays(first, true);
    await untilValue(
      async () => (await leaderboardAsks(launched)).slice(before),
      (now) => now.includes('DT'),
    );
    await untilValue(
      () => markCount(first),
      (count) => count === 1,
    );
    expect(await markCount(second)).toBe(1);
  });
});

/**
 * Gives the results cards of the saved project the custom filters `filters` (one for each, in time
 * order) with Top plays on or off as `bestScores` says, opens the play again and returns the
 * filters the website was asked for since.
 */
async function askedAtStart(
  filters: readonly string[],
  bestScores: readonly boolean[],
): Promise<string[]> {
  const before = (await leaderboardAsks(launched)).length;
  // Back to the library, the saved project patched, and the replay played and opened in the studio.
  await page.click('[data-tip="Back to the library"]');
  await page.waitForSelector('#detail [data-replay] [data-action="play-replay"]');
  await patchSavedProject(page, (project) => {
    const cards = cardClipsOf(project.timeline).filter((card) => card.scene === 'results');
    cards.forEach((card, index) => {
      card.options = {
        ...card.options,
        modsMode: 'custom',
        modsCombos: filters[index]!,
        topPlays: bestScores[index]!,
      };
    });
  });
  await page.click('#detail [data-replay] [data-action="play-replay"]');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, (now) => now.playing);
  await page.keyboard.press('Space');
  await waitForPlayback(page, (now) => !now.playing);
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
  // The preview's data is made and the studio has followed the project by now.
  await waitForPreviewData();
  return (await leaderboardAsks(launched)).slice(before);
}

/** Waits until the studio has had time to ask for what its project needs (its timeline is drawn). */
async function waitForPreviewData(): Promise<void> {
  await page.waitForSelector('[data-clip] .tl-clip__label');
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

describe('the boards asked for when a project is opened', () => {
  it('are those of the cards that draw their place, and not of one that draws none', async () => {
    // Two filters the website has not been asked for yet: EZ for the card with no best scores.
    const asked = await askedAtStart(['EZ', 'FL'], [false, true]);
    await untilValue(
      async () => (await leaderboardAsks(launched)).some((mods) => mods.includes('FL')),
      (asking) => asking,
    );
    const now = (await leaderboardAsks(launched)).filter((mods) => /FL|EZ/.test(mods));
    expect(now.some((mods) => mods.includes('FL'))).toBe(true);
    expect(now.filter((mods) => mods.includes('EZ'))).toEqual([]);
    expect(asked).not.toContain('EZ');
  });
});

describe('the boards asked for when an Auto project is opened', () => {
  it('are those of no card: an Auto play has no place on the map', async () => {
    const auto = await launchApp();
    try {
      await fakeOnlineAnswers(auto, { topPlays: BEST, boards: BOARDS });
      await openAutoStudio(auto);
      const autoPage = auto.page;
      const before = (await leaderboardAsks(auto)).length;
      await openStudioWith(
        autoPage,
        false,
        () => undefined,
        (project) => {
          for (const card of cardClipsOf(project.timeline)) {
            card.options = { ...card.options, modsMode: 'custom', modsCombos: 'EZ' };
          }
          // The leaderboard draws its board in any play: the control of what the cards do not ask.
          for (const clip of elementClipsOf(project.timeline)) {
            if (clip.type !== 'leaderboard') continue;
            clip.options = { ...clip.options, modsMode: 'custom', modsCombos: 'FL' };
          }
        },
      );
      await autoPage.waitForSelector('[data-clip] .tl-clip__label');
      await untilValue(
        async () => (await leaderboardAsks(auto)).slice(before).some((mods) => mods.includes('FL')),
        (asked) => asked,
      );
      await autoPage.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      expect(
        (await leaderboardAsks(auto)).slice(before).filter((mods) => mods.includes('EZ')),
      ).toEqual([]);
    } finally {
      await auto.close();
    }
  }, 240_000);
});
