// The studio's screen stays still under what the user does: a message of the timeline moves nothing,
// Esc puts a dragged playhead back, and the top bar has the controls of the workspace shown.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright';
import type { EditTimeline } from '@ord/core/edit';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { waitForPreview } from './preview-rig.ts';
import { saveShot } from './shots.ts';
import { openAutoStudio } from './studio-elements.ts';
import { rulerBox, savedTimeline, savedWhen, xOfTime } from './timeline-parts.ts';
import { untilValue } from './timing.ts';

interface StatusEvents {
  seen: string[];
  stop: () => void;
}

const STATUS = '[data-studio="status-line"]';
const SCROLLER = '[data-studio="timeline-scroll"]';
const SIZES = [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
] as const;

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await waitForPreview(page, (now) => now.ready && now.exact);
});

afterAll(async () => {
  await launched?.close();
});

const said = () => page.locator(STATUS).textContent();

/** Records the events that could keep the status line's tip from showing once the pointer is on it. */
const watchStatusEvents = () =>
  page.$eval(STATUS, (node) => {
    const seen: string[] = [];
    const note = (event: Event) => {
      const target = event.target as Element | null;
      const name = target?.getAttribute?.('data-studio') ?? target?.tagName ?? 'document';
      seen.push(`${Math.round(event.timeStamp)} ${event.type} ${name}`);
    };
    const onDocument = ['scroll', 'focusin', 'pointerdown'];
    const onLine = ['pointerover', 'pointerenter', 'pointerleave'];
    for (const type of onDocument) document.addEventListener(type, note, { capture: true });
    for (const type of onLine) node.addEventListener(type, note);
    const stop = () => {
      for (const type of onDocument) document.removeEventListener(type, note, { capture: true });
      for (const type of onLine) node.removeEventListener(type, note);
    };
    (window as unknown as { statusEvents: StatusEvents }).statusEvents = { seen, stop };
  });

const unwatchStatusEvents = () =>
  page.evaluate(() => (window as unknown as { statusEvents?: StatusEvents }).statusEvents?.stop());

/** What the status line and the page show now, for a test that waited for its tip in vain. */
const statusReport = () =>
  page.$eval(STATUS, (node) => {
    const box = node.getBoundingClientRect();
    const under = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return {
      text: node.textContent,
      tip: (node as HTMLElement).dataset.tip ?? null,
      cut: node.scrollWidth > node.clientWidth,
      under: under === null ? null : `${under.tagName}.${under.className}`,
      window: { width: window.innerWidth, height: window.innerHeight },
      tooltips: [...document.querySelectorAll('.tooltip')].map((tip) => tip.textContent),
      events: (window as unknown as { statusEvents?: StatusEvents }).statusEvents?.seen ?? [],
    };
  });

const lanes = () =>
  page.$eval(SCROLLER, (node) => {
    const { top, height } = node.getBoundingClientRect();
    return { top, height, scrollTop: node.scrollTop, scrollLeft: node.scrollLeft };
  });

