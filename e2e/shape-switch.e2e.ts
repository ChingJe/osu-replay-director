// End-to-end check of a replay with a horizontal and a vertical version: the first press of 9:16
// asks what to start from and makes the vertical one, later presses switch, a change of one
// leaves the other's file alone, and the library, the player and the command line open the
// horizontal one however old it is, or the vertical one when there is no other. Without a
// horizontal one, 16:9 starts a new one.
import { readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BUILTIN_LAYOUT_PRESETS } from '@ord/core';
import { cardClipsOf, clipEnd, playfieldClipsOf, timelineEnd } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { onlyVideo, openReplayInStudio, runCli } from './cli-export-rig.ts';
import { probe } from './export-run.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { onFrameGrid, playStart, previewHash, previewPixels } from './preview-rig.ts';
import { flushSaves, savedProject, savedProjectWhen } from './saved.ts';
import { leaveToLibrary } from './screen-report.ts';
import { saveShot, saveShotOf } from './shots.ts';
import { addElement } from './studio-elements.ts';
import { rulerBox, xOfTime } from './timeline-parts.ts';
import { spacedBy, untilValue } from './timing.ts';
import { expectWholeBar } from './top-bar.ts';

/** Closed lists stay on the page: only the open menu is meant. */
const MENU = '.menu.is-open';
const START = `${MENU} [data-item="vertical-start"]`;
const SHRINK = 'Shrink this layout';
const ARC = 'Arc Vertical';
const VERTICAL = BUILTIN_LAYOUT_PRESETS.filter(({ shape }) => shape === 'vertical').map(
  ({ name }) => name,
);
const VERTICAL_ITEM = `${MENU} [data-item="vertical-version"]`;
/** Versions are ordered by the time of their files, in whole milliseconds. */
const DISTINCT_TIME_MS = 30;

let launched: LaunchedApp;
let page: Page;
let replayFile: string;
/** The picture of the play as it was first opened, a second into the play. */
let firstPicture = '';
let horizontal = '';
let vertical = '';

const start = (name: string) => page.locator(START, { hasText: name });
const clipsOf = (timeline: EditTimeline) => timeline.video.flatMap((track) => track.clips);
const side = (shape: 'horizontal' | 'vertical') => `[data-studio="shape"] [data-shape="${shape}"]`;
const projectsDir = () => path.join(launched.dataDir, 'projects');

/** The file of the version `id`. */
async function fileOf(id: string): Promise<string> {
  const name = (await readdir(projectsDir())).find((entry) => entry.startsWith(id));
  if (name === undefined) throw new Error(`The version ${id} has no file`);
  return path.join(projectsDir(), name);
}

async function shapeOpen(shape: 'horizontal' | 'vertical'): Promise<void> {
  await page.waitForSelector('.playback[data-studio][data-state="ready"]', { timeout: 60_000 });
  await page.waitForSelector(`${side(shape)}[aria-pressed="true"]`, { timeout: 60_000 });
  await page.waitForSelector('[data-studio="shape"]:not([aria-busy])');
}

async function openReplayMenu(): Promise<void> {
  await page.click('#detail [data-replay]', { button: 'right' });
  await page.waitForSelector(VERTICAL_ITEM);
}

/** The menu's item once the library's list of projects has reached it. */
async function verticalItemSays(label: string): Promise<void> {
  await untilValue(
    async () => {
      if (await page.isVisible(MENU)) await page.keyboard.press('Escape');
      await openReplayMenu();
      return page.innerText(VERTICAL_ITEM);
    },
    (text) => text.includes(label),
  );
}

async function openInStudio(): Promise<void> {
  await openReplayMenu();
  await page.click(`${MENU} [data-item="open-in-studio"]`);
}

const verticalIds = async (): Promise<string[]> =>
  (await invoke(page, 'projects.list', {}))
    .filter((project) => project.shape === 'vertical')
    .map((project) => project.id);

