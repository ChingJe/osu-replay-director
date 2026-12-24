// End-to-end check of the plays per month of a player card: one year at a time is shown, the
// newest first, a month of the first of 64 months can be typed (and the card's curve follows),
// the year, its reset and its months stay inside the narrowest inspector, and a card with a month
// of its own leaves another card as it was. A player the website has no month of gets a curve from
// the months typed, from the year of the play on.
import { cardClipsOf } from '@ord/core/edit';
import type { SceneClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_TIMESTAMP } from '../test-support/osr.ts';
import { fakeOnlineAnswers } from './fake-online.ts';
import { waitForInspector } from './inspector.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { savedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { openSyntheticReplayStudio } from './studio-elements.ts';
import { INSPECTOR, setInspectorWidth, undo } from './theme-section.ts';
import { selectClipAndShow } from './timeline-parts.ts';
import { untilValue } from './timing.ts';

let launched: LaunchedApp;
let page: Page;

const ROW = `${INSPECTOR} [data-prop="player:monthly"]`;
const YEAR = `${ROW} [data-studio="player-months-year"]`;
const EARLIER = `${ROW} [data-studio="player-months-earlier"]`;
const LATER = `${ROW} [data-studio="player-months-later"]`;
/** The first year the grid can show: osu!'s own first. */
const FIRST_YEAR = 2007;
const cell = (month: string): string => `${ROW} [data-field="player-monthly-${month}"]`;

async function open(monthly: readonly (readonly [string, number])[]): Promise<void> {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  await fakeOnlineAnswers(launched, { profile: { badges: [], monthly } });
  await openSyntheticReplayStudio(launched);
}

/** The player cards of the saved project, in the order of the time line. */
async function playerCards(): Promise<SceneClip[]> {
  const { timeline } = (await savedProject(page)).project;
  return cardClipsOf(timeline)
    .filter((card): card is SceneClip => card.scene === 'playerCard')
    .sort((a, b) => a.start - b.start);
}

async function showCard(id: string): Promise<void> {
  await selectClipAndShow(page, `[data-clip="${id}"]`);
  await waitForInspector(page);
  await page.waitForSelector('[data-studio="monitor"][data-scene="Player card"]');
  await page.waitForSelector(YEAR);
}

/** The monitor's picture hash once it is exact. */
async function picture(): Promise<string> {
  await page.waitForFunction(() => window.__ordTestPreview?.snapshot().exact === true, undefined, {
    timeout: 30_000,
  });
  return (await page.evaluate(() => window.__ordTestPreview!.snapshot().hash))!;
}

const pictureOtherThan = (before: string): Promise<string> =>
  untilValue(picture, (hash) => hash !== before, { timeoutMs: 30_000 });

const showsYear = (year: number) =>
  page.waitForFunction(
    ([selector, wanted]) => document.querySelector(selector!)?.textContent === wanted,
    [YEAR, String(year)],
  );

/** Turns the grid a year earlier or later, and waits for the year it is then. */
async function turn(button: string, year: number): Promise<void> {
  await page.click(button);
  await showsYear(year);
}

async function type(month: string, count: string): Promise<void> {
  await page.fill(cell(month), count);
  await page.locator(cell(month)).blur();
}

/** What of the row is outside the panel, or cut off by it. */
function outside(): Promise<string[]> {
  return page.$eval(INSPECTOR, (panel) => {
    const left = panel.getBoundingClientRect().left + panel.clientLeft;
    const right = left + panel.clientWidth;
    return [
      ...panel.querySelectorAll('[data-prop="player:monthly"], [data-prop="player:monthly"] *'),
    ]
      .filter((part) => part.getBoundingClientRect().width > 0)
      .filter((part) => {
        const box = part.getBoundingClientRect();
        return box.left < left - 0.5 || box.right > right + 0.5;
      })
      .map((part) => `${part.tagName}.${part.getAttribute('class')}`);
  });
}

