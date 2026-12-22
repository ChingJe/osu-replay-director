// End-to-end check of the volume display: the round meters in the corner that Alt+arrows, Alt and
// the wheel, Ctrl+F4 and the pointer change, on the library, in the player, in the settings and
// in the studio. All of them change the same volumes the player's popover and the settings
// show. Screenshots go to test-results/e2e.
import path from 'node:path';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeFakeLibrary } from './fake-library.ts';
import type { FakeLibrary } from './fake-library.ts';
import { importFiles, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { effectivePrefs } from './saved.ts';
import { addElement } from './studio-elements.ts';
import { savedTimeline, savedWhen } from './timeline-parts.ts';
import { SAVES_SHOTS, saveShot } from './shots.ts';
import { stillBox } from './layout.ts';
import { quietFor, spacedBy } from './timing.ts';

const SET_COUNT = 3;
const OVERLAY = '[data-volume-overlay="root"]';
const ring = (meter: string): string => `${OVERLAY} .volume-ring[data-meter="${meter}"]`;

let launched: LaunchedApp;
let page: Page;
let library: FakeLibrary;

beforeAll(async () => {
  launched = await launchApp(async ({ tempDir }) => {
    library = await makeFakeLibrary(path.join(tempDir, 'picked'), SET_COUNT);
  });
  page = launched.page;
  await page.setViewportSize({ width: 1920, height: 1080 });
  const result = await importFiles(
    page,
    library.sets.map((set) => set.archive),
  );
  expect(result.ok).toBe(true);
  await page.waitForSelector(`#beatmap-sets[data-count="${SET_COUNT}"]`, { timeout: 60_000 });
  // The first beatmap is selected after an import; keep keys out of every field.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
});

afterAll(async () => {
  await launched?.close();
});

/** The volumes as saved. */
async function stored(): Promise<{
  master: number;
  music: number;
  effects: number;
  listen: number;
}> {
  return (await effectivePrefs(page)).volume as never;
}

const isShown = (): Promise<boolean> =>
  page.evaluate(
    (selector) => document.querySelector(selector)!.hasAttribute('data-shown'),
    OVERLAY,
  );

const waitShown = (shown: boolean): Promise<unknown> =>
  page.waitForFunction(
    ([selector, expected]) =>
      document.querySelector(selector as string)!.hasAttribute('data-shown') === expected,
    [OVERLAY, shown] as const,
    { timeout: 20_000 },
  );

/** The number drawn in a meter ('' while muted). */
const ringNumber = (meter: string): Promise<string | null> =>
  page.textContent(`${ring(meter)} .volume-ring__number`);

async function selectedMeters(): Promise<string[]> {
  return page.$$eval(`${OVERLAY} .volume-ring[data-selected]`, (rings) =>
    rings.map((node) => (node as HTMLElement).dataset.meter!),
  );
}

/**
 * A pause that ends a run of steps (the app starts a new run after 150 ms), so that the next step
 * is a single one. Deliberate: nothing can be observed that says the run has ended. A longer
 * pause is only safer on a busy machine.
 */
const RUN_ENDS_MS = 400;
const calm = (): Promise<void> => spacedBy(RUN_ENDS_MS);

/**
 * Gets the display into a known state whatever the earlier tests left: hidden first, then shown
 * with Master picked by a step up and a step down (the volumes end as they began, which is asserted). Every test
 * that needs a display that shows starts here, instead of relying on the one before it, since
 * the display hides by itself a second after its last use and a busy machine takes longer than
 * that between two tests. Returns when the last key was sent, a time before the display's.
 */
async function freshDisplay(): Promise<number> {
  await waitShown(false);
  const before = await stored();
  await page.keyboard.press('Alt+ArrowUp');
  await calm();
  const pressed = performance.now();
  await page.keyboard.press('Alt+ArrowDown');
  await waitShown(true);
  expect(await selectedMeters()).toEqual(['master']);
  // A step up and a step down only cancel away from 0 and 100 and while not muted.
  expect(await stored()).toEqual(before);
  return pressed;
}

/** How long the display is watched while the pointer is on it; it hides after a second without. */
const STAYS_MS = 1500;

/** Scrolls the wheel `times` notches with Alt held (up turns the volume up). */
async function altWheel(times: number, deltaY = -100): Promise<void> {
  await page.keyboard.down('Alt');
  for (let i = 0; i < times; i++) await page.mouse.wheel(0, deltaY);
  await page.keyboard.up('Alt');
}

describe('the volume display in the library', () => {
  it('is hidden until a volume key is pressed, then shows three meters with Master picked', async () => {
    expect(await isShown()).toBe(false);
    expect(await page.locator(`${OVERLAY} .volume-ring`).count()).toBe(3);
  });

  it('changes Master with the first Alt+↑ and shows the display', async () => {
    await page.keyboard.press('Alt+ArrowUp');
    await waitShown(true);
    expect(await ringNumber('master')).toBe('51');
    expect(await selectedMeters()).toEqual(['master']);
    expect((await stored()).master).toBe(51);
  });

  it.runIf(SAVES_SHOTS)(
    'looks right at both window sizes (the pointer on it keeps it up while it is drawn)',
    async () => {
      await freshDisplay();
      for (const [width, height] of [
        [1920, 1080],
        [1280, 720],
      ] as const) {
        await page.setViewportSize({ width, height });
        await page.hover(ring('master'));
        await saveShot(page, `volume-overlay-library-${width}.png`);
      }
      await page.setViewportSize({ width: 1920, height: 1080 });
      await page.mouse.move(5, 5);
    },
  );

  it('picks the next meter with Alt+→ while it shows, and changes that one', async () => {
    await freshDisplay();
    const start = await stored();
    await page.keyboard.press('Alt+ArrowRight');
    expect(await selectedMeters()).toEqual(['music']);
    await page.keyboard.press('Alt+ArrowDown');
    expect(await ringNumber('music')).toBe(String(start.music - 1));
    await page.keyboard.press('Alt+ArrowRight');
    expect(await selectedMeters()).toEqual(['effects']);
    await page.keyboard.press('Alt+ArrowRight');
    expect(await selectedMeters()).toEqual(['master']);
    await page.keyboard.press('Alt+ArrowLeft');
    expect(await selectedMeters()).toEqual(['effects']);
    expect(await stored()).toEqual({ ...start, music: start.music - 1 });
  });

  it('fades away a second after the last key', async () => {
    // It hides by itself, with no other key; how long that takes is not asserted, since a busy
    // machine stretches it. It is shown just now, so it does not hide at once.
    const started = await freshDisplay();
    await waitShown(false);
    expect(performance.now() - started).toBeGreaterThan(300);
    // It asked for nothing from the page: the meters do not take the pointer while hidden.
    expect(
      await page.evaluate(
        (selector) => getComputedStyle(document.querySelector(selector)!).pointerEvents,
        OVERLAY,
      ),
    ).toBe('none');
  });

  it('leaves Alt+← and Alt+→ to the page while hidden: the set list does not change set', async () => {
    const selectedSet = (): Promise<string | null> =>
      page.getAttribute('#beatmap-sets [aria-selected="true"]', 'data-set-id');
    await page.locator('#beatmap-sets [data-set-id]').nth(1).click();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    const before = await selectedSet();
    await page.keyboard.press('Alt+ArrowRight');
    await page.keyboard.press('Alt+ArrowLeft');
    expect(await isShown()).toBe(false);
    expect(await selectedSet()).toBe(before);
    // Without Alt the arrows still change set: the keys reached the page.
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(
      (id) =>
        document
          .querySelector('#beatmap-sets [aria-selected="true"]')
          ?.getAttribute('data-set-id') !== id,
      before,
    );
  });

  it('mutes Master with Ctrl+F4, shows MUTED, and the window stays', async () => {
    await page.keyboard.press('Control+F4');
    await waitShown(true);
    expect(await page.textContent(`${ring('master')} .volume-ring__label`)).toBe('MUTED');
    expect(await ringNumber('master')).toBe('');
    // The key did not close the window.
    expect(launched.app.windows().length).toBe(1);
    await saveShot(page, 'volume-overlay-muted-1920.png');
    await page.setViewportSize({ width: 1280, height: 720 });
    await saveShot(page, 'volume-overlay-muted-1280.png');
    await page.setViewportSize({ width: 1920, height: 1080 });
    // The stored volume is untouched by the mute.
    expect((await stored()).master).toBe(51);
    await page.keyboard.press('Control+F4');
    expect(await page.textContent(`${ring('master')} .volume-ring__label`)).toBe('MASTER');
  });

  it('mutes once when Ctrl+F4 is held: the key’s repeats do not toggle it back and forth', async () => {
    await page.keyboard.down('Control');
    await page.keyboard.down('F4');
    // A key pressed again while down comes as a repeat: one repeat, so toggling on it would
    // end on the mute it started from.
    await page.keyboard.down('F4');
    await page.keyboard.up('F4');
    await page.keyboard.up('Control');
    expect(await page.textContent(`${ring('master')} .volume-ring__label`)).toBe('MUTED');
    await page.keyboard.press('Control+F4');
    expect(await page.textContent(`${ring('master')} .volume-ring__label`)).toBe('MASTER');
  });

  it('turns the volume up faster with a run of Alt+wheel notches', async () => {
    await waitShown(false);
    const before = (await stored()).master;
    await altWheel(3);
    await waitShown(true);
    const after = Number(await ringNumber('master'));
    // One step each would be 3; the run speeds up.
    expect(after - before).toBeGreaterThan(3);
    expect((await stored()).master).toBe(after);
    await altWheel(3, 100);
    expect(Number(await ringNumber('master'))).toBeLessThan(after);
  });

  it('un-mutes when a muted volume is turned up', async () => {
    await page.keyboard.press('Control+F4');
    expect(await page.textContent(`${ring('master')} .volume-ring__label`)).toBe('MUTED');
    await page.keyboard.press('Alt+ArrowDown');
    expect(await page.textContent(`${ring('master')} .volume-ring__label`)).toBe('MUTED');
    await page.keyboard.press('Alt+ArrowUp');
    expect(await page.textContent(`${ring('master')} .volume-ring__label`)).toBe('MASTER');
  });

  it('changes the meter the pointer is on with the wheel, and picks it', async () => {
    await freshDisplay();
    const before = await stored();
    await page.hover(ring('effects'));
    await page.mouse.wheel(0, -100);
    await page.waitForFunction(
      (selector) =>
        document.querySelector(`${selector} .volume-ring__number`)?.textContent === '81',
      ring('effects'),
    );
    expect(await selectedMeters()).toEqual(['effects']);
    const after = await stored();
    expect(after).toEqual({ ...before, effects: 81 });
    // It stays while the pointer is on it, well over a second.
    await quietFor(STAYS_MS);
    expect(await isShown()).toBe(true);
  });

  it('changes a meter by dragging it up and down', async () => {
    const box = await stillBox(page.locator(ring('music')));
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 20, { steps: 4 });
    await page.mouse.up();
    // 200 px is the whole range: 20 px is 10 %.
    expect(Number(await ringNumber('music'))).toBe(89);
    expect((await stored()).music).toBe(89);
  });

  it('mutes from the button on the Master meter', async () => {
    await page.click(`${ring('master')} [data-volume-overlay="mute"]`);
    expect(await page.textContent(`${ring('master')} .volume-ring__label`)).toBe('MUTED');
    await page.click(`${ring('master')} [data-volume-overlay="mute"]`);
    expect(await page.textContent(`${ring('master')} .volume-ring__label`)).toBe('MASTER');
    // Pressing the display did not take the keyboard focus from the page.
    expect(
      await page.evaluate(() => document.activeElement?.closest('[data-volume-overlay]') ?? null),
    ).toBeNull();
    await page.mouse.move(5, 5);
    await waitShown(false);
  });

  it('does not take Alt+↑ from the search box (its caret is its own)', async () => {
    const before = await stored();
    await page.keyboard.press('Control+f');
    await page.waitForFunction(() => document.activeElement?.tagName === 'INPUT');
    await page.keyboard.press('Alt+ArrowUp');
    await page.keyboard.press('Alt+ArrowRight');
    expect(await isShown()).toBe(false);
    expect(await stored()).toEqual(before);
    // The wheel and Ctrl+F4 still work with the focus in the box.
    await page.keyboard.press('Control+F4');
    await waitShown(true);
    await page.keyboard.press('Control+F4');
    await page.keyboard.press('Escape');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await waitShown(false);
  });
});

