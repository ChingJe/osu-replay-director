// End-to-end check of the natural cursor's options in the player: the panel
// opens from "Auto options", a preset or a slider regenerates the play (read
// through the test build's hook, `window.__ordTest`), the regenerated play is
// still all 300s, the choice is remembered, and on narrow windows the panel
// comes up from the bottom. A long synthetic map measures how long a change
// takes to play and whether the player keeps drawing meanwhile.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { answerImportDialog, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { playbackSnapshot, waitForPlayback } from './player.ts';
import type { PlaybackSnapshot } from './player.ts';
import {
  SYNTHETIC_MAX_COMBO,
  SYNTHETIC_OBJECT_COUNT,
  clickTrackWav,
  syntheticOsuFile,
} from './synthetic-map.ts';
import { savedPrefs } from './saved.ts';
import { saveShot } from './shots.ts';
import { quietFor, spacedBy } from './timing.ts';

const SHORT = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';
const LONG = 'Synthetic Artist - Synthetic Song (Test Mapper) [Marathon].osu';

/**
 * About 37 minutes of jumps, streams, sliders and waits (6,000 objects),
 * without audio (it plays silently): for timing a change of the options.
 */
function marathonOsuFile(): string {
  const hitObjects: string[] = [];
  let time = 1000;
  for (let k = 0; hitObjects.length < 6000; k++) {
    const x = 60 + ((k * 137) % 390);
    const y = 60 + ((k * 89) % 260);
    switch (k % 5) {
      case 0:
        // A stream of eight.
        for (let j = 0; j < 8; j++) hitObjects.push(`${x + j * 6},${y},${time + j * 110},1,0`);
        time += 8 * 110 + 200;
        break;
      case 1:
        hitObjects.push(`${x},${y},${time},2,0,L|${x + 120}:${y + 40},1,126`);
        time += 1100;
        break;
      case 2:
        // A wait.
        hitObjects.push(`${x},${y},${time},1,0`);
        time += 1500;
        break;
      default:
        // Jumps across the playfield.
        hitObjects.push(`${x},${y},${time},1,0`, `${450 - x / 2},${330 - y / 2},${time + 200},1,0`);
        time += 400;
    }
  }
  return osuFile({
    general: { AudioFilename: 'missing.wav', AudioLeadIn: 0, Mode: 0, StackLeniency: undefined },
    metadata: {
      Title: 'Synthetic Song',
      Artist: 'Synthetic Artist',
      Creator: 'Test Mapper',
      Version: 'Marathon',
    },
    difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 8 },
    timingPoints: ['0,500,4,1,0,70,1,0'],
    hitObjects,
  });
}

/**
 * The pauses between the quick changes of a slider, ms. Deliberate: some changes fall inside the
 * settling time of the previous one, some while a play is being worked out.
 */
const CHANGE_GAPS_MS = [40, 120, 220, 60, 300, 90, 30];
/** The step of the loop that watches for no new play (a longer time is only safer). */
const QUIET_STEP_MS = 250;

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1280, height: 720 });
  // The long map plays without its audio file, which the app warns of.
  launched.ignoreConsole = (message) => /missing\.wav/i.test(message.text());
});

afterAll(async () => {
  await launched?.close();
});

/** Plays `filename` with Auto from the library and waits until it runs. */
async function play(filename: string): Promise<void> {
  await page.click(`[data-difficulty="${filename}"]`);
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, (state) => state.playing);
}

/** Waits until Auto has been generated `count` times in this playback. */
function generated(count: number, timeout = 30_000): Promise<PlaybackSnapshot> {
  return waitForPlayback(page, (state) => (state.autoGenerations?.count ?? 0) >= count, timeout);
}

async function pickPreset(id: string): Promise<void> {
  await page.click('[data-select="natural-preset"] .select__btn');
  await page.click(`[data-select="natural-preset"] [role="option"][data-value="${id}"]`);
}

async function backToLibrary(): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Escape');
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
}

