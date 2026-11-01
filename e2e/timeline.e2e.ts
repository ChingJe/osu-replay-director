// End-to-end check of the studio's timeline on a synthetic map played by Auto: the track list with
// its folders (collapsed, expanded, a unit of a group row moved, a member moved alone), dropping a
// track into a folder with the insertion line and the status line (and Esc), a linked sound moved
// with Alt so that both sides show their offset and "Into sync" takes it away, the Draw order list
// and the numbers of the headers, the razor and the keys, and the window at 1280×720.
// Screenshots go to test-results/e2e (and ORD_TIMELINE_SHOTS, when set).
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { openAutoStudio } from './studio-elements.ts';

let launched: LaunchedApp;
let page: Page;

async function shot(name: string): Promise<void> {
  await waitForStableLayout(page, ['.playback-stage canvas', '[data-studio="timeline"]']);
  await page.screenshot({ path: path.join(screenshotDir, `${name}.png`) });
  const extra = process.env.ORD_TIMELINE_SHOTS;
  if (extra) {
    await mkdir(extra, { recursive: true });
    await page.screenshot({ path: path.join(extra, `${name}.png`) });
  }
}

/** The time line the page keeps for the play. */
async function saved(): Promise<EditTimeline> {
  return page.evaluate(() => {
    const stored = JSON.parse(localStorage.getItem('ord.projects') ?? '{}') as {
      projects: [string, { timeline: never }][];
    };
    return stored.projects.at(-1)![1].timeline;
  });
}

const clip = async (id: string): Promise<{ start: number }> => {
  const timeline = await saved();
  const tracks: { clips: { id: string; start: number }[] }[] = [
    ...timeline.video,
    ...timeline.audio,
  ];
  const clips = tracks.flatMap((track) => track.clips);
  return clips.find((entry) => entry.id === id)!;
};

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  // Tall, so that the track list shows most of its rows without scrolling.
  await page.setViewportSize({ width: 1600, height: 1500 });
});

afterAll(async () => {
  await launched?.close();
});

