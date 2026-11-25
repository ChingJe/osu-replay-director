// End-to-end check of the box dragged on the timeline from empty space: it selects the clips it
// touches (not only those it holds whole); Shift adds, Ctrl toggles; a box over nothing clears the
// selection; a click without a drag still puts the playhead there and clears the selection; the
// lanes scroll while the pointer is held at their edge; Esc takes the box back. Screenshots go to
// test-results/e2e.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { settledBox, waitForStableLayout } from './layout.ts';
import { openAutoStudio } from './studio-elements.ts';
import { savedTimeline } from './timeline-parts.ts';
import { saveShot } from './shots.ts';

let launched: LaunchedApp;
let page: Page;

const selected = (): Promise<string[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-clip][aria-selected="true"]')].map(
      (node) => (node as HTMLElement).dataset.clip!,
    ),
  );

async function shot(name: string): Promise<void> {
  await waitForStableLayout(page, ['.playback-stage canvas', '[data-studio="timeline"]']);
  await saveShot(page, name);
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The box of the first match of `selector`, once it has one. The time line rebuilds its lanes and
 * clips on every render, so an element found just before a render can be detached by the time it
 * is measured (`boundingBox` then gives null); measuring again finds the new one.
 */
async function boxOf(selector: string): Promise<Box> {
  let box: Box | null = null;
  await expect
    .poll(async () => (box = await page.locator(selector).first().boundingBox()), {
      timeout: 5_000,
    })
    .not.toBeNull();
  return box!;
}

/** A click on the player card selects its whole link: the card and the Background clip it is linked to. */
const PLAYER_CARD_LINK = ['background-player-card', 'player-card'];
const clipBox = (id: string): Promise<Box> => boxOf(`[data-clip="${id}"]`);
const laneBox = (id: string): Promise<Box> => boxOf(`[data-lane="${id}"]`);

/** Drags a box from `from` to `to` (page px), holding `keys`; leaves the button down when `hold`. */
async function drag(
  from: { x: number; y: number },
  to: { x: number; y: number },
  keys: string[] = [],
  hold = false,
): Promise<void> {
  for (const key of keys) await page.keyboard.down(key);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  if (!hold) {
    await page.mouse.up();
    for (const key of keys) await page.keyboard.up(key);
  }
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForSelector('[data-lane="ruler"]', { state: 'visible' });
});

afterAll(async () => {
  await launched?.close();
});