async function playPicture(): Promise<string> {
  await page.waitForFunction(() => window.__ordTestPreview !== undefined);
  const { timeline } = (await savedProject(page)).project;
  return previewHash(page, onFrameGrid(playStart(timeline) + 1000));
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  replayFile = await openReplayInStudio(launched);
  firstPicture = await playPicture();
  await addElement(page, 'text');
  horizontal = (await savedProject(page)).id!;
  expect(horizontal).not.toBeNull();
}, 180_000);

afterAll(async () => {
  await launched?.close();
  if (launched) await rm(launched.tempDir, { recursive: true, force: true });
});

describe('a horizontal and a vertical version of a replay', () => {
  it('asks what the first vertical version starts from, and makes it beside the other', async () => {
    // The measured loudness is written into the file by itself, a while after an edit.
    await savedProjectWhen(page, ({ project }) => project.loudness !== null, {
      timeoutMs: 120_000,
    });
    const before = await readFile(await fileOf(horizontal));
    for (const [width, height] of [
      [1280, 720],
      [1600, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.click(side('vertical'));
      await page.waitForSelector(START);
      expect(await page.locator(START).count()).toBe(1 + VERTICAL.length);
      for (const name of [SHRINK, ...VERTICAL]) expect(await start(name).count(), name).toBe(1);
      await waitForStableLayout(page, [MENU, START]);
      const menu = await page.locator(MENU).evaluate((node) => {
        const box = node.getBoundingClientRect();
        const middle = box.left + box.width / 2;
        const parts = [node, ...node.querySelectorAll<HTMLElement>('.menu__item, .shortcut')];
        return {
          cut: Math.max(...parts.map((part) => part.scrollWidth - part.clientWidth)),
          low: Math.max(...parts.map((part) => part.scrollHeight - part.clientHeight)),
          onTop: node.contains(document.elementFromPoint(middle, box.top + 3)),
        };
      });
      expect(menu, `${width}`).toEqual({ cut: 0, low: 0, onTop: true });
      await saveShot(page, `shape-switch-start-${width}`);
      if (width === 1280) await page.keyboard.press('Escape');
    }
    // Closing the menu makes nothing.
    await page.keyboard.press('Escape');
    expect(await verticalIds()).toEqual([]);
    await page.click(side('vertical'));
    await start(SHRINK).click();
    await page.waitForSelector('.toast:has-text("The 16:9 version is unchanged.")');
    await shapeOpen('vertical');
    const made = await verticalIds();
    expect(made).toHaveLength(1);
    vertical = made[0]!;
    expect((await savedProject(page)).id).toBe(vertical);
    expect((await savedProject(page)).project.timeline.shape).toBe('vertical');
    expect(await readFile(await fileOf(horizontal))).toEqual(before);
    await saveShot(page, 'shape-switch-vertical');
  });

  it('keeps the bar whole on a narrow window', async () => {
    for (const [width, height] of [
      [1280, 720],
      [1536, 864],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expectWholeBar(page, `${width}`);
      await saveShot(page, `shape-switch-bar-${width}`);
    }
    await page.setViewportSize({ width: 1600, height: 900 });
  });

  it('then switches at once, and a change of one leaves the file of the other alone', async () => {
    const horizontalFile = await readFile(await fileOf(horizontal));
    await addElement(page, 'text');
    await flushSaves(page);
    expect(await readFile(await fileOf(horizontal))).toEqual(horizontalFile);
    await page.click(side('horizontal'));
    await shapeOpen('horizontal');
    expect(await page.locator(START).count()).toBe(0);
    expect((await savedProject(page)).id).toBe(horizontal);
    const verticalFile = await readFile(await fileOf(vertical));
    await addElement(page, 'text');
    await flushSaves(page);
    expect(await readFile(await fileOf(horizontal))).not.toEqual(horizontalFile);
    expect(await readFile(await fileOf(vertical))).toEqual(verticalFile);
    await page.click(side('vertical'));
    await shapeOpen('vertical');
    expect(await page.locator(START).count()).toBe(0);
    expect((await savedProject(page)).id).toBe(vertical);
    expect(await verticalIds()).toEqual([vertical]);
  });

  it('opens the horizontal version from the library though the vertical one is newer', async () => {
    await spacedBy(DISTINCT_TIME_MS);
    await addElement(page, 'text');
    await flushSaves(page);
    expect((await invoke(page, 'projects.list', {}))[0]!.id).toBe(vertical);
    await leaveToLibrary(page);
    await openInStudio();
    await shapeOpen('horizontal');
    expect((await savedProject(page)).id).toBe(horizontal);
    await leaveToLibrary(page);
    // The player, without the studio.
    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    expect((await savedProject(page)).id).toBe(horizontal);
    await leaveToLibrary(page);
  });

  it('opens the vertical version from the replay’s menu, and asks there when it has none', async () => {
    await verticalItemSays('Open vertical version');
    await saveShot(page, 'shape-switch-library-menu');
    await page.click(VERTICAL_ITEM);
    await shapeOpen('vertical');
    expect((await savedProject(page)).id).toBe(vertical);
    await leaveToLibrary(page);
    await invoke(page, 'projects.delete', { id: vertical });
    await verticalItemSays('Make vertical version…');
    await page.click(VERTICAL_ITEM);
    await page.waitForSelector(START, { timeout: 60_000 });
    await shapeOpen('horizontal');
    await page.keyboard.press('Escape');
    // The texts of the tests before stand over the opening cards, which would then stay.
    const { timeline } = (await savedProject(page)).project;
    const texts = clipsOf(timeline).filter(
      (clip) => clip.kind === 'element' && clip.type === 'text',
    );
    expect(texts.length).toBeGreaterThan(0);
    const refused = await page.evaluate(
      (clips) => window.__ordTestEdit!({ op: 'delete', clips, alone: false }),
      texts.map(({ id }) => id),
    );
    expect(refused).toBeNull();
    await page.click(side('vertical'));
    await start(ARC).click();
    await shapeOpen('vertical');
    const made = await verticalIds();
    expect(made).toHaveLength(1);
    vertical = made[0]!;
  });

  it('opens that one on the play, and ends it with the results over the play', async () => {
    const { timeline } = (await savedProject(page)).project;
    const cards = clipsOf(timeline).filter((clip) => clip.kind === 'scene');
    expect(cards.map(({ scene }) => scene)).toEqual(['beatmapCard', 'results']);
    const [beatmap, results] = cards;
    expect(playStart(timeline)).toBe(0);
    expect([beatmap!.start, beatmap!.duration]).toEqual([0, 2000]);
    expect(results!.duration).toBeCloseTo(5000, 3);
    expect(timelineEnd(timeline)).toBeCloseTo(results!.start + 5000, 3);
    // The play is there from the first frame, here its cursor on no background, and no element.
    const first = await previewPixels(page, 0);
    expect(first).toHaveLength(1080 * 1920 * 4);
    const brightest = (from: number, to: number): number => {
      let most = 0;
      for (let i = from * 1080 * 4; i < to * 1080 * 4; i++)
        if (i % 4 !== 3) most = Math.max(most, first[i]!);
      return most;
    };
    expect(brightest(400, 1200)).toBeGreaterThan(200);
    expect(brightest(0, 400)).toBeLessThan(5);
    expect(brightest(1200, 1920)).toBeLessThan(5);
    for (const [name, ms] of [
      ['0s', 0],
      ['1s', 1000],
      ['2.5s', 2500],
      ['results', results!.start + 2500],
    ] as const) {
      await previewHash(page, onFrameGrid(ms));
      const url = await page.evaluate(() => window.__ordTestPreview!.png());
      await saveShotOf(() => Buffer.from(url!.split(',')[1]!, 'base64'), `shape-opening-${name}`);
    }
    await saveShot(page, 'shape-opening-studio');
  }, 180_000);

  it('still ends over the play in another look, wherever the video is ended', async () => {
    const id = 'builtin:block-vertical';
    const resultsOf = (timeline: EditTimeline) =>
      cardClipsOf(timeline).find(({ scene }) => scene === 'results')!;
    const was = resultsOf((await savedProject(page)).project.timeline);
    await page.click('[data-tab="layouts"]');
    await page.click(`[data-layout-preset="${id}"]`);
    const styled = await savedProjectWhen(page, (saved) => saved.project.layoutPresetId === id);
    expect(resultsOf(styled.project.timeline).styleId).toBe('builtin:results.block-vertical');
    const ruler = await rulerBox(page);
    await page.mouse.click(await xOfTime(page, was.start - 2000), ruler.y + ruler.height / 2);
    await page.click('.studio-tl__tools [data-studio="end-here"]:not([aria-disabled])');
    const { timeline } = (
      await savedProjectWhen(
        page,
        (saved) => resultsOf(saved.project.timeline).start < was.start - 1000,
      )
    ).project;
    const card = resultsOf(timeline);
    const [play] = playfieldClipsOf(timeline);
    expect(clipEnd(play!, timeline.clockRate)).toBeCloseTo(timelineEnd(timeline), 3);
    // Before the card fades out: the picture is another one without the play.
    const late = onFrameGrid(card.start + card.duration - 1100);
    const over = await previewPixels(page, late);
    await saveShot(page, 'shape-switch-ended-in-another-look');
    const refused = await page.evaluate(
      (clips) => window.__ordTestEdit!({ op: 'setEnabled', clips, enabled: false, alone: true }),
      [play!.id],
    );
    expect(refused).toBeNull();
    const without = await previewPixels(page, late);
    let differ = 0;
    for (let i = 0; i < over.length; i += 4)
      if (over.compare(without, i, i + 4, i, i + 4) !== 0) differ++;
    expect(differ).toBeGreaterThan(1000);
  }, 180_000);

  it('opens the vertical version when there is no horizontal one, and starts one at 16:9', async () => {
    const file = await fileOf(horizontal);
    const bytes = await readFile(file);
    const { atime, mtime } = await stat(file);
    await leaveToLibrary(page);
    await invoke(page, 'projects.delete', { id: horizontal });
    await openInStudio();
    await shapeOpen('vertical');
    const files = async (): Promise<string[]> => (await readdir(projectsDir())).sort();
    const alone = await files();
    const tall = await readFile(await fileOf(vertical));
    // The 16:9 side starts a new one, which has no file until it is edited.
    for (let round = 0; round < 2; round++) {
      await page.click(side('horizontal'));
      await page.waitForSelector('.toast:has-text("Started a new 16:9 version.")');
      await shapeOpen('horizontal');
      const draft = await savedProject(page);
      expect([draft.id, draft.project.timeline.shape]).toEqual([null, undefined]);
      expect(await playPicture()).toBe(firstPicture);
      if (round === 0) await saveShot(page, 'shape-switch-new-horizontal');
      await page.click(side('vertical'));
      await shapeOpen('vertical');
      expect((await savedProject(page)).id).toBe(vertical);
    }
    await flushSaves(page);
    expect(await files()).toEqual(alone);
    expect(await readFile(await fileOf(vertical))).toEqual(tall);
    // Edited, it is a version of its own beside the vertical one.
    await page.click(side('horizontal'));
    await shapeOpen('horizontal');
    await addElement(page, 'text');
    await flushSaves(page);
    const made = (await savedProject(page)).id!;
    expect(await files()).toHaveLength(alone.length + 1);
    expect(await readFile(await fileOf(vertical))).toEqual(tall);
    await leaveToLibrary(page);
    await invoke(page, 'projects.delete', { id: made });
    // Both are there again for the command line, the horizontal one still the older.
    await writeFile(file, bytes);
    await utimes(file, atime, mtime);
  });
});

describeWithFfmpeg('a command line export of the replay', () => {
  async function exportedSize(folder: string): Promise<[number, number]> {
    const out = path.join(launched.tempDir, folder);
    const result = await runCli(launched.tempDir, [
      '--export',
      '--out',
      out,
      '--resolution',
      '1280x720',
      '--fps',
      '30',
      replayFile,
    ]);
    expect(result.code, result.stderr).toBe(0);
    const video = probe(await onlyVideo(out)).video!;
    return [video.width, video.height];
  }

  it('is of the horizontal version, or of the vertical one when there is no other', async () => {
    await launched.app.close();
    expect(await exportedSize('both')).toEqual([1280, 720]);
    await rm(await fileOf(horizontal));
    expect(await exportedSize('vertical-only')).toEqual([720, 1280]);
  }, 640_000);
});
