// End-to-end check that the studio's view survives the playback loading again (another skin,
// Skip intro): the clips selected, the timeline's zoom and scroll, the library's tab and the
// inspector's scroll are what they were once the studio is made again. The project and its
// selection are the studio state's; the rest is remembered for the session.
import { playfieldClipsOf } from '@ord/core/edit';
import type { TimelineEdit } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LaunchedApp } from './launch.ts';
import { FRAME_MS, waitForFrame, waitForPreview } from './preview-rig.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { launchApp } from './launch.ts';
import { openAutoStudio } from './studio-elements.ts';
import { waitForInspector } from './inspector.ts';
import { savedProject } from './saved.ts';

let launched: LaunchedApp;
let page: Page;

const scroller = '[data-studio="timeline-scroll"]';

/** A map whose first object is at 9 s: Skip intro cuts 7 s off the start of the video. */
const OSU = osuFile({
  general: { AudioFilename: 'click.wav', AudioLeadIn: 0, Mode: 0, StackLeniency: undefined },
  metadata: {
    Title: 'Synthetic Song',
    Artist: 'Synthetic Artist',
    Creator: 'Test Mapper',
    Version: 'Auto Test',
  },
  difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 9 },
  events: ['2,12000,16000'],
  timingPoints: ['0,500,4,1,0,70,1,0'],
  hitObjects: [
    '100,100,9000,5,0,0:0:0:0:',
    '220,140,10000,1,2,0:0:0:0:',
    '340,100,11000,1,0,0:0:0:0:',
    '100,260,17000,1,0,0:0:0:0:',
    '300,260,18000,1,0,0:0:0:0:',
  ],
});

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched, OSU);
  // Short, so that the inspector and the track list have more than the panels show.
  await page.setViewportSize({ width: 1600, height: 760 });
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

/** What the view shows now, as the page has it. */
const viewNow = (watched = 'playfield-1') =>
  page.evaluate(
    ([selector, watched]) => {
      const lanes = document.querySelector<HTMLElement>(selector)!;
      const grid = document.querySelector<HTMLElement>('[data-px-per-ms]')!;
      return {
        selected: [...document.querySelectorAll<HTMLElement>('.tl-clip[aria-selected="true"]')]
          .map((node) => node.dataset.clip!)
          .sort(),
        zoom: Number(grid.dataset.pxPerMs),
        width: grid.style.width,
        left: lanes.scrollLeft,
        top: lanes.scrollTop,
        tab: document
          .querySelector('.studio-lib [role="tab"][aria-selected="true"]')
          ?.getAttribute('data-tab'),
        inspector: document.querySelector<HTMLElement>('[data-studio="inspector"]')!.scrollTop,
        keyRows: document.querySelectorAll('[data-keys-head]').length,
        // Whether the clip watched starts in the part of the lanes shown (right of the head column).
        inView: (() => {
          const box = document
            .querySelector(`.tl-clip[data-clip="${watched}"]`)
            ?.getBoundingClientRect();
          const view = lanes.getBoundingClientRect();
          const head = document.querySelector('.tl-head')?.getBoundingClientRect().width ?? 0;
          return box !== undefined && box.left >= view.left + head - 1 && box.left < view.right;
        })(),
      };
    },
    [scroller, watched] as const,
  );

/** Marks the timeline on the page now, so that a timeline made again can be told from it. */
const markTimeline = () =>
  page.evaluate((selector) => {
    document.querySelector(selector)!.setAttribute('data-before-reload', '');
  }, scroller);

/** Waits for the studio to be made again and ready: the timeline marked is gone, the preview ready. */
async function madeAgain(): Promise<void> {
  await page.waitForFunction(
    (selector) =>
      document.querySelector('.playback[data-state="ready"]') !== null &&
      document.querySelector('[data-before-reload]') === null &&
      document.querySelector(selector) !== null,
    scroller,
    { timeout: 120_000 },
  );
  await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
}

async function selectClips(): Promise<void> {
  await page.click('[data-clip="background-gameplay"]');
  await page.click('[data-clip="playfield-1"]', { modifiers: ['Control'] });
  await expect
    .poll(async () => (await viewNow()).selected)
    .toEqual(['background-gameplay', 'gameplay-audio-1', 'playfield-1']);
}

/** Zooms in and scrolls the lanes to the right and down; resolves to what the lanes then show. */
async function zoomAndScroll(watched = 'playfield-1', inspector = true) {
  for (let times = 0; times < 4; times++) await page.click('[data-studio="zoom-in"]');
  await page.evaluate(
    ([selector, watched]) => {
      const lanes = document.querySelector<HTMLElement>(selector)!;
      // The clip watched starts a little right of the head column.
      const box = document
        .querySelector(`.tl-clip[data-clip="${watched}"]`)!
        .getBoundingClientRect();
      const head = document.querySelector('.tl-head')!.getBoundingClientRect().width;
      lanes.scrollLeft += box.left - (lanes.getBoundingClientRect().left + head + 40);
      lanes.scrollTop = lanes.scrollHeight;
    },
    [scroller, watched] as const,
  );
  await expect.poll(async () => (await viewNow(watched)).left).toBeGreaterThan(0);
  expect((await viewNow(watched)).inView).toBe(true);
  // The inspector is scrolled too (the viewport is short, so the clips' fields overflow it).
  await page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>('[data-studio="inspector"]')!;
    panel.scrollTop = panel.scrollHeight;
  });
  // The project's own panel is too short to scroll: only the clips' panel is checked.
  if (inspector) await expect.poll(async () => (await viewNow()).inspector).toBeGreaterThan(0);
  return viewNow(watched);
}