describe('the box dragged from empty space', () => {
  it('selects the clips it touches, though it holds none whole, and draws a dashed box', async () => {
    const card = await clipBox('player-card');
    const second = await clipBox('beatmap-card');
    const music = await laneBox('card-music');
    const main = await laneBox('cards');
    // From empty space in the music lane under the first card to the middle of the second one.
    await drag(
      { x: card.x + card.width / 2, y: music.y + music.height / 2 },
      { x: second.x + second.width / 2, y: main.y + main.height / 2 },
      [],
      true,
    );
    expect(await page.locator('.tl-marquee').count()).toBe(1);
    await shot('timeline-marquee-drag');
    await page.mouse.up();
    expect(await page.locator('.tl-marquee').count()).toBe(0);
    // The Background lane lies between the music lane and the cards one: its two clips are touched.
    expect((await selected()).sort()).toEqual([
      'background-beatmap-card',
      'background-player-card',
      'beatmap-card',
      'player-card',
    ]);
    await page.setViewportSize({ width: 1280, height: 720 });
    await shot('timeline-marquee-selected-720');
    await page.setViewportSize({ width: 1920, height: 1080 });
    await waitForStableLayout(page, ['[data-studio="timeline"]']);
  });

  it('does not move the playhead', async () => {
    // A card selected on the timeline takes the playhead to it; clear that first.
    await page.keyboard.press('Control+Shift+KeyA');
    await expect.poll(selected).toEqual([]);
    await waitForStableLayout(page, ['[data-studio="timeline"]']);
    const before = await page.locator('[data-studio="playhead"]').boundingBox();
    const card = await clipBox('player-card');
    const music = await laneBox('card-music');
    // A box over empty space: it selects nothing and the playhead stays in time (a click there
    // moves it). The lanes may scroll a little under a box at their edge, which moves the line
    // up or down, not along.
    await drag(
      { x: card.x + 120, y: music.y + music.height / 2 - 2 },
      { x: card.x + 200, y: music.y + music.height / 2 + 2 },
    );
    await expect.poll(selected).toEqual([]);
    const after = await page.locator('[data-studio="playhead"]').boundingBox();
    expect([after!.x, after!.width]).toEqual([before!.x, before!.width]);
  });

  it('adds with Shift: what was selected stays and what the box touches joins it', async () => {
    const first = await clipBox('player-card');
    // In the middle of the card: its start has the Dip to Black over it, a press there selects that.
    await page.mouse.click(first.x + first.width / 2, first.y + first.height / 2);
    expect((await selected()).sort()).toEqual(PLAYER_CARD_LINK);
    // Selecting the card takes the playhead to it, which may scroll and re-render the time line.
    await waitForStableLayout(page, ['[data-studio="timeline"]']);
    const results = await clipBox('results');
    const audio = await laneBox('gameplay-audio');
    const main = await laneBox('cards');
    // From empty space under the results (the play's sound ends where they begin) up into it.
    await drag(
      { x: results.x + 30, y: audio.y + audio.height / 2 },
      { x: results.x + 60, y: main.y + main.height / 2 },
      ['Shift'],
    );
    // Only touching clips of the results are added; the cards of before are still selected.
    const now = await selected();
    expect(now).toContain('results');
    expect(now).toEqual(expect.arrayContaining(['player-card']));
  });

  it('toggles with Ctrl: a selected clip it touches leaves the selection', async () => {
    const results = await clipBox('results');
    const audio = await laneBox('gameplay-audio');
    const main = await laneBox('cards');
    await drag(
      { x: results.x + 30, y: audio.y + audio.height / 2 },
      { x: results.x + 60, y: main.y + main.height / 2 },
      ['Control'],
    );
    const now = await selected();
    expect(now).not.toContain('results');
    expect(now).toContain('player-card');
  });

  it('over the rows of collapsed groups selects the clips of their tracks that it covers in time', async () => {
    await page.keyboard.press('Control+Shift+KeyA');
    await expect.poll(selected).toEqual([]);
    const timeline = await savedTimeline(page);
    const groups = timeline.groups.filter((group) => group.collapsed && group.kind === 'video');
    expect(groups.length).toBeGreaterThanOrEqual(2);
    const expected = groups.flatMap((group) =>
      timeline.video
        .filter((track) => track.group === group.id)
        .flatMap((track) => track.clips.map((clip) => clip.id)),
    );
    // From the empty part of the cards lane (between the beatmap card and the results), down over
    // the rows of the collapsed groups, within the time the groups' clips cover.
    const results = await clipBox('results');
    const cards = await laneBox('cards');
    const spans = await Promise.all(
      groups.map((group) => boxOf(`[data-lane-group="${group.id}"] .tl-gspan`)),
    );
    const span = spans.reduce((low, next) => (next.y > low.y ? next : low));
    const x = span.x + span.width / 2;
    expect(x).toBeLessThan(results.x);
    await drag({ x, y: cards.y + cards.height / 2 }, { x: x + 30, y: span.y + span.height / 2 });
    await page.waitForFunction(
      (n) => document.querySelector('.studio-insp__name')?.textContent === `${n} items`,
      expected.length,
    );
    // The same clips as a click on the rows would pick, none outside the box's time.
    const outside = await clipBox('player-card');
    expect(outside.x).toBeLessThan(x);
    await page.keyboard.press('Control+Shift+KeyA');
  });

  it('over nothing it clears the selection, and a click clears it and puts the playhead there', async () => {
    const music = await laneBox('card-music');
    const x = music.x + music.width - 60;
    await drag(
      { x, y: music.y + music.height / 2 - 2 },
      { x: x - 30, y: music.y + music.height / 2 + 2 },
    );
    expect(await selected()).toEqual([]);
    const card = await clipBox('player-card');
    await page.mouse.click(card.x + card.width / 2, card.y + card.height / 2);
    expect((await selected()).sort()).toEqual(PLAYER_CARD_LINK);
    const before = (await page.locator('[data-studio="playhead"]').boundingBox())!.x;
    await page.mouse.click(x, music.y + music.height / 2);
    expect(await selected()).toEqual([]);
    await page.waitForFunction((old) => {
      const line = document.querySelector('[data-studio="playhead"]')!.getBoundingClientRect();
      return Math.abs(line.x - old) > 20;
    }, before);
  });

  it('Esc takes the box back and leaves the selection as it was', async () => {
    const card = await clipBox('player-card');
    await page.mouse.click(card.x + card.width / 2, card.y + card.height / 2);
    expect((await selected()).sort()).toEqual(PLAYER_CARD_LINK);
    const second = await clipBox('beatmap-card');
    const music = await laneBox('card-music');
    const main = await laneBox('cards');
    await drag(
      { x: second.x + 20, y: music.y + music.height / 2 },
      { x: second.x + 60, y: main.y + main.height / 2 },
      [],
      true,
    );
    expect((await selected()).sort()).toEqual(['background-beatmap-card', 'beatmap-card']);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await page.locator('.tl-marquee').count()).toBe(0);
    expect((await selected()).sort()).toEqual(PLAYER_CARD_LINK);
  });

  it('scrolls the lanes while the pointer is held at their right edge, and selects what comes into the box', async () => {
    for (let i = 0; i < 5; i += 1) await page.click('[data-studio="zoom-in"]');
    const scroller = page.locator('[data-studio="timeline-scroll"]');
    await scroller.evaluate((node) => {
      node.scrollLeft = 0;
    });
    const area = await settledBox(scroller);
    const main = await laneBox('cards');
    const music = await laneBox('card-music');
    const start = { x: area.x + 260, y: music.y + music.height / 2 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(area.x + area.width - 10, main.y + main.height / 2, { steps: 6 });
    await expect.poll(() => scroller.evaluate((node) => node.scrollLeft)).toBeGreaterThan(300);
    await shot('timeline-marquee-scrolling');
    await page.mouse.up();
    // The box grew while it scrolled: it touches the cards and the play, as far as it reached.
    expect((await selected()).length).toBeGreaterThanOrEqual(1);
  });
});
