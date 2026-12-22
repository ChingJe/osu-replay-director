// The studio's screen stays still under what the user does: a message of the timeline moves nothing.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { waitForPreview } from './preview-rig.ts';
import { saveShot } from './shots.ts';
import { openAutoStudio } from './studio-elements.ts';
import { untilValue } from './timing.ts';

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

  it('is cut when it is long, with the whole of it in the tip', async () => {
    await page.setViewportSize({ width: 1280, height: 720 });
    const long = `No room: ${'the playhead is not inside a selected clip '.repeat(6)}`;
    await page.$eval(STATUS, (node, text) => (node.textContent = text), long);
    const line = await page.$eval(STATUS, (node) => ({
      cut: node.scrollWidth > node.clientWidth,
      height: node.getBoundingClientRect().height,
      line: Number.parseFloat(getComputedStyle(node).lineHeight),
    }));
    expect(line.cut).toBe(true);
    expect(line.height).toBeLessThan(line.line * 2);
    await page.hover(STATUS);
    await untilValue(
      () => page.locator('.tooltip').first().textContent(),
      (text) => text?.trim() === long.trim(),
    );
    await saveShot(page, 'status-line-long-1280');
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
