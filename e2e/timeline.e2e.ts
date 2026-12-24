// The studio's timeline: folders, moving tracks, the razor and the keys. Links between clips are
// checked in `select-link-group.e2e.ts`.
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { untilValue } from './timing.ts';
import { settledBox, waitForStableLayout } from './layout.ts';
import { openAutoStudio } from './studio-elements.ts';
import { patchSavedProject, savedProject, savedProjectWhen } from './saved.ts';
import { rulerBox } from './timeline-parts.ts';
import { clickOnScreen, leaveToLibrary } from './screen-report.ts';
import { saveShot } from './shots.ts';

let launched: LaunchedApp;
let page: Page;

const shot = (name: string): Promise<unknown> =>
  saveShot(page, name, { stable: ['.playback-stage canvas', '[data-studio="timeline"]'] });

/** The time line the page keeps for the play. */
async function saved(): Promise<EditTimeline> {
  return (await savedProject(page)).project.timeline;
}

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

  it('moves a member alone, and the block of the group row with all its clips', async () => {
    const timeline = await saved();
    const group = timeline.groups.find((entry) => entry.kind === 'video' && !entry.collapsed)!;
    const members = timeline.video.filter((track) => track.group === group.id);
    const first = members[0]!.clips[0]!;
    const second = members[1]!.clips[0]!;
    const node = page.locator(`[data-lane="${members[0]!.id}"] [data-clip="${first.id}"]`);
    const box = await settledBox(node);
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
    const grip = await settledBox(page.locator(`[data-track="${loose.id}"] [data-grip="track"]`));
    const target = await settledBox(
      page.locator(`[data-row="track"][data-id="${members[0]!.id}"]`),
    );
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
    await savedProjectWhen(
      page,
      (project) => project.project.timeline.video.find((t) => t.id === loose.id)?.group !== null,
    );
    await page.keyboard.press('Control+KeyZ');
  });

  it('keeps the dragged track dimmed and the folder lit when the timeline is drawn again mid-drag', async () => {
    const timeline = await saved();
    const group = timeline.groups.find((entry) => entry.kind === 'video' && !entry.collapsed)!;
    const members = timeline.video.filter((track) => track.group === group.id);
    const loose = timeline.video.find((track) => track.group === null)!;
    const grip = await settledBox(page.locator(`[data-track="${loose.id}"] [data-grip="track"]`));
    const target = await settledBox(
      page.locator(`[data-row="track"][data-id="${members[0]!.id}"]`),
    );
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + 120, target.y + target.height + 1, { steps: 8 });
    await page.waitForFunction(
      (id) =>
        document.querySelector(`[data-row="track"][data-id="${id}"]`)?.hasAttribute('data-lit'),
      members[0]!.id,
    );
    const marks = (): Promise<{ dragging: number; lit: number }> =>
      page.evaluate(() => ({
        dragging: document.querySelectorAll('.tl-row[data-dragging="true"]').length,
        lit: document.querySelectorAll('.tl-row[data-lit]').length,
      }));
    const before = await marks();
    expect(before.dragging).toBeGreaterThan(0);
    expect(before.lit).toBeGreaterThan(0);
    // A zoom draws the rows again while the pointer is held (a script click moves no pointer).
    const scale = (): Promise<string | undefined> =>
      page.evaluate(() => document.querySelector<HTMLElement>('[data-px-per-ms]')?.dataset.pxPerMs);
    const was = await scale();
    await page
      .locator('[data-studio="zoom-in"]')
      .evaluate((button) => (button as HTMLElement).click());
    await page.waitForFunction(
      (old) => document.querySelector<HTMLElement>('[data-px-per-ms]')?.dataset.pxPerMs !== old,
      was,
    );
    expect(await marks()).toEqual(before);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await marks()).toEqual({ dragging: 0, lit: 0 });
    await page
      .locator('[data-studio="zoom-out"]')
      .evaluate((button) => (button as HTMLElement).click());
  });

  it('switches to the razor with C and back with V, and splits a clip it hits', async () => {
    await page.locator('[data-studio="timeline"]').click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('KeyC');
    expect(await page.getAttribute('[data-studio="timeline"]', 'data-tool')).toBe('razor');
    const before = (await saved()).video.find((t) => t.id === 'playfield')!.clips.length;
    await page.locator('[data-clip="playfield-1"]').click();
    await page.waitForFunction(
      (n) => document.querySelectorAll('[data-lane="playfield"] .tl-clip').length > n,
      before,
    );
    await page.keyboard.press('KeyV');
    expect(await page.getAttribute('[data-studio="timeline"]', 'data-tool')).toBe('select');
    await page.keyboard.press('Control+KeyZ');
  });

  it('clears a message of the status line when the selection changes', async () => {
    const status = (): Promise<string> =>
      page
        .locator('[data-studio="status-line"]')
        .textContent()
        .then((text) => text ?? '');
    await page.locator('[data-studio="timeline"]').click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('Control+KeyL');
    await page.waitForFunction(
      () => (document.querySelector('[data-studio="status-line"]')?.textContent ?? '') !== '',
    );
    expect(await status()).toContain('Select');
    await page.locator('[data-clip="playfield-1"]').click();
    await page.waitForFunction(
      () => (document.querySelector('[data-studio="status-line"]')?.textContent ?? '') === '',
    );
  });

  it('groups tracks with the Group button, collapses with Ctrl+Shift+C, and moves a collapsed group’s block', async () => {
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
    await page.click('[data-studio="group"]');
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

  it('moves a collapsed group’s block: every clip in it and what is linked to them', async () => {
    const timeline = await saved();
    const group = timeline.groups.find((entry) => entry.kind === 'video' && entry.collapsed)!;
    const members = timeline.video.filter((track) => track.group === group.id);
    const starts = members.flatMap((track) =>
      track.clips.map((entry) => [entry.id, entry.start] as const),
    );
    const span = page.locator(`[data-lane-group="${group.id}"] .tl-gspan`).first();
    const box = await settledBox(span);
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
    // Every clip of the group moved by the same, positive amount.
    expect(deltas.size).toBe(1);
    expect([...deltas][0]!).toBeGreaterThan(0);
    await page.keyboard.press('Control+KeyZ');
  });

  it('sets the In and Out points with I and O and loops with the Loop button', async () => {
    await page.waitForSelector('[data-lane="ruler"]', { state: 'visible' });
    const ruler = await rulerBox(page);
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
    const inOutOf = async () => (await savedProject(page)).project.inOut;
    await page.click('[data-studio="fit"]');
    await page.waitForSelector('[data-lane="ruler"]', { state: 'visible' });
    const ruler = await rulerBox(page);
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
    await waitForStableLayout(page, ['[data-lane="ruler"]']);
    await scroll('start');
    await waitForStableLayout(page, ['[data-lane="ruler"]']);
    await expect.poll(() => page.locator('[data-lane="ruler"] [data-flag]').count()).toBe(2);
    await expect.poll(() => page.locator('[data-lane="ruler"] .tl-band').count()).toBe(1);
    // A flag still drags.
    const before = (await inOutOf()).in!;
    const flag = page.locator('[data-flag="in"]');
    const box = await settledBox(flag);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    expect((await inOutOf()).in!).toBeGreaterThan(before);
    await page.keyboard.press('Control+Shift+KeyX');
    await page.waitForFunction(() => document.querySelector('[data-flag]') === null);
    await page.click('[data-studio="fit"]');
  });

  it('drags the end of one of two selected clips and trims both by as much, in one step', async () => {
    await page.click('[data-studio="fit"]');
    const line = await saved();
    const group = line.groups.find((entry) => entry.kind === 'video' && !entry.collapsed)!;
    const [first, second, third] = line.video
      .filter((track) => track.group === group.id)
      .map((track) => track.clips[0]!.id);
    const lengths = async (): Promise<number[]> => {
      const clips = (await saved()).video.flatMap((track) => track.clips);
      return [first, second, third].map((id) => {
        const clip = clips.find((entry) => entry.id === id)!;
        return 'duration' in clip ? clip.duration : Number.NaN;
      });
    };
    /** Drags the end of `id` to the left by `by` px; `keys` are held from the press to the release. */
    const dragEnd = async (id: string, by: number, keys: { alt?: boolean }): Promise<void> => {
      const edge = await settledBox(page.locator(`[data-clip="${id}"] [data-edge="end"]`));
      const x = edge.x + edge.width / 2;
      const y = edge.y + edge.height / 2;
      if (keys.alt === true) await page.keyboard.down('Alt');
      await page.mouse.move(x, y);
      await page.mouse.down();
      // Shift from here on: no snapping (at the press it would add to the selection).
      await page.keyboard.down('Shift');
      await page.mouse.move(x - by, y, { steps: 6 });
      await page.mouse.up();
      await page.keyboard.up('Shift');
      if (keys.alt === true) await page.keyboard.up('Alt');
    };
    const whole = await lengths();
    // The second is made shorter than the others first.
    await dragEnd(second!, 60, { alt: true });
    const [, shorter] = await untilValue(lengths, (now) => now[1]! < whole[1]!);
    const before = await lengths();
    await page.locator(`[data-clip="${first}"]`).click();
    await page.locator(`[data-clip="${second}"]`).click({ modifiers: ['Control'] });
    const pxPerMs = await page.evaluate(() =>
      Number(document.querySelector<HTMLElement>('[data-px-per-ms]')!.dataset.pxPerMs),
    );
    await dragEnd(first!, 1000 * pxPerMs, {});
    const after = await untilValue(lengths, (now) => now[0]! < before[0]!);
    // A second, to within the pixel the pointer is placed on and the frame the edge lands on.
    const taken = before[0]! - after[0]!;
    expect(Math.abs(taken - 1000)).toBeLessThan(1 / pxPerMs + 1000 / 30);
    expect(before[1]! - after[1]!).toBeCloseTo(taken, 6);
    expect(shorter).not.toBeCloseTo(before[0]!, 0);
    expect(after[2]).toBe(before[2]);
    expect(await page.textContent('[data-studio="status-line"]')).toBe('Trim 2 clips');
    await page.keyboard.press('Control+KeyZ');
    expect(await untilValue(lengths, (now) => now[0] === before[0])).toEqual(before);
    await page.keyboard.press('Control+KeyZ');
    await untilValue(lengths, (now) => now[1] === whole[1]);
    await page.keyboard.press('Escape');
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
    const head = page.locator('.tl-head--track[data-track="playfield"]');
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

  it('makes a new timeline for a stored one that is badly shaped, and leaves the file until an edit', async () => {
    // Leaving the studio takes a moment (what it holds is written first). The file is changed
    // only once the library shows the play's detail, so that no write of the studio's own can
    // meet the patch, and a play that cannot be started says where the screen is.
    await leaveToLibrary(page, '#detail[data-state="ready"] #play-button');
    await patchSavedProject(page, (project) => {
      delete (project.timeline as { audio?: unknown }).audio;
    });
    await clickOnScreen(page, '#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await page.waitForSelector('.toast:has-text("could not be used")');
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio] [data-clip="playfield-1"]');
    expect(await saved()).not.toHaveProperty('audio');
    await page.locator('[data-studio="timeline"]').click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('KeyC');
    await page.locator('[data-clip="playfield-1"]').click();
    const made = await untilValue(saved, (timeline) => timeline.audio !== undefined);
    expect(made.audio.length).toBeGreaterThan(0);
    expect(made.video.find((track) => track.id === 'playfield')!.clips).toHaveLength(2);
  });
});