describe('the volume display in the settings', () => {
  const SLIDER = '[data-setting-slider="volume-master"]';

  it('moves the settings’ sliders with the keys, and follows them back', async () => {
    await page.click('#settings-button');
    await page.waitForSelector('.settings');
    await page.click('[data-category="playback"]');
    await page.waitForSelector(SLIDER);
    const start = await page.inputValue(SLIDER);
    await page.keyboard.press('Alt+ArrowUp');
    expect(await page.inputValue(SLIDER)).toBe(String(Number(start) + 1));
    expect(await ringNumber('master')).toBe(String(Number(start) + 1));
    // The settings’ slider moves the display and what is saved.
    await page.locator(SLIDER).fill('33');
    await page.waitForFunction(
      (selector) =>
        document.querySelector(`${selector} .volume-ring__number`)?.textContent === '33',
      ring('master'),
    );
    expect((await stored()).master).toBe(33);
    await page.locator('[data-setting-slider="volume-music"]').fill('44');
    await page.keyboard.press('Alt+ArrowRight');
    expect(await selectedMeters()).toEqual(['music']);
    await page.keyboard.press('Alt+ArrowUp');
    expect(await page.inputValue('[data-setting-slider="volume-music"]')).toBe('45');
    // What the volumes are is the hover tip of the row's name (a long description is not inline).
    expect(await page.getAttribute('#setting-volume-master [data-tip]', 'data-tip')).toContain(
      'never change the exported video',
    );
    expect(await page.textContent('#setting-volume-keys')).toContain('Ctrl');
    await saveShot(page, 'volume-overlay-settings-1920.png');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings', { state: 'detached' });
  });
});

