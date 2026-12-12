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
import { waitForPlayback } from './player.ts';
import { savedPrefs, savedProject, savedProjectWhen } from './saved.ts';
import { saveShot } from './shots.ts';
import { fakeOnlineAnswers } from './fake-online.ts';
import { openAutoStudio, savedElementClips } from './studio-elements.ts';
import { untilValue } from './timing.ts';
import { markAt, rulerBox, xOfTime } from './timeline-parts.ts';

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

/**
 * Sets long values into the picker (the longest that can come up: a tempo with decimals, a length
 * of over an hour, an AR with two decimals) and measures `root`: the eight mods share one row,
 * every value is on one line inside its box, the speed is on one line, and nothing goes past the
 * picker's box. Answers the problems found, in words.
 */
async function pickerProblems(root: string): Promise<string[]> {
  return page.evaluate((selector) => {
    const picker = document.querySelector(selector)!;
    const set = (setting: string, before: string, after: string) => {
      const value = picker.querySelector(`[data-setting="${setting}"]`)!;
      value.querySelector('.auto-value__before')!.textContent = before;
      let changed = value.querySelector('.auto-value__after');
      if (changed === null) {
        changed = document.createElement('span');
        changed.className = 'auto-value__after';
        value.append(changed);
      }
      changed.textContent = `→ ${after}`;
    };
    set('CS', '10', '10');
    set('AR', '10.33', '11.67');
    set('OD', '10.25', '11.58');
    set('HP', '10', '10');
    set('BPM', '180.5', '270.75');
    set('Length', '1:12:34', '48:22');
    const problems: string[] = [];
    const box = picker.getBoundingClientRect();
    const mods = [...picker.querySelectorAll<HTMLElement>('[data-auto-mod]')];
    if (mods.length !== 8) problems.push(`${mods.length} mods`);
    if (new Set(mods.map((mod) => Math.round(mod.getBoundingClientRect().top))).size !== 1) {
      problems.push('the mods are not in one row');
    }
    for (const mod of mods) {
      if (mod.scrollWidth > mod.clientWidth) problems.push(`mod ${mod.textContent} is cut`);
    }
    for (const value of picker.querySelectorAll<HTMLElement>('.auto-value')) {
      const name = value.dataset.setting;
      const own = value.getBoundingClientRect();
      if (value.scrollWidth > value.clientWidth) problems.push(`${name} is wider than its box`);
      const tops = new Set<number>();
      for (const child of value.children) {
        const rect = child.getBoundingClientRect();
        tops.add(Math.round(rect.top));
        if (rect.right > own.right + 0.5) problems.push(`${name} sticks out of its box`);
      }
      if (tops.size > 1) problems.push(`${name} wraps`);
    }
    const speed = picker.querySelector<HTMLElement>('.auto-speed');
    if (speed !== null) {
      const centres = new Set(
        [...speed.children].map((child) => {
          const rect = child.getBoundingClientRect();
          return Math.round((rect.top + rect.bottom) / 40);
        }),
      );
      if (centres.size > 1) problems.push('the speed wraps');
      for (const child of speed.children) {
        if (child.getBoundingClientRect().right > box.right + 0.5) {
          problems.push('the speed goes past the picker');
        }
      }
    }
    for (const element of picker.querySelectorAll('*')) {
      if (element.getBoundingClientRect().right > box.right + 0.5) {
        problems.push(`${element.className || element.tagName} goes past the picker`);
      }
    }
    return problems;
  }, root);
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
    await fakeOnlineAnswers(launched, {
      boards: { DT: [['Fake DT A', 300]], DTHD: [['Fake DTHD B', 250]] },
    });
    await openAutoStudio(launched);
  }, 180_000);

  afterAll(async () => {
    await launched?.close();
  });

  let before: Awaited<ReturnType<typeof projectNow>>;
  let promised = 0;
  let headBefore = 0;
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
    // A leaderboard that follows the replay's mods.
    const board = (await savedElementClips(page)).find((clip) => clip.type === 'leaderboard')!;
    const refusedBoard = await page.evaluate(
      (id) =>
        window.__ordTestEdit!({
          op: 'setLook',
          clips: [id],
          option: { key: 'modsMode', value: 'replay' },
        }),
      board.id,
    );
    expect(refusedBoard).toBeNull();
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
      expect(await pickerProblems(`${POP} .auto-picker`)).toEqual([]);
      await saveShot(page, `auto-mods-picker-long-${width}`, { stable: [POP] });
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

  it('keeps the studio’s keys away while it is open, and names its parts apart', async () => {
    const snapshot = async () => {
      const found = await projectNow();
      return JSON.stringify([found.project.timeline, found.project.inOut, autoOf(found)]);
    };
    const was = await snapshot();
    const playing = (await waitForPlayback(page, () => true)).playing;
    // The button is named by what it shows; the dialog has a name of its own.
    expect(await page.getAttribute(BUTTON, 'aria-label')).toBeNull();
    await openPicker();
    expect(await page.getAttribute(POP, 'aria-label')).toBe('Auto mods');
    // A click on an empty part keeps the keyboard in the picker: the studio's keys do nothing.
    await page.click(VIDEO);
    for (const key of ['Space', 'Delete', 'KeyI', 'KeyO', 'KeyK']) await page.keyboard.press(key);
    expect(await page.isVisible(POP)).toBe(true);
    expect(await snapshot()).toBe(was);
    expect((await waitForPlayback(page, () => true)).playing).toBe(playing);
    // Tab past Apply leaves it, which closes it; the studio behind has not been touched.
    await page.click(`${POP} [data-auto-mod="HD"]`);
    await page.focus(`${POP} [data-action="apply"]`);
    await page.keyboard.press('Tab');
    await page.waitForSelector(POP, { state: 'detached' });
    expect(await snapshot()).toBe(was);
    // Esc closes it wherever the keyboard is.
    await openPicker();
    await page.click(VIDEO);
    await page.keyboard.press('Escape');
    await page.waitForSelector(POP, { state: 'detached' });
    expect(await snapshot()).toBe(was);
  });

  it('works with the keyboard alone: Tab order, Enter on Apply', async () => {
    // The playhead is somewhere in the play: it is on the same part of it after the load.
    const ruler = await rulerBox(page);
    const here = playfieldOf((await projectNow()).project.timeline);
    await page.mouse.click(await xOfTime(page, here.start + 4000), ruler.y + ruler.height / 2);
    // 4 s into the play's clip: the play's own time is that from where the clip reads.
    const expected = here.inPoint + 4000;
    headBefore = (
      await waitForPlayback(page, (now) => !now.playing && Math.abs(now.time - expected) < 30)
    ).time;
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
    await setSpeed(1.3);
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
    expect(saved.project.timeline.clockRate).toBe(1.3);
    expect(autoOf(saved).mods.find((mod) => mod.acronym === 'DT')?.settings).toEqual({
      speed_change: 1.3,
    });
    // The marks kept their beatmap time (the play is 1.3 times as fast).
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
      (selector) => document.querySelector(selector)?.textContent === '+HDDT 1.30×',
      `${BUTTON} .val`,
    );
    // The playhead is on the same beatmap time (within a frame), though the video is shorter.
    const head = await waitForPlayback(page, (now) => Math.abs(now.time - headBefore) < 30);
    expect(head.playing).toBe(false);
    // The leaderboard that follows the replay's mods is the one of the new mods.
    const board = await waitForPlayback(
      page,
      (now) => (now.leaderboard?.filter ?? '').includes('DT'),
      30_000,
    );
    expect(board.leaderboard?.filter).toContain('DT');
    // The length is the one the picker promised, to the second.
    expect(Math.round(timelineEnd(saved.project.timeline) / 1000)).toBe(promised);
    // The playback was loaded again once.
    expect(await mountsCounter()).toBe(1);
    // The key came along: at the same beatmap time, so nearer the clip's start.
    const was = playfieldOf(before.project.timeline);
    const now = playfieldOf(saved.project.timeline);
    expect(now.transform.opacity.keys).toHaveLength(was.transform.opacity.keys.length);
    for (const [index, key] of now.transform.opacity.keys.entries()) {
      expect(key.at).toBeCloseTo(was.transform.opacity.keys[index]!.at / 1.3, 0);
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
    await waitForPlayback(page, (now) => Math.abs(now.time - headBefore) < 30);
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

  it('keeps the whole top bar in the window with the longest mods, at the narrow sizes', async () => {
    // Back in the studio of this project (the tests before left it open).
    expect(await page.isVisible('.playback[data-studio]')).toBe(true);
    const longest = '+EZNFHDFLHT 0.75×';
    await page.evaluate((text) => {
      document.querySelector(`${'[data-player="auto-mods-button"]'} .val`)!.textContent = text;
    }, longest);
    const wanted = [
      BUTTON,
      '[data-select="player-cursor"]',
      '[data-player="auto-options"]',
      '[data-select="player-skin"]',
      '[aria-label="Settings"]',
    ];
    for (const size of [
      { width: 1280, height: 720 },
      { width: 1536, height: 864 },
    ]) {
      await page.setViewportSize(size);
      await page.waitForSelector(BUTTON);
      await saveShot(page, `auto-mods-bar-${size.width}`, { stable: ['.playback-top'] });
      const bar = await page.locator('.playback-top').evaluate((node) => ({
        over: node.scrollWidth > node.clientWidth + 1,
        width: window.innerWidth,
      }));
      expect(bar.over, `${size.width}: the top bar overflows`).toBe(false);
      for (const selector of wanted) {
        const box = await page.locator(selector).first().boundingBox();
        expect(box, `${size.width}: ${selector} is shown`).not.toBeNull();
        expect(box!.width, `${selector} has width`).toBeGreaterThan(20);
        expect(box!.x + box!.width, `${size.width}: ${selector} is inside`).toBeLessThanOrEqual(
          bar.width,
        );
      }
    }
    await page.setViewportSize({ width: 1600, height: 900 });
  });

  it('keeps its looks and its box with the longest values', async () => {
    // Left over from the tests above: the library, on the one set.
    await page.click('[data-tip="Back to the library"]');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.click('#beatmap-sets [data-set-id]');
    await page.click('#detail [data-md5]');
    await page.click('[data-subtab="auto"]');
    for (const width of [1280, 1920]) {
      await page.setViewportSize({ width, height: width === 1280 ? 800 : 1080 });
      await page.waitForSelector('[data-field="auto-tab"] .auto-picker');
      if ((await page.$('[data-field="auto-speed"]')) === null) {
        await page.click('[data-auto-mod="DT"]');
      }
      await page.waitForSelector('[data-field="auto-speed"]');
      expect(await pickerProblems('[data-field="auto-tab"] .auto-picker')).toEqual([]);
      await saveShot(page, `auto-tab-long-${width}`, { stable: ['#detail'] });
    }
  });
});