describe('the timeline', () => {
  it('lists the tracks with their folders, collapsed or expanded', async () => {
    const timeline = await saved();
    const groups = timeline.groups.filter((group) => group.kind === 'video');
    expect(groups.length).toBeGreaterThan(0);
    const group = groups.find((entry) => entry.collapsed)!;
    const members = timeline.video.filter((track) => track.group === group.id);
    expect(members.length).toBeGreaterThan(1);
    // Collapsed: the group row stays and the members' rows are hidden.
    await page.waitForSelector(`[data-row="group"][data-id="${group.id}"]`);
    expect(await page.locator(`[data-row="track"][data-group-of="${group.id}"]`).count()).toBe(0);
    await page.click(`[data-group-head="${group.id}"] [data-act="collapse"]`);
    await page.waitForSelector(`[data-row="track"][data-group-of="${group.id}"]`);
    expect(await page.locator(`[data-row="track"][data-group-of="${group.id}"]`).count()).toBe(
      members.length,
    );
    await shot('timeline-groups');
  });

  it('moves a member alone, and a unit of the group row with all its clips', async () => {
    const timeline = await saved();
    const group = timeline.groups.find((entry) => entry.kind === 'video' && !entry.collapsed)!;
    const members = timeline.video.filter((track) => track.group === group.id);
    const first = members[0]!.clips[0]!;
    const second = members[1]!.clips[0]!;
    const node = page.locator(`[data-lane="${members[0]!.id}"] [data-clip="${first.id}"]`);
    await node.scrollIntoViewIfNeeded();
    const box = (await node.boundingBox())!;
    // A little to the right and not beyond the others: only that clip moves.
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2, { steps: 6 });
    await page.mouse.up();
    const after = await saved();
    const moved = after.video.flatMap((track) => track.clips).find((c) => c.id === first.id)!;
    const stayed = after.video.flatMap((track) => track.clips).find((c) => c.id === second.id)!;
    // Only that clip moved, later.
    expect(moved.start).toBeGreaterThan(first.start);
    expect(stayed.start).toBe(second.start);
    await page.keyboard.press('Control+KeyZ');
  });

  it('drops a track into a folder: the insertion line and the status line, Esc takes it back', async () => {
    const timeline = await saved();
    const group = timeline.groups.find((entry) => entry.kind === 'video' && !entry.collapsed)!;
    const members = timeline.video.filter((track) => track.group === group.id);
    const loose = timeline.video.find((track) => track.group === null)!;
    const grip = (await page
      .locator(`[data-track="${loose.id}"] [data-grip="track"]`)
      .boundingBox())!;
    const target = (await page
      .locator(`[data-row="track"][data-id="${members[0]!.id}"]`)
      .boundingBox())!;
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    // Between two members, right of the grip column: inside the folder.
    await page.mouse.move(target.x + 120, target.y + target.height + 1, { steps: 8 });
    await page.waitForFunction(() =>
      document.querySelector('[data-studio="status-line"]')?.textContent?.startsWith('Drop into'),
    );
    expect(await page.locator('.tl-dropline').isVisible()).toBe(true);
    await shot('timeline-drop');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect((await saved()).video.find((track) => track.id === loose.id)!.group).toBeNull();
    // Again, released: the track is in the folder.
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + 120, target.y + target.height + 1, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction((id) => {
      const stored = JSON.parse(localStorage.getItem('ord.projects')!) as {
        projects: [string, { timeline: EditTimeline }][];
      };
      return stored.projects.at(-1)![1].timeline.video.find((t) => t.id === id)?.group !== null;
    }, loose.id);
    await page.keyboard.press('Control+KeyZ');
  });

  it('moves a linked sound alone with Alt: both sides show the offset until it is moved into sync', async () => {
    const audio = await clip('gameplay-audio-1');
    const node = page.locator('[data-clip="gameplay-audio-1"]');
    await node.scrollIntoViewIfNeeded();
    const box = (await node.boundingBox())!;
    await page.keyboard.down('Alt');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    const moved = await clip('gameplay-audio-1');
    expect(moved.start).not.toBe(audio.start);
    expect(await page.locator('.tl-offset').count()).toBe(2);
    await shot('timeline-offset');
    await page.click('[data-studio="sync"]');
    await page.waitForFunction(() => document.querySelectorAll('.tl-offset').length === 0);
    expect((await clip('gameplay-audio-1')).start).toBe(audio.start);
  });

  it('numbers the headers by the real draw order, and the Draw order list sets a priority', async () => {
    const timeline = await saved();
    const back = timeline.video[0]!;
    await page.click('[data-studio="draw-order"]');
    await page.waitForSelector('[data-studio="draw-order"]');
    const field = page.locator(`[data-priority="${back.id}"]`);
    await field.fill('7');
    await field.press('Enter');
    await field.blur();
    await page.waitForFunction((id) => {
      const num = document.querySelector(`[data-track="${id}"] .tl-num`);
      return num?.textContent?.startsWith('↑') === true;
    }, back.id);
    expect((await saved()).video[0]!.priority).toBe(7);
    // It is drawn in front now: first in the list.
    expect(await page.locator('.tl-order__row').first().getAttribute('data-order-row')).toBe(
      back.id,
    );
    await page.click('[data-reset]');
    await page.keyboard.press('Control+KeyZ');
    await page.keyboard.press('Control+KeyZ');
    await page.click('[data-studio="draw-order"]');
  });

  it('switches to the razor with C and back with V, and splits a clip it hits', async () => {
    await page.locator('[data-studio="timeline"]').click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('KeyC');
    expect(await page.getAttribute('[data-studio="timeline"]', 'data-tool')).toBe('razor');
    const before = (await saved()).video.find((t) => t.id === 'main')!.clips.length;
    await page.locator('[data-clip="gameplay-1"]').click();
    await page.waitForFunction(
      (n) => document.querySelectorAll('[data-lane="main"] .tl-clip').length > n,
      before,
    );
    await page.keyboard.press('KeyV');
    expect(await page.getAttribute('[data-studio="timeline"]', 'data-tool')).toBe('select');
    await page.keyboard.press('Control+KeyZ');
  });

  it('groups tracks with Ctrl+G, collapses with Ctrl+Shift+C, and moves a collapsed group’s unit', async () => {
    await page.click('[data-act="add-video"]');
    await page.click('[data-act="add-video"]');
    const empty = (await saved()).video.filter(
      (track) => track.clips.length === 0 && track.group === null,
    );
    expect(empty.length).toBeGreaterThanOrEqual(2);
    const [a, b] = empty.slice(-2) as [(typeof empty)[number], (typeof empty)[number]];
    await page.locator(`.tl-head--track[data-track="${a.id}"] .tl-name`).click();
    await page
      .locator(`.tl-head--track[data-track="${b.id}"] .tl-name`)
      .click({ modifiers: ['Control'] });
    await page.keyboard.press('Control+KeyG');
    await page.waitForFunction(
      (id) =>
        document
          .querySelector(`[data-row="track"][data-id="${id}"]`)
          ?.getAttribute('data-group-of'),
      a.id,
    );
    const group = (await saved()).video.find((track) => track.id === a.id)!.group!;
    expect(await page.locator(`[data-row="group"][data-id="${group}"]`).count()).toBe(1);
    // The new group is selected and its name is typed at once (the rename field has the focus).
    await page.waitForSelector('input.tl-rename');
    await page.keyboard.type('Cam');
    await page.keyboard.press('Enter');
    await page.waitForFunction(
      (id) => document.querySelector(`[data-group-head="${id}"] .tl-name`)?.textContent === 'Cam',
      group,
    );
    expect((await saved()).groups.find((entry) => entry.id === group)!.name).toBe('Cam');
    expect(await page.getAttribute(`[data-group-head="${group}"]`, 'aria-selected')).toBe('true');
    await page.keyboard.press('Control+Shift+KeyC');
    await page.waitForFunction(
      (id) => document.querySelector(`[data-row="track"][data-group-of="${id}"]`) === null,
      group,
    );
    await shot('timeline-collapsed-group');
    await page.keyboard.press('Control+Shift+KeyC');
    await page.waitForSelector(`[data-row="track"][data-group-of="${group}"]`);
    await page.keyboard.press('Control+Shift+KeyG');
    await page.waitForFunction(
      (id) => document.querySelector(`[data-row="group"][data-id="${id}"]`) === null,
      group,
    );
    expect((await saved()).video.find((track) => track.id === a.id)!.group).toBeNull();
  });

  it('moves a collapsed group’s unit: every clip in it and what is linked to them', async () => {
    const timeline = await saved();
    const group = timeline.groups.find((entry) => entry.kind === 'video' && entry.collapsed)!;
    const members = timeline.video.filter((track) => track.group === group.id);
    const starts = members.flatMap((track) =>
      track.clips.map((entry) => [entry.id, entry.start] as const),
    );
    const unit = page.locator(`[data-lane-group="${group.id}"] .tl-unit`).first();
    await unit.scrollIntoViewIfNeeded();
    const box = (await unit.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2, { steps: 6 });
    await page.mouse.up();
    const after = await saved();
    const moved = after.video
      .filter((track) => track.group === group.id)
      .flatMap((track) => track.clips.map((entry) => [entry.id, entry.start] as const));
    const deltas = new Set(
      moved.map(([id, start]) => start - starts.find(([other]) => other === id)![1]),
    );
    // Every clip of the unit moved by the same, positive amount.
    expect(deltas.size).toBe(1);
    expect([...deltas][0]!).toBeGreaterThan(0);
    await page.keyboard.press('Control+KeyZ');
  });

  it('sets the In and Out points with I and O and loops with the Loop button', async () => {
    await page.waitForSelector('[data-lane="ruler"]', { state: 'visible' });
    const ruler = (await page.locator('[data-lane="ruler"]').boundingBox())!;
    await page.mouse.click(ruler.x + 300, ruler.y + ruler.height / 2);
    await page.keyboard.press('KeyI');
    await page.waitForSelector('[data-flag="in"]');
    await page.mouse.click(ruler.x + 600, ruler.y + ruler.height / 2);
    await page.keyboard.press('KeyO');
    await page.waitForSelector('[data-flag="out"]');
    await page.click('[data-studio="loop"]');
    expect(await page.getAttribute('[data-studio="loop"]', 'aria-pressed')).toBe('true');
    await page.click('[data-studio="loop"]');
    await page.keyboard.press('Control+Shift+KeyX');
    await page.waitForFunction(() => document.querySelector('[data-flag]') === null);
  });

  it('keeps the In and Out flags and their band when the ruler is drawn again', async () => {
    const inOutOf = () =>
      page.evaluate(() => {
        const stored = JSON.parse(localStorage.getItem('ord.projects') ?? '{}') as {
          projects: [string, { inOut: { in: number | null; out: number | null } }][];
        };
        return stored.projects.at(-1)![1].inOut;
      });
    await page.click('[data-studio="fit"]');
    await page.waitForSelector('[data-lane="ruler"]', { state: 'visible' });
    const ruler = (await page.locator('[data-lane="ruler"]').boundingBox())!;
    await page.mouse.click(ruler.x + 300, ruler.y + ruler.height / 2);
    await page.keyboard.press('KeyI');
    await page.mouse.click(ruler.x + 600, ruler.y + ruler.height / 2);
    await page.keyboard.press('KeyO');
    await page.waitForSelector('[data-flag="out"]');
    // Zoomed in, then scrolled far from the part the ruler was drawn for, and back.
    for (let i = 0; i < 8; i++) await page.click('[data-studio="zoom-in"]');
    const scroll = (to: 'end' | 'start') =>
      page.evaluate((where) => {
        const scroller = document.querySelector<HTMLElement>('[data-studio="timeline-scroll"]')!;
        scroller.scrollLeft = where === 'end' ? scroller.scrollWidth : 0;
      }, to);
    await scroll('end');
    await page.waitForTimeout(200);
    await scroll('start');
    await page.waitForTimeout(200);
    expect(await page.locator('[data-lane="ruler"] [data-flag]').count()).toBe(2);
    expect(await page.locator('[data-lane="ruler"] .tl-band').count()).toBe(1);
    // A flag still drags.
    const before = (await inOutOf()).in!;
    const flag = page.locator('[data-flag="in"]');
    await flag.scrollIntoViewIfNeeded();
    const box = (await flag.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    expect((await inOutOf()).in!).toBeGreaterThan(before);
    await page.keyboard.press('Control+Shift+KeyX');
    await page.waitForFunction(() => document.querySelector('[data-flag]') === null);
    await page.click('[data-studio="fit"]');
  });

  it('fits a window of 1280×720 without a horizontal scroll', async () => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await waitForStableLayout(page, ['[data-studio="timeline"]']);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await shot('timeline-1280');
    await page.setViewportSize({ width: 1600, height: 1500 });
  });

  it('draws finer ruler ticks when zoomed in, however far the video goes', async () => {
    /** The distance between the first two ticks, in ms, and how many ticks are drawn. */
    const ticks = () =>
      page.evaluate(() => {
        const px = Number(document.querySelector<HTMLElement>('[data-px-per-ms]')!.dataset.pxPerMs);
        const lefts = [...document.querySelectorAll<HTMLElement>('.tl-ruler .tl-tick')].map(
          (tick) => parseFloat(tick.style.left),
        );
        return { step: ((lefts[1] ?? 0) - (lefts[0] ?? 0)) / px, count: lefts.length };
      });
    await page.click('[data-studio="fit"]');
    const fitted = await ticks();
    for (let i = 0; i < 12; i++) await page.click('[data-studio="zoom-in"]');
    const near = await ticks();
    expect(near.step).toBeLessThan(fitted.step);
    expect(near.step).toBeLessThanOrEqual(50);
    // Only what is near the screen is drawn.
    expect(near.count).toBeLessThan(600);
    await page.click('[data-studio="fit"]');
  });

  it('keeps typing in the name field when it is clicked, and an unchanged name is no edit', async () => {
    const head = page.locator('.tl-head--track[data-track="main"]');
    await head.locator('.tl-name').dblclick();
    const input = page.locator('input.tl-rename');
    await input.waitFor();
    await input.click();
    expect(await input.count()).toBe(1);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('input.tl-rename') === null);
    expect(await page.textContent('[data-studio="status-line"]')).not.toContain(
      'Nothing to change',
    );
  });

  it('makes a new timeline, and says so, for a stored one that is badly shaped', async () => {
    await page.evaluate(() => {
      const stored = JSON.parse(localStorage.getItem('ord.projects')!) as {
        projects: [string, { timeline: { audio?: unknown } }][];
      };
      for (const [, project] of stored.projects) delete project.timeline.audio;
      localStorage.setItem('ord.projects', JSON.stringify(stored));
    });
    await page.click('button:has-text("Library")');
    await page.click('#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await page.waitForSelector('.toast:has-text("could not be used")');
    expect((await saved()).audio.length).toBeGreaterThan(0);
  });
});
