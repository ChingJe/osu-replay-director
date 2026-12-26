// End-to-end check that transitions can be reached at the zoom a fresh project opens with (the
// whole video fitted, so a one second block is a few pixels wide): every block can be pressed to
// select it, the drop zones of a dragged transition do not overlap, a locked track has no zones and
// no length handles, and nothing in a lane is drawn over the sticky track headers.
import type { EditTimeline } from '@ord/core/edit';
import type { Locator, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LaunchedApp } from './launch.ts';
import { waitForPreview } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { trackOf } from './saved.ts';
import { saveShot } from './shots.ts';
import { settledBox, stillBox, type Box } from './layout.ts';
import { pressesApart } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;

const lane = (id: string) => page.locator(`.tl-lane[data-lane="${id}"]`);

/** Opens the studio on a fresh project and leaves the zoom where the studio put it. */
async function openFitted(
  change: (timeline: EditTimeline) => void = () => undefined,
): Promise<void> {
  await openStudioWith(
    page,
    false,
    () => undefined,
    (project) => change(project.timeline),
  );
  await page.waitForSelector('.tl-transition');
}

/** Every block of the lanes now: its id and whether it is drawn, to say in a failure. */
function blocksSeen(): Promise<{ id: string | null; visible: boolean }[]> {
  return page.locator('.tl-transition:not([data-preview])').evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return {
        id: node.getAttribute('data-transition'),
        visible: box.width > 0 && box.height > 0 && node.getClientRects().length > 0,
      };
    }),
  ) as Promise<{ id: string | null; visible: boolean }[]>;
}

/** Takes a row of the Transitions tab and moves over the timeline: the zones show. */
async function startDrag(): Promise<void> {
  await page.click('button[data-tab="transitions"]');
  const row = page.locator('[data-transition-row="crossDissolve"]');
  const from = await settledBox(row);
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  const scroll = await stillBox(page.locator('[data-studio="timeline-scroll"]'));
  const cards = await stillBox(lane('cards'));
  await page.mouse.move(scroll.x + scroll.width / 2, cards.y + cards.height / 2, { steps: 12 });
  await page.waitForSelector('.tl-zone');
}

/**
 * Presses `block` at a place where it is the top element (the trim bands of its clips cover a few
 * pixels of it). Fails, saying what lies over the block and where the page is scrolled, when there
 * is no such place.
 */
async function pressBlock(block: Locator): Promise<void> {
  // A redraw of the lane can put a new element in the place of the one found (a block read in
  // between has no box): read again until the block is drawn.
  const deadline = performance.now() + 10_000;
  let found: { x: number | null; over: string; gone: boolean };
  let box: Box;
  do {
    box = await stillBox(block);
    found = await measure(block);
  } while (found.gone && performance.now() < deadline);
  if (found.gone) throw new Error(`${await block.getAttribute('data-transition')} never drawn`);
  await pressAt(block, found, box);
}

/** Looks for a place where `block` is the top element: its x, or what lies over it. */
function measure(block: Locator): Promise<{ x: number | null; over: string; gone: boolean }> {
  return block.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    if (rect.width === 0 || !node.isConnected) return { x: null, over: '', gone: true };
    const y = rect.top + rect.height / 2;
    const over = new Set<string>();
    for (let at = rect.left + 0.5; at < rect.right; at += 1) {
      const top = document.elementFromPoint(at, y);
      if (top?.closest('.tl-transition') === node) return { x: at, over: '', gone: false };
      over.add(top === null ? 'nothing' : `${top.tagName}.${top.getAttribute('class') ?? ''}`);
    }
    const scroller = document.querySelector('[data-studio="timeline-scroll"]')!;
    const where = JSON.stringify({
      block: rect,
      scroller: scroller.getBoundingClientRect(),
      scroll: [scroller.scrollLeft, scroller.scrollTop],
    });
    return { x: null, over: `${[...over].join(', ')} at ${where}`, gone: false };
  });
}

async function pressAt(
  block: Locator,
  found: { x: number | null; over: string },
  box: Box,
): Promise<void> {
  if (found.x === null) {
    throw new Error(
      `No place to press ${await block.getAttribute('data-transition')}: ${found.over}`,
    );
  }
  const { x } = found;
  // Not a double press with the one before, whose block may be a few pixels away.
  await pressesApart(page);
  await page.mouse.click(x, box.y + box.height / 2);
}

async function endDrag(): Promise<void> {
  const scroll = await stillBox(page.locator('[data-studio="timeline-scroll"]'));
  const cards = await stillBox(lane('cards'));
  await page.mouse.move(scroll.x + scroll.width - 6, cards.y + cards.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('.tl-zone') === null);
}