describe('a message of the timeline', () => {
  it.each(SIZES)('moves nothing at $width × $height, and can be read', async (size) => {
    await page.setViewportSize(size);
    // Another selection ends a message.
    await page.locator('.tl-clip').first().click();
    await page.keyboard.press('Control+Shift+KeyA');
    await untilValue(said, (text) => text === '');
    await waitForStableLayout(page, [SCROLLER]);
    await page.$eval(SCROLLER, (node) => {
      node.scrollTop = node.scrollHeight;
    });
    const before = await lanes();
    await saveShot(page, `status-line-quiet-${size.width}`);
    await page.click('[data-studio="loop"]');
    await untilValue(said, (text) => text?.startsWith('Loop o') === true);
    await saveShot(page, `status-line-said-${size.width}`);
    expect(await lanes()).toEqual(before);
    const place = await page.$eval(STATUS, (node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const text = range.getBoundingClientRect();
      const x = text.left + text.width / 2;
      const y = text.top + text.height / 2;
      return {
        cut: node.scrollWidth > node.clientWidth,
        seen: node.contains(document.elementFromPoint(x, y)),
        left: text.left,
      };
    });
    expect(place.cut).toBe(false);
    expect(place.seen).toBe(true);
    expect(place.left).toBeGreaterThan(8);
  });

  it('has room at every width of the window: the names of the buttons go first', async () => {
    const widths: number[] = [];
    for (let width = 1280; width <= 1920; width += 40) {
      await page.setViewportSize({ width, height: 720 });
      await waitForStableLayout(page, [STATUS]);
      const { room, over } = await page.$eval(STATUS, (node) => ({
        room: node.clientWidth,
        over: node.parentElement!.scrollWidth - node.parentElement!.clientWidth,
      }));
      expect(over).toBeLessThanOrEqual(1);
      widths.push(room);
    }
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(200);
  });

  it('is cut when it is long, with the whole of it in the tip', async () => {
    await page.setViewportSize({ width: 1280, height: 720 });
    const count = (t: EditTimeline): number => t.video.flatMap((track) => track.clips).length;
    const clips = count(await savedTimeline(page));
    // Cut all where the beatmap card has less than a second left: the line says why it is whole.
    const ruler = await rulerBox(page);
    await page.mouse.click(await xOfTime(page, 5600), ruler.y + ruler.height / 2);
    await page.locator('[data-studio="timeline"]').focus();
    await page.keyboard.press('Control+Shift+KeyK');
    const long = await untilValue(said, (text) => (text ?? '').endsWith('was left whole'));
    await savedWhen(page, (t) => count(t) > clips);
    const line = await page.$eval(STATUS, (node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return {
        cut: node.scrollWidth > node.clientWidth,
        text: range.getBoundingClientRect().width,
        room: node.clientWidth,
        height: node.getBoundingClientRect().height,
        line: Number.parseFloat(getComputedStyle(node).lineHeight),
      };
    });
    expect(line.text).toBeGreaterThan(line.room);
    expect(line.cut).toBe(true);
    expect(line.height).toBeLessThan(line.line * 2);
    await watchStatusEvents();
    try {
      await page.hover(STATUS);
      await untilValue(
        () => page.locator('.tooltip').first().textContent(),
        (text) => text?.trim() === long!.trim(),
      );
    } catch (error) {
      throw new Error(`No tip of the status line: ${JSON.stringify(await statusReport())}`, {
        cause: error,
      });
    } finally {
      await unwatchStatusEvents();
    }
    await saveShot(page, 'status-line-long-1280');
    await page.locator('[data-studio="timeline"]').focus();
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) => count(t) === clips);
  });

  it('is there over the mixer too', async () => {
    await page.click('[data-studio="timeline"] [data-tl-tab="mixer"]');
    await page.locator('[data-studio="timeline"]').focus();
    await page.keyboard.press('KeyJ');
    await untilValue(said, (text) => (text ?? '').startsWith('Playing backward'));
    expect(await page.isVisible(STATUS)).toBe(true);
    await saveShot(page, 'status-line-mixer-1280');
    await page.click('[data-studio="timeline"] [data-tl-tab="timeline"]');
  });
});

