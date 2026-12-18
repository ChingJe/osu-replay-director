// End-to-end check that a button of a panel works on its first use right after a field of the
// studio or of the settings was typed in: leaving the field stores its value, and the panels that
// draw the value again must not take the button away from the press (the press is held down
// while the panel gets the frames it draws in, as a person's press lasts) nor from the keyboard
// (Tab or Shift+Tab leaves the field, the panel draws, then Enter is pressed). Covered: the row
// of the settings, the inspector, the Loudness section of the mixer, the library beside the
// monitor (its Media and Layouts tabs, after a level typed in the mixer; a row its click selected
// keeps the focus) and the track headers of the timeline. The thumbnail panel's are in
// `thumbnail.e2e.ts`.
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { nextFrames } from './layout.ts';
import { countOpenDialogs, pressHeld } from './press-hold.ts';
import { savedPrefs } from './saved.ts';
import { addElement, openAutoStudio } from './studio-elements.ts';
import { savedTimeline, savedWhen } from './timeline-parts.ts';
import { untilValue } from './timing.ts';

let launched: LaunchedApp;
let page: Page;

/**
 * Leaves the focused field with `key`, waits until what was typed is stored (`stored`) and lets
 * the page draw what it draws for it before Enter is pressed.
 */
async function leaveThenEnter(key: 'Tab' | 'Shift+Tab', stored: () => Promise<unknown>) {
  await page.keyboard.press(key);
  await stored();
  await nextFrames(page, 6);
  await page.keyboard.press('Enter');
}

