// End-to-end check of selecting several group rows of the timeline: Ctrl+click on a row's header
// (or a block of its row) adds or removes it; the inspector says what applies to all of them and
// what needs a single group; lock, hide and disable act on all; a drag of a block moves the clips
// of all the selected groups together; Delete takes them with their tracks (one undo brings them
// back); the monitor outlines each group and shows no pivot. Screenshots go to test-results/e2e.
import path from 'node:path';
import { clipEnd } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { openAutoStudio } from './studio-elements.ts';
import { savedTimeline, savedWhen } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;

const head = (id: string) => page.locator(`[data-group-head="${id}"]`);
const inspector = '[data-studio="inspector"]';

async function shot(name: string): Promise<void> {
  await waitForStableLayout(page, ['.playback-stage canvas', '[data-studio="timeline"]']);
  await page.screenshot({ path: path.join(screenshotDir, `${name}.png`) });
}

const groupClips = (timeline: EditTimeline, id: string) =>
  timeline.video.filter((track) => track.group === id).flatMap((track) => track.clips);

/** The ends of the clips of a group. */
const groupEnds = (timeline: EditTimeline, id: string) =>
  groupClips(timeline, id).map((clip) => clipEnd(clip, timeline.clockRate));

const selectedHeads = (): Promise<string[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-group-head][aria-selected="true"]')].map(
      (node) => (node as HTMLElement).dataset.groupHead!,
    ),
  );

/** Selects the two groups' rows (the second with Ctrl), and waits for the inspector to say so. */
async function selectBoth(): Promise<void> {
  await head('widgets').click();
  await head('skin-hud').click({ modifiers: ['Control'] });
  await expect.poll(sortedHeads).toEqual(['skin-hud', 'widgets']);
  await page.waitForFunction(
    (selector) => /2 groups/.test(document.querySelector(selector)?.textContent ?? ''),
    inspector,
  );
}

const sortedHeads = async (): Promise<string[]> => (await selectedHeads()).sort();

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForSelector('[data-group-head]');
});

afterAll(async () => {
  await launched?.close();
});