describe('the studio after the playback loads again', () => {
  it('keeps the zoom, the scroll, the tabs and the Inspector scroll through another skin (the selection is a guard of what the project state keeps)', async () => {
    await selectClips();
    await page.click('.studio-lib [data-tab="media"]');
    await page.locator('[data-act="keys"]').first().click();
    await expect.poll(async () => (await viewNow()).keyRows).toBeGreaterThan(0);
    const before = await zoomAndScroll();
    expect(before.zoom).toBeGreaterThan(0);
    expect(before.tab).toBe('media');
    const [first] = playfieldClipsOf((await savedProject(page)).project.timeline);
    await markTimeline();
    expect(
      await page.evaluate(
        (id) =>
          window.__ordTestEdit!({
            op: 'setPlayfieldLook',
            clips: [id],
            patch: { skinId: 'builtin:flat' },
          }),
        first!.id,
      ),
    ).toBeNull();
    await madeAgain();
    await expect
      .poll(() => viewNow())
      .toMatchObject({
        selected: before.selected,
        tab: before.tab,
        zoom: before.zoom,
        left: before.left,
        top: before.top,
        inspector: before.inspector,
        keyRows: before.keyRows,
      });
    // The player's own skin changed: the playback was really made again.
    await page.waitForFunction(() =>
      document.querySelector('[data-select="player-skin"] .val')?.textContent?.startsWith('Flat'),
    );
  });

  it('keeps the playhead while the track of the play is hidden', async () => {
    const { video } = (await savedProject(page)).project.timeline;
    const track = video.find(({ clips }) => clips.some(({ kind }) => kind === 'playfield'))!;
    const [first] = playfieldClipsOf({ video });
    const edit = (change: TimelineEdit) =>
      page.evaluate((asked) => window.__ordTestEdit!(asked), change);
    expect(await edit({ op: 'setTrack', track: track.id, patch: { disabled: true } })).toBeNull();
    // Neither where the play starts nor where the video does.
    const frame = Math.round((first!.start + 2500) / FRAME_MS);
    await page.evaluate((to) => window.__ordTestPreview!.seekFrame(to), frame);
    await waitForFrame(page, frame);
    await markTimeline();
    expect(
      await edit({
        op: 'setPlayfieldLook',
        clips: [first!.id],
        patch: { skinId: 'builtin:clean' },
      }),
    ).toBeNull();
    await madeAgain();
    await waitForFrame(page, frame);
    expect(await edit({ op: 'setTrack', track: track.id, patch: { disabled: false } })).toBeNull();
  });

  it('keeps the selected clip in view and the zoom when Skip intro lays the play out again', async () => {
    const [first] = playfieldClipsOf((await savedProject(page)).project.timeline);
    // A piece of the play cut off after the intro: Skip intro moves it.
    expect(
      await page.evaluate(
        ([id, at]) => window.__ordTestEdit!({ op: 'split', clips: [id!], at: at!, alone: false }),
        [first!.id, first!.start + 3000] as const,
      ),
    ).toBeNull();
    await page.keyboard.press('Escape');
    await waitForInspector(page, 'project');
    // The switch pressed by hand with the lanes zoomed and scrolled.
    const forward = await zoomAndScroll('playfield-1-2', false);
    await markTimeline();
    // A click of the page itself: Playwright's click would scroll the inspector to the switch.
    await page.evaluate(() =>
      document.querySelector<HTMLElement>('[data-switch="project-skipIntro"]')!.click(),
    );
    await madeAgain();
    await expect
      .poll(() => viewNow('playfield-1-2'))
      .toMatchObject({
        zoom: forward.zoom,
        top: forward.top,
        tab: forward.tab,
      });
    await page.click('[data-clip="playfield-1-2"]');
    await expect
      .poll(async () => (await viewNow('playfield-1-2')).selected)
      .toContain('playfield-1-2');
    const before = await zoomAndScroll('playfield-1-2');
    await markTimeline();
    // Undoing the switch loads the play again with the intro it had: the piece is 7 s earlier.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Control+KeyZ');
    await madeAgain();
    await expect
      .poll(() => viewNow('playfield-1-2'))
      .toMatchObject({
        selected: before.selected,
        zoom: before.zoom,
        inView: true,
      });
    // The time line really was laid out again: the video is not as long as it was.
    expect((await viewNow()).width).not.toBe(before.width);
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