describe('the volume display in the player', () => {
  it('opens the player at the volumes the display left', async () => {
    await page.keyboard.press('Control+f');
    await page.keyboard.press('Escape');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Enter');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    const state = await waitForPlayback(page, (snapshot) => snapshot.playing);
    expect(state.gains.master).toBeCloseTo(0.33, 6);
    expect(state.gains.music).toBeCloseTo(0.45, 6);
    await page.keyboard.press('Space');
    await waitForPlayback(page, (snapshot) => !snapshot.playing);
  });

  it('sits above the control bar, and changes the gain of the playback at once', async () => {
    // It faded away while the player opened, so this press shows it again with Master picked.
    await waitShown(false);
    await page.keyboard.press('Alt+ArrowDown');
    await waitShown(true);
    const overlay = await stillBox(page.locator(OVERLAY));
    const controls = await stillBox(page.locator('[data-player="controls"]'));
    expect(overlay.y + overlay.height).toBeLessThanOrEqual(controls.y);
    const state = await waitForPlayback(
      page,
      (snapshot) => Math.abs(snapshot.gains.master - 0.32) < 1e-6,
    );
    expect(state.playing).toBe(false);
    await saveShot(page, 'volume-overlay-player-1920.png');
    await page.setViewportSize({ width: 1280, height: 720 });
    await saveShot(page, 'volume-overlay-player-1280.png');
    await page.setViewportSize({ width: 1920, height: 1080 });
  });

  it('shows in the popover’s slider what the keys changed, and the other way round', async () => {
    await page.click('[data-player="volume"]');
    await page.waitForSelector('[data-volume="popover"]', { state: 'visible' });
    expect(await page.inputValue('[data-volume="master"]')).toBe('32');
    await calm();
    await page.keyboard.press('Alt+ArrowUp');
    expect(await page.inputValue('[data-volume="master"]')).toBe('33');
    expect(await page.getAttribute('[data-volume="popover"]', 'hidden')).toBeNull();
    await page.locator('[data-volume="effects"]').fill('20');
    await page.waitForFunction(
      (selector) =>
        document.querySelector(`${selector} .volume-ring__number`)?.textContent === '20',
      ring('effects'),
    );
    // Alt+arrows did not move the slider that had the focus (the display took them).
    expect(await page.inputValue('[data-volume="effects"]')).toBe('20');
    await page.keyboard.press('Escape');
  });

  it('mutes the playback with Ctrl+F4 and gives the sound back', async () => {
    await page.keyboard.press('Control+F4');
    await waitForPlayback(page, (snapshot) => snapshot.gains.master === 0);
    await page.keyboard.press('Control+F4');
    await waitForPlayback(page, (snapshot) => Math.abs(snapshot.gains.master - 0.33) < 1e-6);
    expect((await stored()).master).toBe(33);
  });
});