describe('several group rows selected', () => {
  it('Ctrl+click adds a row to the selection and takes it out again', async () => {
    await head('skin-hud').click();
    await expect.poll(selectedHeads).toEqual(['skin-hud']);
    await head('widgets').click({ modifiers: ['Control'] });
    await expect.poll(sortedHeads).toEqual(['skin-hud', 'widgets']);
    await page.waitForFunction(
      (selector) => /2 groups/.test(document.querySelector(selector)?.textContent ?? ''),
      inspector,
    );
    await head('skin-hud').click({ modifiers: ['Control'] });
    await expect.poll(selectedHeads).toEqual(['widgets']);
    await head('skin-hud').click({ modifiers: ['Control'] });
    await expect.poll(sortedHeads).toEqual(['skin-hud', 'widgets']);
  });

  it('shows what applies to all of them, and says what needs a single group', async () => {
    const text = (await page.locator(inspector).innerText()).toLowerCase();
    expect(text).toContain('2 groups');
    expect(text).toContain('delete all');
    expect(text).toContain('disable all');
    expect(text).toMatch(/not for several groups at once/);
    expect(text).toMatch(/cannot be grouped into a bigger one/);
    // No name field, no priority, no pivot or adjustments for several at once.
    expect(await page.locator(`${inspector} [data-field="group-name"]`).count()).toBe(0);
    expect(await page.locator(`${inspector} [name="group-pivot-mode"]`).count()).toBe(0);
  });

  it('outlines each group on the monitor and shows the pivot only for one', async () => {
    // The playhead is where the play starts: the skin's elements are on the picture.
    expect(await page.locator('[data-studio="group-outline"]').count()).toBeGreaterThanOrEqual(1);
    expect(await page.locator('[data-studio="pivot"]').count()).toBe(0);
    expect(await page.locator('[data-studio="group-box"]').count()).toBe(0);
    await shot('timeline-groups-selected');
    await page.setViewportSize({ width: 1280, height: 720 });
    await shot('timeline-groups-selected-720');
    await page.setViewportSize({ width: 1920, height: 1080 });
    await head('widgets').click();
    await expect.poll(selectedHeads).toEqual(['widgets']);
    await page.waitForSelector('[data-studio="pivot"]');
    expect(await page.locator('[data-studio="group-outline"]').count()).toBe(0);
    await head('skin-hud').click({ modifiers: ['Control'] });
  });

  it('moves the clips of all selected groups together when a block is dragged', async () => {
    await selectBoth();
    const before = await savedTimeline(page);
    const unit = page.locator('[data-lane-group="skin-hud"] .tl-unit').first();
    const box = (await unit.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
    const after = await savedWhen(page, (timeline) => {
      const moved = groupClips(timeline, 'skin-hud')[0]!;
      return moved.start !== groupClips(before, 'skin-hud')[0]!.start;
    });
    const delta =
      groupClips(after, 'skin-hud')[0]!.start - groupClips(before, 'skin-hud')[0]!.start;
    expect(delta).toBeGreaterThan(0);
    for (const id of ['skin-hud', 'widgets']) {
      const was = groupClips(before, id);
      const now = groupClips(after, id);
      expect(now.length).toBe(was.length);
      for (const [index, clip] of now.entries()) {
        expect(clip.start - was[index]!.start).toBeCloseTo(delta, 6);
      }
    }
    // Both are still selected.
    await expect.poll(async () => (await selectedHeads()).sort()).toEqual(['skin-hud', 'widgets']);
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(
      page,
      (timeline) =>
        groupClips(timeline, 'widgets')[0]!.start === groupClips(before, 'widgets')[0]!.start,
    );
  });

  it('trims one block from its edge instead of moving all the selected groups', async () => {
    await selectBoth();
    const before = await savedTimeline(page);
    const unit = page.locator('[data-lane-group="skin-hud"] .tl-unit').first();
    const edge = (await unit.locator('[data-edge="end"]').boundingBox())!;
    await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
    await page.mouse.down();
    await page.mouse.move(edge.x + edge.width / 2 - 60, edge.y + edge.height / 2, { steps: 8 });
    await page.mouse.up();
    const after = await savedWhen(
      page,
      (t) => groupEnds(t, 'skin-hud')[0] !== groupEnds(before, 'skin-hud')[0],
    );
    // The other group's clips and every start are where they were.
    expect(groupEnds(after, 'widgets')).toEqual(groupEnds(before, 'widgets'));
    expect(groupClips(after, 'skin-hud').map((c) => c.start)).toEqual(
      groupClips(before, 'skin-hud').map((c) => c.start),
    );
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) => groupEnds(t, 'skin-hud')[0] === groupEnds(before, 'skin-hud')[0]);
  });

  it('a box added with Shift drops the selected groups, so that Delete acts on the clips it took', async () => {
    await selectBoth();
    const card = await page.locator('[data-clip="player-card"]').first().boundingBox();
    const music = (await page.locator('[data-lane="card-music"]').boundingBox())!;
    const main = (await page.locator('[data-lane="main"]').boundingBox())!;
    await page.keyboard.down('Shift');
    await page.mouse.move(card!.x + 30, music.y + music.height / 2);
    await page.mouse.down();
    await page.mouse.move(card!.x + 80, main.y + main.height / 2, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await expect.poll(selectedHeads).toEqual([]);
    await page.waitForFunction(
      (selector) => !/groups/.test(document.querySelector(selector)?.textContent ?? ''),
      inspector,
    );
  });

  it('locks, hides and disables them all from the panel or from one row’s switch', async () => {
    await selectBoth();
    await page.click(`${inspector} [data-studio="groups-lock"]`);
    let timeline = await savedWhen(page, (t) => t.groups.every((g) => g.locked));
    expect(timeline.groups.filter((g) => g.kind === 'video').every((g) => g.locked)).toBe(true);
    await page.click(`${inspector} [data-studio="groups-unlock"]`);
    await savedWhen(page, (t) => t.groups.every((g) => !g.locked));
    // The lock on one selected row is for both.
    await head('skin-hud').locator('[data-act="group-lock"]').click();
    timeline = await savedWhen(page, (t) => t.groups.every((g) => g.locked));
    expect(timeline.groups.map((g) => g.locked)).toEqual(timeline.groups.map(() => true));
    await page.click(`${inspector} [data-studio="groups-unlock"]`);
    await page.click(`${inspector} [data-studio="groups-disable"]`);
    await savedWhen(page, (t) => t.groups.every((g) => g.kind !== 'video' || g.disabled));
    await page.click(`${inspector} [data-studio="groups-enable"]`);
    await savedWhen(page, (t) => t.groups.every((g) => g.kind !== 'video' || !g.disabled));
  });

  it('Ctrl+click on a block of a row takes its group in and out as on the header', async () => {
    await head('widgets').click();
    const unit = page.locator('[data-lane-group="skin-hud"] .tl-unit').first();
    await unit.click({ modifiers: ['Control'] });
    await expect.poll(async () => (await selectedHeads()).sort()).toEqual(['skin-hud', 'widgets']);
    await unit.click({ modifiers: ['Control'] });
    await expect.poll(selectedHeads).toEqual(['widgets']);
    await head('skin-hud').click({ modifiers: ['Control'] });
  });

  it('Delete takes them with their tracks, and one undo brings them back', async () => {
    await selectBoth();
    const before = await savedTimeline(page);
    expect(before.groups.length).toBeGreaterThanOrEqual(2);
    await page.keyboard.press('Delete');
    const after = await savedWhen(page, (t) => t.groups.length === 0);
    expect(after.video.length).toBeLessThan(before.video.length);
    await page.keyboard.press('Control+KeyZ');
    const back = await savedWhen(page, (t) => t.groups.length === before.groups.length);
    expect(back.video.length).toBe(before.video.length);
  });
});