describe('the months of a player with 64 of them', () => {
  /** September 2020 to December 2025: the first is the highest. */
  const MONTHS = Array.from({ length: 64 }, (_, index) => {
    const month = 2020 * 12 + 8 + index;
    return [
      `${Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, '0')}`,
      index === 0 ? 900 : 100 + index,
    ] as const;
  });

  beforeAll(() => open(MONTHS), 240_000);
  afterAll(async () => {
    await launched?.close();
  });

  it('are shown a year at a time, and the highest one of the first year can be typed', async () => {
    await showCard((await playerCards())[0]!.id);
    await page.waitForSelector(`${cell('2025-12')}[placeholder="163"]`);
    expect(await page.textContent(YEAR)).toBe('2025');
    expect(await page.locator(`${ROW} [data-studio="player-months"] input`).count()).toBe(12);
    const before = await picture();
    for (const year of [2024, 2023, 2022, 2021, 2020]) await turn(EARLIER, year);
    expect(await page.getAttribute(cell('2020-09'), 'placeholder')).toBe('900');
    expect(await page.getAttribute(cell('2020-08'), 'placeholder')).toBe('—');
    // Turning the grid drew nothing else and wrote nothing.
    expect(await picture()).toBe(before);
    expect((await playerCards())[0]!.player).toBeUndefined();
    await type('2020-09', '40');
    await untilValue(
      async () => (await playerCards())[0]!.player?.monthly,
      (monthly) => monthly?.['2020-09'] === 40,
    );
    await pictureOtherThan(before);
    expect(await page.textContent(YEAR)).toBe('2020');
    await saveShot(page, 'monthly-plays-first-year');
    await undo(page);
    await untilValue(picture, (hash) => hash === before, { timeoutMs: 30_000 });
  });

  it('are inside the narrowest inspector, with the year and the reset', async () => {
    await showCard((await playerCards())[0]!.id);
    // The card is still selected, so the grid is still on the year it was turned to.
    for (const year of [2021, 2022, 2023, 2024, 2025]) await turn(LATER, year);
    await type('2025-03', '123456');
    await untilValue(
      async () => (await playerCards())[0]!.player?.monthly,
      (monthly) => monthly?.['2025-03'] === 123_456,
    );
    await setInspectorWidth(page, 248);
    const reset = page.locator(`${ROW} [data-studio="player-reset-monthly"]`);
    await reset.waitFor({ state: 'visible' });
    for (const part of [YEAR, EARLIER, LATER, cell('2025-12')]) {
      await page.locator(part).waitFor({ state: 'visible' });
    }
    expect(await outside()).toEqual([]);
    // The reset is beside the year, before it, as the year's place does not depend on it.
    const [undoBox, yearBox] = [
      await reset.boundingBox(),
      await page.locator(EARLIER).boundingBox(),
    ];
    expect(undoBox!.x + undoBox!.width).toBeLessThanOrEqual(yearBox!.x + 0.5);
    expect(
      Math.abs(undoBox!.y + undoBox!.height / 2 - yearBox!.y - yearBox!.height / 2),
    ).toBeLessThan(2);
    await saveShot(page, 'monthly-plays-narrow');
    await reset.click();
    await untilValue(
      async () => (await playerCards())[0]!.player,
      (player) => player === undefined,
    );
  });

  it('are typed on one card and stay as they were on another', async () => {
    const card = (await playerCards())[0]!;
    const refused = await page.evaluate(
      ([id, at]) => window.__ordTestEdit!({ op: 'split', clips: [id], at, alone: true }),
      [card.id, card.start + Math.round(card.duration / 2)] as const,
    );
    expect(refused).toBeNull();
    const [first, second] = await untilValue(playerCards, (cards) => cards.length === 2);
    await showCard(second!.id);
    const other = await picture();
    await showCard(first!.id);
    const own = await picture();
    await type('2025-12', '5000');
    await untilValue(
      async () => (await playerCards())[0]!.player?.monthly,
      (monthly) => monthly?.['2025-12'] === 5000,
    );
    await pictureOtherThan(own);
    expect((await playerCards())[1]!.player).toBeUndefined();
    await showCard(second!.id);
    expect(await page.inputValue(cell('2025-12'))).toBe('');
    await untilValue(picture, (hash) => hash === other, { timeoutMs: 30_000 });
    expect(launched.consoleErrors).toEqual([]);
  });

  it('leave the focus on the way back when the keyboard turns them to the first year', async () => {
    await showCard((await playerCards())[0]!.id);
    await page.focus(EARLIER);
    for (let year = Number(await page.textContent(YEAR)) - 1; year >= FIRST_YEAR; year--) {
      await page.keyboard.press('Enter');
      await showsYear(year);
    }
    expect(await page.isDisabled(EARLIER)).toBe(true);
    await page.keyboard.press('Enter');
    await showsYear(FIRST_YEAR + 1);
  });
});

describe('the months of a player the website has none of', () => {
  beforeAll(() => open([]), 240_000);
  afterAll(async () => {
    await launched?.close();
  });

  it('start on the year of the play, and two typed in different years draw a curve', async () => {
    const card = (await playerCards())[0]!;
    await showCard(card.id);
    const year = Number(await page.textContent(YEAR));
    expect(year).toBe(new Date(DEFAULT_TIMESTAMP).getFullYear());
    const none = await picture();
    await type(`${year}-01`, '300');
    await untilValue(
      async () => (await playerCards())[0]!.player?.monthly,
      (monthly) => monthly?.[`${year}-01`] === 300,
    );
    await turn(EARLIER, year - 1);
    await type(`${year - 1}-10`, '200');
    const typed = await untilValue(
      async () => (await playerCards())[0]!.player?.monthly,
      (monthly) => Object.keys(monthly ?? {}).length === 2,
    );
    expect(typed).toEqual({ [`${year - 1}-10`]: 200, [`${year}-01`]: 300 });
    const curve = await pictureOtherThan(none);
    // The months between them count as 0: one of them typed as 0 draws the same picture.
    await type(`${year - 1}-11`, '900');
    await pictureOtherThan(curve);
    await type(`${year - 1}-11`, '0');
    await untilValue(picture, (hash) => hash === curve, { timeoutMs: 30_000 });
    await saveShot(page, 'monthly-plays-typed');
    expect(launched.consoleErrors).toEqual([]);
  });
});