describe('the volume display in the studio', () => {
  const LISTEN = '[data-studio="listen-volume"]';

  it('has the Listen meter only, which is the studio’s slider', async () => {
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await page.waitForFunction(() => window.__ordTestPreview?.snapshot().audio.on === true);
    await waitShown(false);
    const before = await stored();
    await page.keyboard.press('Alt+ArrowUp');
    await waitShown(true);
    expect(await page.locator(`${OVERLAY} .volume-ring`).count()).toBe(1);
    expect(await ringNumber('listen')).toBe('81');
    expect(await page.textContent(OVERLAY)).toContain('not in the video');
    // The studio’s own slider moved with it, and only the listening volume was saved.
    expect(await page.inputValue(LISTEN)).toBe('81');
    expect(await page.textContent('[data-studio="listen-read"]')).toBe('81%');
    expect(await stored()).toEqual({ ...before, listen: 81 });
    await page.waitForFunction(
      () => Math.abs(window.__ordTestPreview!.snapshot().audio.gain - 0.81) < 1e-9,
    );
    await saveShot(page, 'volume-overlay-studio-1920.png');
    await page.setViewportSize({ width: 1280, height: 720 });
    await saveShot(page, 'volume-overlay-studio-1280.png');
    await page.setViewportSize({ width: 1920, height: 1080 });
  });

  it('mutes listening with Ctrl+F4, the studio’s button and slider showing it', async () => {
    await page.keyboard.press('Control+F4');
    expect(await page.textContent(`${ring('listen')} .volume-ring__label`)).toBe('MUTED');
    expect(await page.getAttribute('[data-studio="listen-mute"]', 'aria-pressed')).toBe('true');
    expect(await page.textContent('[data-studio="listen-read"]')).toBe('mute');
    expect(await page.inputValue(LISTEN)).toBe('81');
    await page.waitForFunction(() => window.__ordTestPreview!.snapshot().audio.gain === 0);
    // Master is not the studio’s: it is not muted.
    expect((await stored()).master).toBe(33);
    await page.keyboard.press('Alt+ArrowDown');
    expect(await page.getAttribute('[data-studio="listen-mute"]', 'aria-pressed')).toBe('true');
    await calm();
    await page.keyboard.press('Alt+ArrowUp');
    expect(await page.getAttribute('[data-studio="listen-mute"]', 'aria-pressed')).toBe('false');
    expect(await page.textContent('[data-studio="listen-read"]')).toBe('81%');
  });

  it('follows the studio’s own slider and mute button', async () => {
    // A slider moved while muted ends the mute and keeps the value it was moved to.
    await page.keyboard.press('Control+F4');
    await page.waitForFunction(() => window.__ordTestPreview!.snapshot().audio.gain === 0);
    await page.locator(LISTEN).fill('40');
    await page.waitForFunction(
      () => Math.abs(window.__ordTestPreview!.snapshot().audio.gain - 0.4) < 1e-9,
    );
    expect(await page.inputValue(LISTEN)).toBe('40');
    await page.waitForFunction(
      (selector) =>
        document.querySelector(`${selector} .volume-ring__number`)?.textContent === '40',
      ring('listen'),
    );
    await page.click('[data-studio="listen-mute"]');
    expect(await page.textContent(`${ring('listen')} .volume-ring__label`)).toBe('MUTED');
    await page.click('[data-studio="listen-mute"]');
    expect(await page.textContent(`${ring('listen')} .volume-ring__label`)).toBe('LISTEN');
  });

  it('leaves Alt+← to the timeline: a selected clip moves one frame', async () => {
    await waitShown(false);
    // A text element of its own is alone on its track: a frame later is free.
    await addElement(page, 'text');
    const clips = (timeline: EditTimeline) =>
      timeline.video
        .flatMap((track) => track.clips)
        .filter((entry) => entry.kind === 'element' && entry.type === 'text');
    const made = (await savedWhen(page, (timeline) => clips(timeline).length === 1)).video
      .flatMap((track) => track.clips)
      .find((entry) => entry.kind === 'element' && entry.type === 'text')!;
    const id = made.id;
    await page.locator(`[data-clip="${id}"]`).first().click();
    await page.locator('[data-studio="timeline"]').focus();
    const startOf = async (): Promise<number> => {
      const timeline = await savedTimeline(page);
      for (const track of timeline.video) {
        for (const entry of track.clips) if (entry.id === id) return entry.start;
      }
      throw new Error(`No clip ${id}`);
    };
    const before = await startOf();
    await page.keyboard.press('Alt+ArrowRight');
    expect(await isShown()).toBe(false);
    await expect.poll(startOf).not.toBe(before);
    expect((await startOf()) - before).toBeCloseTo(1000 / 60, 3);
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