beforeAll(async () => {
  ({ launched, page } = await launchWithLongMap());
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

describe('at the zoom a fresh project opens with', () => {
  it('lets every transition block be pressed to select it', async () => {
    await openFitted((timeline) => {
      // One centered and as short as it gets: the hardest to reach, as the trim bands of both
      // clips at the cut lie over its middle.
      const first = trackOf(timeline, 'background').transitions[0]!;
      if (first.at.edge === 'join') first.at.align = 'center';
      first.durationMs = 200;
    });
    const ids = await blocksSeen().then((seen) => seen.map((one) => one.id!));
    expect(ids.length).toBeGreaterThan(4);
    for (const id of ids) {
      // Found by its id: a redraw of the lane puts a new element in the place of the old one.
      const block = page.locator(`.tl-transition[data-transition="${id}"]:not([data-preview])`);
      let box: Box;
      try {
        box = await stillBox(block);
      } catch (error) {
        throw new Error(
          `${id} not visible: ${JSON.stringify(await blocksSeen())}: ${String(error)}`,
        );
      }
      // The block is at least 12 px wide, however far out the video is fitted.
      expect(box.width).toBeGreaterThanOrEqual(11.5);
      await pressBlock(block);
      // The timeline draws the selection a moment after the press.
      await page.waitForSelector(`.tl-transition[data-transition="${id}"][aria-selected="true"]`, {
        timeout: 5000,
      });
      expect(await page.locator('.tl-transition[aria-selected="true"]').count()).toBe(1);
    }
    await saveShot(page, 'transitions-fitted');
  }, 300_000);

  it('keeps the drop zones of a lane apart, each with a width', async () => {
    await openFitted();
    await startDrag();
    const lanes = await page.locator('.tl-lane[data-lane-kind="video"]').evaluateAll((nodes) =>
      nodes.map((node) =>
        [...node.querySelectorAll('.tl-zone [data-zone-part]')].map((part) => {
          const box = part.getBoundingClientRect();
          return { left: box.left, right: box.right };
        }),
      ),
    );
    let total = 0;
    for (const parts of lanes) {
      parts.sort((a, b) => a.left - b.left);
      for (const [index, part] of parts.entries()) {
        total += 1;
        expect(part.right - part.left).toBeGreaterThan(0.5);
        if (index > 0) expect(part.left).toBeGreaterThanOrEqual(parts[index - 1]!.right - 0.5);
      }
    }
    expect(total).toBeGreaterThan(8);
    await endDrag();
  }, 300_000);
});

describe('a locked track', () => {
  it('shows no drop zones and no length handles on its transitions', async () => {
    await openFitted((timeline) => {
      trackOf(timeline, 'cards').locked = true;
    });
    await startDrag();
    expect(await lane('cards').locator('.tl-zone').count()).toBe(0);
    expect(await lane('background').locator('.tl-zone').count()).toBeGreaterThan(0);
    await endDrag();
    const handles = lane('cards').locator('[data-transition-handle]');
    expect(await handles.count()).toBeGreaterThan(0);
    for (let index = 0; index < (await handles.count()); index += 1) {
      expect(await handles.nth(index).isVisible()).toBe(false);
    }
    // The block still selects.
    const block = lane('cards').locator('.tl-transition').first();
    const id = (await block.getAttribute('data-transition'))!;
    await pressBlock(block);
    // The timeline draws the selection a moment after the press.
    await page.waitForSelector(`.tl-transition[data-transition="${id}"][aria-selected="true"]`, {
      timeout: 5000,
    });
  }, 300_000);
});

describe('the track headers', () => {
  /** Whether the centre of each button of the headers is the top element there. */
  async function headersOnTop(): Promise<{ buttons: number; covered: string[] }> {
    return page.evaluate(() => {
      const covered: string[] = [];
      let buttons = 0;
      for (const button of document.querySelectorAll<HTMLElement>('.tl-head button')) {
        const box = button.getBoundingClientRect();
        const x = box.left + box.width / 2;
        const y = box.top + box.height / 2;
        // Only the ones in view of the scrolling timeline, below its sticky ruler.
        const view = document
          .querySelector('[data-studio="timeline-scroll"]')!
          .getBoundingClientRect();
        const ruler = Math.max(
          view.top,
          ...[...document.querySelectorAll('.tl-row--sticky')].map(
            (row) => row.getBoundingClientRect().bottom,
          ),
        );
        if (
          box.width === 0 ||
          x < view.left ||
          x > view.right ||
          y < ruler ||
          y > view.bottom - 12
        ) {
          continue;
        }
        const top = document.elementFromPoint(x, y);
        if (top === null) continue;
        buttons += 1;
        if (!button.contains(top)) {
          covered.push(
            `${button.getAttribute('aria-label') ?? button.title} under ${top.className}`,
          );
        }
      }
      return { buttons, covered };
    });
  }

  it('stay above the clip edges and transition blocks scrolled under them', async () => {
    await openFitted();
    // Zoom in so the lanes scroll, then scroll the whole length past the headers.
    for (let i = 0; i < 6; i += 1) await page.click('[data-studio="zoom-in"]');
    const scroller = page.locator('[data-studio="timeline-scroll"]');
    const { max, width } = await scroller.evaluate((node) => ({
      max: node.scrollWidth - node.clientWidth,
      width: node.clientWidth,
    }));
    expect(max).toBeGreaterThan(width);
    let under = 0;
    let shot = false;
    for (let left = 0; left <= max; left += 40) {
      await scroller.evaluate((node, to) => {
        node.scrollLeft = to;
      }, left);
      // Whether an edge or a block is under the headers' column at this scroll position.
      const meets = await page.evaluate(() => {
        const view = document
          .querySelector('[data-studio="timeline-scroll"]')!
          .getBoundingClientRect();
        return [...document.querySelectorAll('.tl-edge, .tl-transition')].some((node) => {
          const box = node.getBoundingClientRect();
          return box.right > view.left && box.left < view.left + 232 && box.bottom > view.top;
        });
      });
      if (!meets) continue;
      under += 1;
      const result = await headersOnTop();
      expect(result.buttons).toBeGreaterThan(4);
      expect(result.covered, `at scroll ${left}`).toEqual([]);
      if (!shot && (await page.locator('.tl-transition').count()) > 0) {
        shot = true;
        await saveShot(page, 'headers-over-clips');
      }
    }
    expect(under).toBeGreaterThan(10);
    // The same while a transition is dragged (the drop zones are on the lanes then).
    await startDrag();
    const result = await headersOnTop();
    expect(result.covered).toEqual([]);
    await endDrag();
  }, 300_000);
});