describe('the playhead dragged on the ruler', () => {
  const now = () =>
    page.evaluate(() => {
      const { time, playing } = window.__ordTestPreview!.snapshot();
      return { time, playing };
    });

  it('goes back to where it was at Esc, stays there at the release, and stays paused', async () => {
    const ruler = await rulerBox(page);
    const y = ruler.y + ruler.height / 2;
    await page.mouse.click(await xOfTime(page, 2000), y);
    const before = await now();
    expect(before.playing).toBe(false);
    await page.mouse.move(await xOfTime(page, 4000), y);
    await page.mouse.down();
    await page.mouse.move(await xOfTime(page, 6000), y, { steps: 4 });
    expect((await now()).time).toBeGreaterThan(before.time + 1000);
    await page.keyboard.press('Escape');
    expect(await now()).toEqual(before);
    await page.mouse.move(await xOfTime(page, 7000), y, { steps: 4 });
    await page.mouse.up();
    expect(await now()).toEqual(before);
  });

  it('plays on from there at Esc when it was playing', async () => {
    const ruler = await rulerBox(page);
    const y = ruler.y + ruler.height / 2;
    await page.mouse.click(await xOfTime(page, 1000), y);
    await page.locator('[data-studio="timeline"]').focus();
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__ordTestPreview!.snapshot().time > 1100);
    await page.mouse.move(await xOfTime(page, 7000), y);
    await page.mouse.down();
    // Held down: the browser repeats the key, and only the first of them does something.
    for (let i = 0; i < 3; i++) await page.keyboard.down('Escape');
    const back = await now();
    expect(back.time).toBeLessThan(6000);
    expect(back.playing).toBe(true);
    await page.keyboard.up('Escape');
    await page.mouse.up();
    expect((await now()).playing).toBe(true);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => !window.__ordTestPreview!.snapshot().playing);
  });
});

it('takes back a drag of the speed at Esc before it closes the mods', async () => {
  const popup = '[data-player="auto-mods-pop"]';
  const speed = page.locator(`${popup} [data-field="auto-speed"]`);
  await page.click('[data-player="auto-mods-button"]');
  await page.click(`${popup} [data-auto-mod="DT"]`);
  const before = await speed.inputValue();
  const { x, y, width, height } = (await speed.boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width - 4, y + height / 2, { steps: 4 });
  expect(Number(await speed.inputValue())).toBeGreaterThan(Number(before));
  await page.keyboard.press('Escape');
  await page.mouse.move(x + width / 4, y + height / 2, { steps: 4 });
  await page.mouse.up();
  expect(await speed.inputValue()).toBe(before);
  await page.keyboard.press('Escape');
  await page.waitForSelector(popup, { state: 'detached' });
});

describe('the top bar of the thumbnail workspace', () => {
  const controls = () =>
    page.$$eval('.playback-top :is([data-player], [data-select], .playback-export)', (nodes) =>
      nodes
        .filter((node) => (node as HTMLElement).checkVisibility())
        .map(
          (node) =>
            (node as HTMLElement).dataset.player ??
            (node as HTMLElement).dataset.select ??
            'export',
        ),
    );
  const show = (workspace: string) =>
    page.click(`[data-segmented="studio-workspace"] [data-value="${workspace}"]`);

  it('has none of the player’s controls, and the video’s has them back', async () => {
    const before = await controls();
    expect(before).toContain('auto-mods-button');
    await show('thumbnail');
    await page.waitForSelector('[data-workspace="thumbnail"]');
    expect(await controls()).toEqual(['thumb-size', 'studio']);
    await saveShot(page, 'thumbnail-top-bar');
    await show('video');
    await page.waitForSelector('[data-workspace="video"]');
    expect(await controls()).toEqual(before);
  });
});

it('keeps Esc held down over the player’s time line from leaving for the library', async () => {
  await page.locator('[data-studio="timeline"]').focus();
  await page.keyboard.press('KeyE');
  const track = page.locator('.timeline__track');
  const at = async () => Number(await track.getAttribute('aria-valuenow'));
  await track.waitFor();
  const { x, y, width, height } = (await track.boundingBox())!;
  const opened = await at();
  await page.mouse.click(x + width * 0.4, y + height / 2);
  const before = await untilValue(at, (time) => time !== opened);
  await page.mouse.move(x + width * 0.8, y + height / 2);
  await page.mouse.down();
  await untilValue(at, (time) => time !== before);
  for (let i = 0; i < 3; i++) await page.keyboard.down('Escape');
  await untilValue(at, (time) => time === before);
  expect(await track.isVisible()).toBe(true);
  await page.keyboard.up('Escape');
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await track.waitFor({ state: 'detached' });
});