describe("The natural cursor's options", () => {
  it('imports a set with a short and a long synthetic difficulty', async () => {
    const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Synthetic Song.osz');
    await mkdir(path.dirname(archive), { recursive: true });
    await writeFile(
      archive,
      makeZip([
        { name: SHORT, data: syntheticOsuFile('click.wav') },
        { name: LONG, data: marathonOsuFile(), deflate: true },
        { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
      ]),
    );
    await answerImportDialog(launched.app, [archive]);
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.click('#import-button');
    await page.click('[data-item="import-files"]');
    await page.waitForSelector('#beatmap-sets[data-count="1"]');
    // The keys moved into the player's panel.
    expect(await page.$('[data-select="keys"]')).toBeNull();
  });

  it('opens the panel from "Auto options" beside the picture', async () => {
    await play(SHORT);
    const host = page.locator('.natural-panel-host');
    expect(await host.getAttribute('data-open')).toBeNull();
    await page.click('[data-player="auto-options"]');
    await page.waitForSelector('.natural-panel-host[data-open]');
    await waitForStableLayout(page, ['.natural-panel-host', '.playback-view']);
    expect(await page.getAttribute('[data-player="auto-options"]', 'aria-expanded')).toBe('true');
    // At the right, below the top bar; the picture keeps its own area.
    const boxes = await page.evaluate(() => {
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      return {
        panel: box('.natural-panel-host').toJSON(),
        view: box('.playback-view').toJSON(),
      };
    });
    expect(boxes.panel.right).toBeCloseTo(1280, 0);
    expect(boxes.view.right).toBeLessThanOrEqual(boxes.panel.left + 0.5);
    expect(await page.textContent('[data-select="natural-preset"] .val')).toBe(
      'Conservative (default)',
    );
    // The choice of a feel is called "Cursor feel" on the heading and on the control.
    expect(await page.textContent('.natural-panel h3.section-label')).toBe('Cursor feel');
    expect(
      await page.getAttribute('[data-select="natural-preset"] .select__btn', 'aria-label'),
    ).toBe('Cursor feel');
    await saveShot(page, 'auto-options-panel');
    // The advanced options, folded away at first.
    expect(await page.isVisible('[data-option="leanTime"]')).toBe(false);
    await page.click('[data-natural="advanced"] summary');
    await page.evaluate(() =>
      document.querySelector('[data-natural="advanced"]')?.scrollIntoView({ block: 'start' }),
    );
    expect(await page.isVisible('[data-option="leanTime"]')).toBe(true);
    await saveShot(page, 'auto-options-advanced');
    await page.click('[data-natural="advanced"] summary');
    await page.evaluate(() => document.querySelector('.natural-panel__body')?.scrollTo(0, 0));
  });

  it('regenerates the play when the preset or an option changes', async () => {
    await pickPreset('loose');
    const loose = await generated(1);
    expect(loose.autoGenerations?.checksum).not.toBe(0);
    expect(await page.textContent('.natural-panel__state')).not.toMatch(/Custom/);

    // A slider: the preset reads as changed, with a reset.
    await page.locator('[data-option="waitActivity"]').fill('900');
    const arcs = await generated(2);
    expect(arcs.autoGenerations?.checksum).not.toBe(loose.autoGenerations?.checksum);
    expect(await page.textContent('.natural-panel__state')).toBe('Custom (changed from Loose)');
    expect(await page.textContent('[data-select="natural-preset"] .val')).toBe('Custom');
    await page.click('[data-natural="preset-reset"]');
    const reset = await generated(3);
    expect(reset.autoGenerations?.checksum).toBe(loose.autoGenerations?.checksum);
    expect(await page.isHidden('[data-natural="preset-reset"]')).toBe(true);

    // The key style and the seed regenerate it too.
    await page.click('[data-segmented="natural-keys"] [data-value="alternate"]');
    await generated(4);
    await page.fill('[data-natural="seed"]', '42');
    await page.press('[data-natural="seed"]', 'Enter');
    const seeded = await generated(5);
    expect(seeded.autoGenerations?.checksum).not.toBe(loose.autoGenerations?.checksum);
  });

  it('plays the regenerated Auto from the start, every object a 300', async () => {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    // Back 5 s twice reaches the start; key 6 is 2x.
    await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('Digit6');
    const start = await waitForPlayback(page, (state) => state.speed === 2);
    if (!start.playing) await page.keyboard.press('Space');
    const end = await waitForPlayback(
      page,
      (state) => !state.playing && state.time >= state.range.end,
    );
    expect(end.counts).toEqual({
      count300: SYNTHETIC_OBJECT_COUNT,
      count100: 0,
      count50: 0,
      countMiss: 0,
    });
    expect(end.maxCombo).toBe(SYNTHETIC_MAX_COMBO);
  });

  it('remembers the choice for the next playback', async () => {
    await backToLibrary();
    await play(SHORT);
    await page.click('[data-player="auto-options"]');
    await page.waitForSelector('.natural-panel-host[data-open]');
    expect(await page.textContent('[data-select="natural-preset"] .val')).toBe('Loose');
    expect(
      await page.getAttribute(
        '[data-segmented="natural-keys"] [aria-checked="true"]',
        'data-value',
      ),
    ).toBe('alternate');
    expect(await page.inputValue('[data-natural="seed"]')).toBe('42');
  });

  it('has no options for the other cursors', async () => {
    await page.click('[data-select="player-cursor"] .select__btn');
    await page.click('[data-select="player-cursor"] [role="option"][data-value="lazer"]');
    await generated(1);
    expect(await page.isHidden('[data-player="auto-options"]')).toBe(true);
    expect(await page.getAttribute('.natural-panel-host', 'data-open')).toBeNull();
    await page.click('[data-select="player-cursor"] .select__btn');
    await page.click('[data-select="player-cursor"] [role="option"][data-value="natural"]');
    await generated(2);
    expect(await page.isVisible('[data-player="auto-options"]')).toBe(true);
  });

  it('keeps a paused play paused, at the same time, when it regenerates', async () => {
    // From the start at 1x (key 4), half a second in.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Digit4');
    await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('Shift+ArrowLeft');
    if (!(await playbackSnapshot(page))?.playing) await page.keyboard.press('Space');
    await waitForPlayback(page, (state) => state.playing && state.time > 500);
    await page.keyboard.press('Space');
    const paused = await waitForPlayback(page, (state) => !state.playing);
    // Opening the panel takes the keyboard into it.
    await page.click('[data-player="auto-options"]');
    await page.waitForSelector('.natural-panel-host[data-open]');
    expect(await page.evaluate(() => !!document.activeElement?.closest('.natural-panel'))).toBe(
      true,
    );
    const count = paused.autoGenerations?.count ?? 0;
    await page.locator('[data-option="waitActivity"]').fill('700');
    const after = await generated(count + 1);
    expect(after.playing).toBe(false);
    expect(after.time).toBeCloseTo(paused.time, 3);
  });

  it('keeps a running play running, from where it was, when it regenerates', async () => {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Space');
    const running = await waitForPlayback(page, (state) => state.playing);
    const count = running.autoGenerations?.count ?? 0;
    await page.locator('[data-option="waitActivity"]').fill('300');
    const after = await generated(count + 1);
    expect(after.playing).toBe(true);
    // On from the time it had, not back to the start.
    expect(after.time).toBeGreaterThanOrEqual(running.time);
    expect(after.time).toBeLessThan(running.time + 5000);
  });

  it("keeps the panel's keys from the player, passes on the others, and closes on Esc", async () => {
    // Paused, so that the time only moves if a key reaches the player.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Space');
    const paused = await waitForPlayback(page, (state) => !state.playing);
    const count = paused.autoGenerations?.count ?? 0;
    const slider = page.locator('[data-option="waitActivity"]');
    await slider.focus();
    const value = Number(await slider.inputValue());
    await page.keyboard.press('ArrowRight');
    // The slider moved; the player did not seek.
    expect(Number(await slider.inputValue())).toBe(value + 1);
    const after = await generated(count + 1);
    expect(after.playing).toBe(false);
    expect(after.time).toBeCloseTo(paused.time, 3);
    // A slider has no use for Space: it plays and pauses, the focus staying on the slider.
    await page.keyboard.press('Space');
    await waitForPlayback(page, (state) => state.playing, 20_000);
    await page.keyboard.press('Space');
    await waitForPlayback(page, (state) => !state.playing, 20_000);
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-option'))).toBe(
      'waitActivity',
    );
    expect(Number(await slider.inputValue())).toBe(value + 1);
    // Esc in the preset menu closes the menu alone.
    await page.click('[data-select="natural-preset"] .select__btn');
    await page.waitForSelector('[data-select="natural-preset"] [role="option"]', {
      state: 'visible',
    });
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-select="natural-preset"] [role="option"]', {
      state: 'hidden',
    });
    expect(await page.getAttribute('.natural-panel-host', 'data-open')).not.toBeNull();
    // Esc in the panel closes it, still in the player, back on its button.
    await slider.focus();
    await page.keyboard.press('Escape');
    await page.waitForSelector('.natural-panel-host:not([data-open])', { state: 'attached' });
    expect(await page.$('.playback')).not.toBeNull();
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-player'))).toBe(
      'auto-options',
    );
    expect(await page.getAttribute('[data-player="auto-options"]', 'aria-expanded')).toBe('false');
  });

  it('plays only the latest of quick changes', async () => {
    await page.click('[data-player="auto-options"]');
    await page.waitForSelector('.natural-panel-host[data-open]');
    const slider = page.locator('[data-option="departureSpread"]');
    const first = (await playbackSnapshot(page))?.autoGenerations?.count ?? 0;
    const values = ['100', '250', '400', '550', '650', '800', '950'];
    for (const [k, value] of values.entries()) {
      await slider.fill(value);
      // Some changes inside the settling time, some while one is being worked out.
      await spacedBy(CHANGE_GAPS_MS[k]!);
    }
    // Settled: no new play for 2 s (on a slow machine a run may end after
    // the last change, so the status alone is not enough to wait on).
    let last = (await playbackSnapshot(page))!.autoGenerations!;
    for (let quiet = 0; quiet < 2000; quiet += QUIET_STEP_MS) {
      await quietFor(QUIET_STEP_MS);
      const now = (await playbackSnapshot(page))!.autoGenerations!;
      if (now.count !== last.count) quiet = -QUIET_STEP_MS;
      last = now;
    }
    expect(await page.textContent('.natural-panel__status')).toMatch(/^Updated/);
    expect(last.count - first).toBeLessThan(values.length);
    // The same choice made again, by way of another one, plays the same.
    await slider.fill('949');
    await generated(last.count + 1);
    await slider.fill('950');
    const again = await generated(last.count + 2);
    expect(again.autoGenerations?.checksum).toBe(last.checksum);
    // A play of the first value of the series would differ.
    await slider.fill('100');
    const other = await generated(last.count + 3);
    expect(other.autoGenerations?.checksum).not.toBe(last.checksum);
  });

  it('marks the sliders with their values and the button with its panel', async () => {
    const info = await page.evaluate(() => {
      const inputs = [
        ...document.querySelectorAll<HTMLInputElement>('.natural-panel input[type="range"]'),
      ];
      const button = document.querySelector('[data-player="auto-options"]')!;
      return {
        sliders: inputs.length,
        valueTexts: inputs.filter((input) => input.getAttribute('aria-valuetext')).length,
        controls: button.getAttribute('aria-controls'),
        panelId: document.querySelector('.natural-panel')?.id,
        cap: document.querySelector('[data-option="progressCap"]')?.getAttribute('aria-valuetext'),
      };
    });
    expect(info.sliders).toBeGreaterThan(10);
    expect(info.valueTexts).toBe(info.sliders);
    expect(info.controls).toBe(info.panelId);
    expect(info.cap).toBe('60%');
    await page.click('.natural-panel [aria-label="Close"]');
    await page.waitForSelector('.natural-panel-host:not([data-open])', { state: 'attached' });
  });

  it('comes up from the bottom on a narrow window', async () => {
    await page.setViewportSize({ width: 600, height: 800 });
    await page.click('[data-player="auto-options"]');
    await page.waitForSelector('.natural-panel-host[data-open]');
    // Let it slide in.
    await waitForStableLayout(page, ['.natural-panel-host']);
    const panel = await page.evaluate(() =>
      document.querySelector('.natural-panel-host')!.getBoundingClientRect().toJSON(),
    );
    expect(panel.left).toBeCloseTo(0, 0);
    expect(panel.right).toBeCloseTo(600, 0);
    expect(panel.bottom).toBeCloseTo(800, 0);
    expect(panel.height).toBeLessThanOrEqual(800 * 0.7 + 1);
    const scrolls = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(scrolls).toBe(false);
    await saveShot(page, 'auto-options-narrow');
    await page.click('.natural-panel [aria-label="Close"]');
    await page.waitForFunction(
      () => !document.querySelector('.natural-panel-host')?.hasAttribute('data-open'),
    );
    await page.setViewportSize({ width: 1280, height: 720 });
  });

  it('keeps drawing while a long map is regenerated', async () => {
    await backToLibrary();
    await play(LONG);
    const objects = (await playbackSnapshot(page))!.objectCount;
    expect(objects).toBe(6000);
    await page.click('[data-player="auto-options"]');
    await page.waitForSelector('.natural-panel-host[data-open]');
    // The longest gap between animation frames while the change is worked out.
    await page.evaluate(() => {
      const watch = { last: performance.now(), longest: 0, running: true };
      (window as unknown as { frameWatch: typeof watch }).frameWatch = watch;
      const tick = (now: number) => {
        watch.longest = Math.max(watch.longest, now - watch.last);
        watch.last = now;
        if (watch.running) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await pickPreset('players');
    await generated(1, 60_000);
    const measured = await page.evaluate(() => {
      const watch = (window as unknown as { frameWatch: { longest: number; running: boolean } })
        .frameWatch;
      watch.running = false;
      return {
        updateMs: Number(
          document.querySelector<HTMLElement>('.natural-panel-host')!.dataset.updateMs,
        ),
        longestFrameMs: Math.round(watch.longest),
      };
    });
    await writeFile(
      path.join(screenshotDir, 'auto-options-timing.json'),
      `${JSON.stringify({ objects, ...measured }, null, 2)}\n`,
    );
    console.log(`Long map (${objects} objects): ${JSON.stringify(measured)}`);
    expect(measured.updateMs).toBeGreaterThan(0);
    expect((await playbackSnapshot(page))?.playing).toBe(true);
  });

  it('keeps the style chosen in the player, in the project, when the panel changes an option', async () => {
    // The playback starts with another style, so the panel is made while it is in force.
    await backToLibrary();
    // The cursor style is chosen in the detail panel's Auto tab.
    await page.click('[data-subtab="auto"]');
    await page.click('[data-select="cursor"] .select__btn');
    await page.click('[data-select="cursor"] [role="option"][data-value="lazer"]');
    await play(SHORT);
    // The project the replay has (made earlier, and its own) has the cursor it was given; the
    // library's choice is only what a new project starts with. It starts with Natural, so lazer
    // is chosen first to make the change to Natural.
    let count = (await playbackSnapshot(page))?.autoGenerations?.count ?? 0;
    const menu = '[data-select="player-cursor"]';
    expect(await page.textContent(`${menu} .val`)).toBe('Natural');
    await page.click(`${menu} .select__btn`);
    await page.click(`${menu} [role="option"][data-value="lazer"]`);
    await generated(++count);
    await page.click(`${menu} .select__btn`);
    await page.click(`${menu} [role="option"][data-value="natural"]`);
    await generated(++count);
    await page.click('[data-player="auto-options"]');
    await page.waitForSelector('.natural-panel-host[data-open]');
    await page.click('[data-segmented="natural-keys"] [data-value="single"]');
    await generated(++count);
    const state = await page.evaluate(() => ({
      menu: document.querySelector('[data-select="player-cursor"] .val')?.textContent,
      buttonHidden: document.querySelector<HTMLElement>('[data-player="auto-options"]')?.hidden,
      panelOpen: document.querySelector('.natural-panel-host')?.hasAttribute('data-open'),
    }));
    // The player writes the project's Auto play; the settings keep what the library chose.
    const live = await page.evaluate(() => window.__ordTestProject?.() ?? null);
    const project = (live!.project as { auto: { cursor: unknown } }).auto.cursor;
    expect(project).toMatchObject({ style: 'natural', keys: 'single' });
    const stored = ((await savedPrefs(page)).auto as { cursor: unknown }).cursor;
    expect(stored).toMatchObject({ style: 'lazer' });
    expect(state).toMatchObject({
      menu: 'Natural',
      buttonHidden: false,
      panelOpen: true,
    });
  });

  it('logged no console errors', async () => {
    await backToLibrary();
    expect(launched.consoleErrors).toEqual([]);
  });
});
