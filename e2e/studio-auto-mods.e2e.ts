// End-to-end check of Auto's mods in the studio: the top bar's Mods button opens the picker of the
// library's Auto tab, nothing changes until Apply, Apply loads the play once and fits the time line
// to it as one step, one undo brings the mods, the length and the keys back, and only this project
// changes. A replay's project has no such button. The pictures go to the shots folder.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { timelineEnd } from '@ord/core/edit';
import type { EditTimeline, PlayfieldClip } from '@ord/core/edit';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { savedPrefs, savedProject, savedProjectWhen } from './saved.ts';
import { saveShot } from './shots.ts';
import { openAutoStudio } from './studio-elements.ts';
import { untilValue } from './timing.ts';
import { markAt } from './timeline-parts.ts';

const BUTTON = '[data-player="auto-mods-button"]';
const LABEL = '[data-player="auto-mods"]';
const POP = '[data-player="auto-mods-pop"]';
const VIDEO = `${POP} [data-field="auto-mods-video"]`;

let launched: LaunchedApp;
let page: Page;

/** The `.playback-top` bars made so far: the playback is mounted again for each load. */
const mountsCounter = () =>
  page.evaluate(() => (window as unknown as { __mounts: { count: number } }).__mounts.count);

async function watchMounts(): Promise<void> {
  await page.evaluate(() => {
    const seen = { count: 0 };
    (window as unknown as { __mounts: { count: number } }).__mounts = seen;
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (
            node instanceof HTMLElement &&
            (node.matches('.playback-top') || node.querySelector('.playback-top') !== null)
          ) {
            seen.count++;
          }
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
}

const projectNow = () => savedProject(page);
const autoOf = (saved: { project: Record<string, unknown> }) =>
  saved.project.auto as { mods: { acronym: string; settings?: { speed_change: number } }[] };
const playfieldOf = (timeline: EditTimeline): PlayfieldClip =>
  timeline.video.flatMap((track) => track.clips).find((clip) => clip.kind === 'playfield') as never;

/** `m:ss` of the video line's right side, in seconds. */
function secondsOf(text: string): number {
  const [m, s] = text.split('→').pop()!.trim().replace('Video ', '').split(':').map(Number);
  return m! * 60 + s!;
}

async function openPicker(): Promise<void> {
  await page.click(BUTTON);
  await page.waitForSelector(POP);
}

async function setSpeed(value: number): Promise<void> {
  await page.$eval(
    '[data-field="auto-speed"]',
    (input, wanted) => {
      (input as HTMLInputElement).value = String(wanted);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    value,
  );
}

const focusedDescription = () =>
  page.evaluate(() => {
    const node = document.activeElement as HTMLElement | null;
    return node?.dataset.autoMod ?? node?.dataset.action ?? node?.dataset.field ?? node?.tagName;
  });

describe('Auto’s mods in the studio', () => {
  beforeAll(async () => {
    launched = await launchApp();
    page = launched.page;
    await openAutoStudio(launched);
  }, 180_000);

  afterAll(async () => {
    await launched?.close();
  });

  let before: Awaited<ReturnType<typeof projectNow>>;
  let promised = 0;
  let timelineBefore: string;

  it('has the Mods button in the studio and only the label in the playback view', async () => {
    expect(await page.isVisible(BUTTON)).toBe(true);
    expect(await page.isVisible(LABEL)).toBe(false);
    expect(await page.textContent(`${BUTTON} .val`)).toBe('No mods');
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    expect(await page.isVisible(LABEL)).toBe(true);
    expect(await page.isVisible(BUTTON)).toBe(false);
    // The label cannot be pressed: nothing opens.
    await page.click(LABEL);
    expect(await page.isVisible(POP)).toBe(false);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await page.setViewportSize({ width: 1280, height: 800 });
    await saveShot(page, 'auto-mods-button-1280', { stable: ['.playback-top'] });
    await page.setViewportSize({ width: 1920, height: 1080 });
    await saveShot(page, 'auto-mods-button-1920', { stable: ['.playback-top'] });
    await page.setViewportSize({ width: 1600, height: 900 });
  });

  it('changes nothing while choosing; Cancel, Esc and a click outside close it without a step', async () => {
    // Something to carry along: a key on the playfield clip.
    const start = await projectNow();
    const play = playfieldOf(start.project.timeline);
    for (const at of [2000, 5000]) {
      const refused = await page.evaluate(
        ([id, time]) =>
          window.__ordTestEdit!({
            op: 'keyframe',
            clip: id as string,
            property: 'opacity',
            action: { kind: 'add', at: time as number },
          }),
        [play.id, at],
      );
      expect(refused).toBeNull();
    }
    before = await savedProjectWhen(
      page,
      (saved) => playfieldOf(saved.project.timeline).transform.opacity.keys.length === 2,
    );
    // Marks over the play, to see them keep their beatmap time.
    await markAt(page, play.start + 2000, 'KeyI');
    await markAt(page, play.start + 6000, 'KeyO');
    before = await savedProjectWhen(page, (saved) => saved.project.inOut.out !== null);
    timelineBefore = JSON.stringify(before.project.timeline);
    const undoTip = await page.getAttribute('[data-studio="undo"]', 'data-tip');

    for (const width of [1280, 1920]) {
      await page.setViewportSize({ width, height: width === 1280 ? 800 : 1080 });
      await openPicker();
      await saveShot(page, `auto-mods-picker-open-${width}`, { stable: [POP] });
      await page.click(`${POP} [data-auto-mod="HD"]`);
      await page.click(`${POP} [data-auto-mod="DT"]`);
      await setSpeed(1.3);
      await page.waitForFunction(
        (selector) => document.querySelector(selector)?.textContent?.includes('→'),
        VIDEO,
      );
      await saveShot(page, `auto-mods-picker-chosen-${width}`, { stable: [POP] });
      // Whole in the window, and the button stays reachable.
      const boxes = await page.evaluate(
        ([pop, button]) => ({
          pop: document.querySelector(pop!)!.getBoundingClientRect().toJSON(),
          button: document.querySelector(button!)!.getBoundingClientRect().toJSON(),
          width: window.innerWidth,
          height: window.innerHeight,
        }),
        [POP, BUTTON],
      );
      expect(boxes.pop.left).toBeGreaterThanOrEqual(0);
      expect(boxes.pop.right).toBeLessThanOrEqual(boxes.width);
      expect(boxes.pop.bottom).toBeLessThanOrEqual(boxes.height);
      expect(boxes.button.right).toBeLessThanOrEqual(boxes.width);
      // Cancel, Esc and a press outside: each closes it and nothing is written.
      await page.click(`${POP} [data-action="cancel"]`);
      await page.waitForSelector(POP, { state: 'detached' });
      await openPicker();
      expect(await page.getAttribute(`${POP} [data-auto-mod="HD"]`, 'aria-pressed')).toBe('false');
      await page.click(`${POP} [data-auto-mod="HR"]`);
      await page.keyboard.press('Escape');
      await page.waitForSelector(POP, { state: 'detached' });
      expect(await focusedDescription()).toBe('BUTTON');
      expect(
        await page.evaluate((b) => document.activeElement === document.querySelector(b), BUTTON),
      ).toBe(true);
      await openPicker();
      await page.click(`${POP} [data-auto-mod="FL"]`);
      await page.mouse.click(5, 300);
      await page.waitForSelector(POP, { state: 'detached' });
    }
    await page.setViewportSize({ width: 1600, height: 900 });
    const now = await projectNow();
    expect(JSON.stringify(now.project.timeline)).toBe(timelineBefore);
    expect(autoOf(now).mods).toEqual([]);
    expect(await page.getAttribute('[data-studio="undo"]', 'data-tip')).toBe(undoTip);
    expect(await page.textContent(`${BUTTON} .val`)).toBe('No mods');
  });

  it('disables Apply while the choice is what the project has', async () => {
    await openPicker();
    expect(await page.isDisabled(`${POP} [data-action="apply"]`)).toBe(true);
    await page.click(`${POP} [data-auto-mod="HD"]`);
    expect(await page.isDisabled(`${POP} [data-action="apply"]`)).toBe(false);
    await page.click(`${POP} [data-auto-mod="HD"]`);
    expect(await page.isDisabled(`${POP} [data-action="apply"]`)).toBe(true);
    await page.keyboard.press('Escape');
    await page.waitForSelector(POP, { state: 'detached' });
  });

  it('works with the keyboard alone: Tab order, Enter on Apply', async () => {
    await page.focus(BUTTON);
    await page.keyboard.press('Enter');
    await page.waitForSelector(POP);
    expect(await focusedDescription()).toBe('EZ');
    await page.focus(`${POP} [data-auto-mod="DT"]`);
    await page.keyboard.press('Space');
    // From the last mod: the speed, Cancel, Apply.
    await page.focus(`${POP} [data-auto-mod="FL"]`);
    const order: (string | undefined)[] = [];
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Tab');
      order.push(await focusedDescription());
    }
    expect(order).toEqual(['auto-speed', 'cancel', 'apply']);
    expect(await page.isDisabled(`${POP} [data-action="apply"]`)).toBe(false);
    await page.focus(`${POP} [data-auto-mod="HD"]`);
    await page.keyboard.press('Space');
    promised = secondsOf((await page.textContent(VIDEO)) ?? '');
    await watchMounts();
    await page.focus(`${POP} [data-action="apply"]`);
    await page.keyboard.press('Enter');
    await page.waitForSelector(POP, { state: 'detached' });
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  });

  it('writes the mods once, loads the play once and fits the time line, in one step', async () => {
    const saved = await savedProjectWhen(page, (found) => autoOf(found).mods.length > 0);
    expect(
      autoOf(saved)
        .mods.map((mod) => mod.acronym)
        .sort(),
    ).toEqual(['DT', 'HD']);
    expect(saved.project.timeline.clockRate).toBe(1.5);
    // The marks kept their beatmap time (the play is 1.5 times as fast).
    const rate = saved.project.timeline.clockRate;
    const startNow = playfieldOf(saved.project.timeline).start;
    const startWas = playfieldOf(before.project.timeline).start;
    expect(before.project.inOut.in! - startWas).toBeCloseTo(2000, -2);
    expect((saved.project.inOut.in! - startNow) * rate).toBeCloseTo(
      before.project.inOut.in! - startWas,
      0,
    );
    expect((saved.project.inOut.out! - startNow) * rate).toBeCloseTo(
      before.project.inOut.out! - startWas,
      0,
    );
    // The label shows them.
    await page.waitForFunction(
      (selector) => document.querySelector(selector)?.textContent === '+HDDT 1.50×',
      `${BUTTON} .val`,
    );
    // The length is the one the picker promised, to the second.
    expect(Math.round(timelineEnd(saved.project.timeline) / 1000)).toBe(promised);
    // The playback was loaded again once.
    expect(await mountsCounter()).toBe(1);
    // The key came along: at the same beatmap time, so nearer the clip's start.
    const was = playfieldOf(before.project.timeline);
    const now = playfieldOf(saved.project.timeline);
    expect(now.transform.opacity.keys).toHaveLength(was.transform.opacity.keys.length);
    for (const [index, key] of now.transform.opacity.keys.entries()) {
      expect(key.at).toBeCloseTo(was.transform.opacity.keys[index]!.at / 1.5, 0);
    }
    // Only the project: the settings still have no mods.
    const prefs = await savedPrefs(page);
    expect((prefs.auto as { mods?: unknown[] } | undefined)?.mods ?? []).toEqual([]);
    expect(await page.getAttribute('[data-studio="undo"]', 'data-tip')).toContain('Auto mods');
    await saveShot(page, 'auto-mods-timeline-after', { stable: ['.playback-top'] });
  });

  it('is one undo: the mods, the length, the clips and the keys are as they were; redo does it again', async () => {
    const after = await projectNow();
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Control+KeyZ');
    await savedProjectWhen(page, (found) => autoOf(found).mods.length === 0);
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await page.waitForFunction(
      (selector) => document.querySelector(selector)?.textContent === 'No mods',
      `${BUTTON} .val`,
    );
    const undone = await untilValue(
      projectNow,
      (found) => JSON.stringify(found.project.timeline) === timelineBefore,
      { timeoutMs: 30_000 },
    );
    expect(autoOf(undone).mods).toEqual([]);
    expect(Math.abs(undone.project.inOut.in! - before.project.inOut.in!)).toBeLessThanOrEqual(1);
    expect(Math.abs(undone.project.inOut.out! - before.project.inOut.out!)).toBeLessThanOrEqual(1);
    expect(JSON.stringify(undone.project.timeline)).toBe(timelineBefore);
    await saveShot(page, 'auto-mods-timeline-before', { stable: ['.playback-top'] });
    await page.keyboard.press('Control+Shift+KeyZ');
    await savedProjectWhen(page, (found) => autoOf(found).mods.length > 0);
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    const redone = await untilValue(
      projectNow,
      (found) => JSON.stringify(found.project.timeline) === JSON.stringify(after.project.timeline),
      { timeoutMs: 30_000 },
    );
    expect(
      autoOf(redone)
        .mods.map((mod) => mod.acronym)
        .sort(),
    ).toEqual(['DT', 'HD']);
  });

  it('changes this project only: a copy of it keeps its own mods, and the settings are not touched', async () => {
    // The copy is made first, then the copy's mods are changed.
    await page.keyboard.press('Control+Shift+KeyS');
    await page.waitForSelector('dialog[data-dialog="version-name"]');
    await page.keyboard.type('Second version');
    await page.keyboard.press('Enter');
    await page.waitForSelector('dialog[data-dialog="version-name"]', { state: 'detached' });
    await page.waitForFunction(() =>
      document
        .querySelector('[data-studio="project-name"]')
        ?.textContent?.includes('Second version'),
    );
    await openPicker();
    await page.click(`${POP} [data-auto-mod="FL"]`);
    await page.click(`${POP} [data-action="apply"]`);
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await savedProjectWhen(page, (found) => autoOf(found).mods.some((mod) => mod.acronym === 'FL'));
    await page.evaluate(() => window.__ordTestFlush?.());
    const listed = await invoke(page, 'projects.list', {});
    const mods: string[] = [];
    for (const entry of listed) {
      const stored = await invoke(page, 'projects.get', { id: entry.id });
      if (stored.status !== 'ok') continue;
      const auto = (stored.project as { auto: { mods: { acronym: string }[] } }).auto;
      mods.push(
        auto.mods
          .map((mod) => mod.acronym)
          .sort()
          .join(''),
      );
    }
    expect(listed).toHaveLength(2);
    expect(mods.some((names) => names === 'DTHD')).toBe(true);
    expect(mods.some((names) => names.includes('FL'))).toBe(true);
    const prefs = await savedPrefs(page);
    expect((prefs.auto as { mods?: unknown[] } | undefined)?.mods ?? []).toEqual([]);
  });
});
