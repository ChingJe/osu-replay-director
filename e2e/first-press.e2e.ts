// End-to-end check that a button of a panel works on its first use right after a field of the
// studio or of the settings was typed in: leaving the field stores its value, and the panels that
// draw the value again must not take the button away from the press (the press is held down
// while the panel gets the frames it draws in, as a person's press lasts) nor from the keyboard
// (Tab or Shift+Tab leaves the field, the panel draws, then Enter is pressed). Covered: the row
// of the settings, the inspector (also with a finger's tap), the Loudness section of the mixer,
// the library beside the monitor (its Media and Layouts tabs, after a level typed in the mixer; a
// row its click selected keeps the focus) and the track headers of the timeline. The thumbnail
// panel's are in `thumbnail.e2e.ts`.
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { nextFrames } from './layout.ts';
import { countOpenDialogs, pressHeld, tapTouch, tapTouchTimersFirst } from './press-hold.ts';
import { savedPrefs, savedProject, savedProjectWhen } from './saved.ts';
import {
  addElement,
  openAutoStudio,
  placeElement,
  savedElementClip,
  selectClip,
} from './studio-elements.ts';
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
    await page.$eval(ROW, (row) => row.setAttribute('data-before', ''));
    await pressHeld(page, HELP, async () => {
      await untilValue(pictureSeconds, (seconds) => seconds === 7);
    });
    await untilValue(clicks, (count) => count === 1);
    // The row is drawn again a task after the click, over what a test fills in it before that.
    await page.waitForSelector(`${ROW}:not([data-before])`);
  });

  it('types over a length chosen just before its row is drawn again', async () => {
    await page.focus(FIELD);
    await page.$eval(FIELD, (node) => {
      const field = node as HTMLInputElement;
      field.closest('[data-setting]')!.setAttribute('data-before', '');
      field.value = '6';
      // Stored, and chosen again before the task that draws the row.
      field.dispatchEvent(new Event('change', { bubbles: true }));
      field.select();
    });
    await page.waitForSelector(`${ROW}:not([data-before])`);
    await page.keyboard.insertText('9');
    expect(await page.inputValue(FIELD)).toBe('9');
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

    // A tap is not a mouse press: the field is left only when the browser makes the tap's mouse
    // events and click, after the touch has ended and in a task of its own, so a timer the page
    // set at the end of the touch (the end of the press hold) may run first. A panel drawn again
    // between that mouse press and its release would lose the click. The second test makes that
    // order itself, as the browser's touch input takes it only now and then, with a field whose
    // edit is refused when the tap leaves it.
    describe('a tap on a button of the inspector right after a field was typed in', () => {
      const TEXT = '[data-field="option-text"]';
      const RESET = '[data-studio="transform-reset"]';
      const STATUS = '[data-studio="status-line"]';
      /** How many times the refused edit is tapped away: see the second test. */
      const TAPS = 6;

      it('keeps what was typed and does what the button does', async () => {
        const id = await addElement(page, 'text');
        const position = async (): Promise<number[]> =>
          (await savedElementClip(page, id)).transform.position.value;
        await placeElement(page, id, 30, 40);
        // The text is typed and the field is not left: the tap is what leaves it.
        await page.fill(TEXT, 'Tapped');
        await tapTouch(page, RESET);
        await savedProjectWhen(page, (saved) => JSON.stringify(saved.project).includes('Tapped'));
        // A tap whose click was lost leaves the clip where it was put.
        expect(await untilValue(position, ([x, y]) => x === 0 && y === 0)).toEqual([0, 0]);
      });

      it('lands when the field left is refused and the press hold ended before the tap', async () => {
        const id = await addElement(page, 'text');
        const { timeline } = (await savedProject(page)).project;
        const track = timeline.video.find((entry) => entry.clips.some((clip) => clip.id === id))!;
        const setLocked = (locked: boolean) =>
          page.evaluate((edit) => window.__ordTestEdit!(edit as never), {
            op: 'setTrack',
            track: track.id,
            patch: { locked },
          });
        // On a locked track the text typed is refused as the tap leaves the field.
        expect(await setLocked(true)).toBeNull();
        try {
          await selectClip(page, id);
          for (let round = 0; round < TAPS; round++) {
            await page.fill(TEXT, 'Refused');
            const tap = await tapTouchTimersFirst(page, RESET, STATUS, TEXT);
            if (round === 0) {
              // The field's edit is refused as the tap's mouse press leaves it, before the
              // button's release and click: what Reset transform does on the locked track comes
              // only after.
              expect(tap.before).not.toContain('locked');
              expect(tap.atPress).toContain('locked');
            }
            expect(tap.clicks).toBe(1);
            // The panel is drawn again at the next frame, and shows the field with what the
            // project has. The panel also draws again by itself every few frames, which may come
            // first, so the tap is made several times: without the redraw asked for, one of them
            // shows the refused text.
            expect(tap.nextFrame).not.toBe('');
            expect(tap.nextFrame).not.toBe('Refused');
          }
        } finally {
          // The cases after this one use the same studio: the track is not left locked.
          expect(await setLocked(false)).toBeNull();
        }
      });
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