/** Counts the clicks that reach an element matching `selector`; answers how to read the count. */
async function countClicks(selector: string): Promise<() => Promise<number>> {
  await page.evaluate((matching) => {
    const counted = window as unknown as { __clicks?: number };
    counted.__clicks = 0;
    document.addEventListener(
      'click',
      (event) => {
        if ((event.target as Element).closest(matching) !== null) counted.__clicks! += 1;
      },
      true,
    );
  }, selector);
  return () => page.evaluate(() => (window as unknown as { __clicks?: number }).__clicks ?? 0);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

describe('the settings', () => {
  const ROW = '[data-setting="media-picture-length"]';
  const FIELD = `${ROW} [data-field="media-picture-seconds"]`;
  const HELP = `${ROW} [data-help]`;
  const pictureSeconds = async (): Promise<number | undefined> =>
    ((await savedPrefs(page)).media as { pictureSeconds?: number } | undefined)?.pictureSeconds;
  let clicks: () => Promise<number>;

  beforeAll(async () => {
    await page.click('#settings-button');
    await page.click('[data-category="media"]');
    await page.waitForSelector(FIELD);
    clicks = await countClicks(HELP);
  });

  afterAll(async () => {
    await page.fill(FIELD, '5');
    await page.press(FIELD, 'Enter');
    await untilValue(pictureSeconds, (seconds) => seconds === undefined);
    await page.click('[data-settings="close"]');
  });

  it('opens the help of the row on the first click of its “?” right after a length was typed', async () => {
    await page.fill(FIELD, '7');
    await pressHeld(page, HELP, async () => {
      await untilValue(pictureSeconds, (seconds) => seconds === 7);
    });
    await untilValue(clicks, (count) => count === 1);
  });

  it('keeps the focus on the row’s “?” that Shift+Tab went to from the length', async () => {
    const before = await clicks();
    await page.fill(FIELD, '8');
    await leaveThenEnter('Shift+Tab', () => untilValue(pictureSeconds, (seconds) => seconds === 8));
    await untilValue(clicks, (count) => count === before + 1);
  });
});

describe('the studio', () => {
  beforeAll(async () => {
    await openAutoStudio(launched);
    await page.setViewportSize({ width: 1920, height: 1080 });
  }, 120_000);

  afterEach(async () => {
    // A list a failed test opened must not hold up the next.
    if ((await page.locator('.menu--listbox.is-open').count()) > 0) {
      await page.keyboard.press('Escape');
    }
  });

  describe('the inspector', () => {
    const SCALE = '[data-field="prop-scale"]';
    const KEY = '[data-prop="rotation"] [data-act="prop-key-toggle"]';
    const keyed = (): Promise<string | null> => page.getAttribute(KEY, 'aria-pressed');

    beforeAll(async () => {
      await addElement(page, 'text');
    });

    it('adds the keyframe on the first press of a row’s key right after a value was typed', async () => {
      expect(await keyed()).toBe('false');
      await page.fill(SCALE, '150');
      await pressHeld(page, KEY, async () => {
        await savedWhen(page, (timeline) => JSON.stringify(timeline).includes('1.5'));
      });
      await untilValue(keyed, (pressed) => pressed === 'true');
      await page.click(KEY);
      await untilValue(keyed, (pressed) => pressed === 'false');
    });

    it('keeps the focus on the button Tab went to from a value', async () => {
      await page.fill(SCALE, '120');
      await leaveThenEnter('Tab', () =>
        savedWhen(page, (timeline) => JSON.stringify(timeline).includes('1.2')),
      );
      // The next row's “Previous keyframe” says that there is none.
      await page.waitForSelector('[data-studio="status-line"]:has-text("No earlier keyframe")');
    });
  });

  describe('the Loudness section of the mixer', () => {
    const TARGET = '[data-field="master-target"]';
    const NORMALIZE = 'button[data-switch="master-normalize"]';
    const PRESETS = '[data-select="master-target-preset"]';

    beforeAll(async () => {
      await page.click('[data-tl-tab="mixer"]');
      await page.waitForSelector('[data-studio="mixer"]', { state: 'visible' });
    });

    afterAll(async () => {
      await page.click('[data-tl-tab="timeline"]');
      await page.waitForSelector('.tl-scroll', { state: 'visible' });
    });

    it('turns normalization off on the first click right after a target was typed', async () => {
      expect((await savedTimeline(page)).master.normalize).toBe(true);
      await page.fill(TARGET, '-20');
      await pressHeld(page, NORMALIZE, async () => {
        await savedWhen(page, (timeline) => timeline.master.targetLufs === -20);
      });
      await savedWhen(page, (timeline) => !timeline.master.normalize);
      await page.click(NORMALIZE);
      await savedWhen(page, (timeline) => timeline.master.normalize);
    });

    it('keeps the focus on the list of targets that Shift+Tab went to from the target', async () => {
      await page.fill(TARGET, '-18');
      await leaveThenEnter('Shift+Tab', () =>
        savedWhen(page, (timeline) => timeline.master.targetLufs === -18),
      );
      await page.waitForSelector(`${PRESETS} .menu--listbox.is-open`);
      await page.keyboard.press('Escape');
    });
  });

  describe('the library beside the monitor', () => {
    let asked: () => Promise<number>;

    beforeAll(async () => {
      asked = await countOpenDialogs(launched.app);
      await page.click('[data-tl-tab="mixer"]');
      await page.waitForSelector('[data-studio="mixer"]', { state: 'visible' });
    });

    afterAll(async () => {
      await page.click('[data-tl-tab="timeline"]');
      await page.waitForSelector('.tl-scroll', { state: 'visible' });
    });

    /** Types `db` in the first audio track's level box of the mixer and presses `button` at once. */
    async function typeThenPress(db: number, button: string): Promise<void> {
      const track = (await savedTimeline(page)).audio[0]!.id;
      await page.fill(`[data-field="mixer-track-${track}"]`, String(db));
      await pressHeld(page, button, async () => {
        await savedWhen(page, (timeline) => timeline.audio[0]!.volumeDb === db);
      });
    }

    it('opens the file dialog on the first click of the Media tab’s Add file…', async () => {
      await page.click('.studio-lib [data-tab="media"]');
      const before = await asked();
      await typeThenPress(-3, '[data-media-add="file"]');
      await untilValue(asked, (count) => count === before + 1);
    });

    it('opens the file dialog on the first click of the Layouts tab’s Import…', async () => {
      await page.click('.studio-lib [data-tab="layouts"]');
      const before = await asked();
      await typeThenPress(-4, '[data-studio="import-layout-preset"]');
      await untilValue(asked, (count) => count === before + 1);
      await page.fill(
        `[data-field="mixer-track-${(await savedTimeline(page)).audio[0]!.id}"]`,
        '0',
      );
      await page.keyboard.press('Enter');
      await savedWhen(page, (timeline) => timeline.audio[0]!.volumeDb === 0);
    });

    it('keeps the focus on the Elements row a click selected, for the keys that follow', async () => {
      await page.click('.studio-lib [data-tab="elements"]');
      const row = '.studio-lib [data-add-custom="text"]';
      await page.click(row);
      await nextFrames(page, 6);
      expect(await page.getAttribute(row, 'data-selected')).toBe('true');
      expect(
        await page.evaluate(() => document.activeElement?.getAttribute('data-add-custom')),
      ).toBe('text');
    });
  });

  describe('the track headers of the timeline', () => {
    /** The header button `act` of the first audio track. */
    const button = async (act: string): Promise<string> =>
      `[data-act="${act}"][data-track="${(await savedTimeline(page)).audio[0]!.id}"]`;
    const volume = async (): Promise<string> =>
      `[data-field="track-volume"][data-track="${(await savedTimeline(page)).audio[0]!.id}"]`;

    afterAll(async () => {
      await page.fill(await volume(), '0');
      await page.keyboard.press('Enter');
      await savedWhen(page, (timeline) => timeline.audio[0]!.volumeDb === 0);
    });

    it('mutes the track on the first click of its M right after its volume was typed', async () => {
      expect((await savedTimeline(page)).audio[0]!.muted).toBe(false);
      await page.fill(await volume(), '-6');
      await pressHeld(page, await button('mute'), async () => {
        await savedWhen(page, (timeline) => timeline.audio[0]!.volumeDb === -6);
      });
      await savedWhen(page, (timeline) => timeline.audio[0]!.muted);
      await page.click(await button('mute'));
      await savedWhen(page, (timeline) => !timeline.audio[0]!.muted);
    });

    it('keeps the focus on the S that Shift+Tab went to from the volume', async () => {
      const solo = await button('solo');
      expect(await page.getAttribute(solo, 'aria-pressed')).toBe('false');
      await page.fill(await volume(), '-5');
      await leaveThenEnter('Shift+Tab', () =>
        savedWhen(page, (timeline) => timeline.audio[0]!.volumeDb === -5),
      );
      await untilValue(
        () => page.getAttribute(solo, 'aria-pressed'),
        (pressed) => pressed === 'true',
      );
      await page.click(solo);
    });
  });
});
