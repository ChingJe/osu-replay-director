// Helpers of the end-to-end tests that add elements in the studio: a synthetic map played by Auto
// opened in the studio, text elements added from the Elements tab, pictures and videos added from the Media tab and
// placed with the inspector, and the export job the player
// queues.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ExportJob, PlacedElement } from '@ord/core';
import { clipEnd } from '@ord/core/edit';
import type { ElementClip, TimelineEdit } from '@ord/core/edit';
import type { ElectronApplication, Page } from 'playwright';
import { makeZip } from '../test-support/archives.ts';
import { answerImportDialog, invoke, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import type { ImportedPlay } from './export-run.ts';
import { addFileThroughPanel, putRowOnTimeline } from './media-panel.ts';
import { waitForPlayback } from './player.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { savedProject, savedProjectWhen } from './saved.ts';
import { rulerBox, xOfTime } from './timeline-parts.ts';

const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';

/**
 * Imports the synthetic map (its `.osu` text `osu`) into `app`'s library and opens Auto on it in
 * the player, paused.
 */
export async function openAutoPlay(
  app: LaunchedApp,
  osu = syntheticOsuFile('click.wav'),
): Promise<void> {
  const target = app.page;
  await target.setViewportSize({ width: 1600, height: 900 });
  const archive = path.join(app.tempDir, 'picked', 'Synthetic Artist - Synthetic Song.osz');
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    makeZip([
      { name: DIFFICULTY, data: osu },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  await answerImportDialog(app.app, [archive]);
  await target.waitForSelector('#beatmap-sets[data-state="ready"]');
  await target.click('#import-button');
  await target.click('[data-item="import-files"]');
  await target.waitForSelector('#beatmap-sets[data-count="1"]');
  await target.click('#play-button');
  await target.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(target, (now) => now.playing);
  await target.keyboard.press('Space');
  await waitForPlayback(target, (now) => !now.playing);
}

/** `openAutoPlay`, then the studio opened on the play. */
export async function openAutoStudio(
  app: LaunchedApp,
  osu = syntheticOsuFile('click.wav'),
): Promise<void> {
  await openAutoPlay(app, osu);
  await app.page.keyboard.press('KeyE');
  await app.page.waitForSelector('.playback[data-studio]');
  await waitForPreviewCanvas(app.page);
}

/**
 * Waits for the preview's canvas. The studio is on the page before its preview is made (a
 * renderer is made asynchronously), so a test that measures the canvas at once can find none.
 */
async function waitForPreviewCanvas(page: Page): Promise<void> {
  await page.waitForSelector('.playback-stage .preview-canvas', {
    state: 'attached',
    timeout: 30_000,
  });
}

/** Returns to the library and opens the studio of `play`'s replay, paused. */
export async function openReplayStudio(page: Page, play: ImportedPlay): Promise<void> {
  if (await page.isVisible('.playback')) await page.click('[data-tip="Back to the library"]');
  await page.waitForSelector('#beatmap-sets');
  await page.click(`#beatmap-sets [data-set-id="${play.beatmap.setId}"]`);
  await page.click(`#detail [data-md5="${play.beatmap.md5}"]`);
  await page.click(`#detail [data-replay="${play.replay.id}"] [data-action="play-replay"]`);
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 90_000 });
  await waitForPlayback(page, (now) => now.playing, 90_000);
  await page.keyboard.press('Space');
  await waitForPlayback(page, (now) => !now.playing);
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
  await waitForPreviewCanvas(page);
}

/** The layout the page keeps for the play (its storage), as the studio last saved it. */
export async function savedLayout(page: Page): Promise<PlacedElement[]> {
  return (await savedProject(page)).project.layout.elements;
}

/** Adds a text element from the Elements tab; resolves to its id. */
export async function addElement(page: Page, type: 'text'): Promise<string> {
  const before = await page
    .locator('.studio-insp__kind')
    .textContent({ timeout: 100 })
    .catch(() => null);
  await page.click('[data-tab="elements"]');
  await page.dblclick(`[data-add-custom="${type}"]`);
  const kind = await page.waitForFunction((last) => {
    const shown = document.querySelector('.studio-insp__kind')?.textContent ?? null;
    return shown !== null && shown !== last && shown.includes('custom-') ? shown : null;
  }, before);
  return (await kind.jsonValue())!.split('·')[1]!.trim();
}

/**
 * Adds the picture or video `file` to the project as a user does: Add file… in the Media tab (the
 * import panel confirms it), then the row's Add button puts it on the timeline at the playhead.
 * Resolves to the id of the element it made, selected in the studio.
 */
export async function addMediaElement(launched: LaunchedApp, file: string): Promise<string> {
  const { page } = launched;
  const known = new Set((await savedLayout(page)).map((element) => element.id));
  // The playhead at the start of the play, where the file goes (the Media tab's Add puts it at
  // the playhead), and it lasts to the end of the video as an element did before.
  const { timeline } = (await savedProject(page)).project;
  const play = timeline.video.flatMap((track) => track.clips).find((c) => c.kind === 'playfield')!;
  const ruler = await rulerBox(page);
  await page.mouse.click(await xOfTime(page, play.start), ruler.y + ruler.height / 2);
  await page.click('[data-tab="media"]');
  await addFileThroughPanel(launched, file);
  await putRowOnTimeline(page, path.basename(file));
  const added = await until(
    async () => (await savedLayout(page)).find((element) => !known.has(element.id)),
    (element) => element !== undefined,
    { timeoutMs: 60_000 },
  );
  // The element's panel, as from the clip's "Select the element"; its box on the monitor shows
  // only when the playhead is in the clip, which a file just added need not be.
  await clickClipOfElement(page, added!.id);
  await page.click('[data-studio="select-element"]');
  await page.waitForSelector('[data-studio="inspector"] [data-field="transform-x"]');
  await fitElementClipToPlay(page, added!.id);
  await clickClipOfElement(page, added!.id);
  await page.click('[data-studio="select-element"]');
  await page.waitForSelector('[data-studio="inspector"] [data-field="transform-x"]');
  return added!.id;
}

/**
 * Gives the clip of the element `id` the play's span, as far as edits go: it is moved to the play's
 * start and its end trimmed to the play's end, as two edits of the open studio (edits land on the
 * video's frames, so the end can be up to a frame short of the play's). The linked sound clips follow, as they do for a user.
 */
export async function fitElementClipToPlay(page: Page, id: string): Promise<void> {
  const { timeline } = (await savedProject(page)).project;
  const clips = timeline.video.flatMap((track) => track.clips.map((clip) => ({ clip, track })));
  const play = clips.find((entry) => entry.clip.kind === 'playfield')!.clip;
  const mine = clips.find(({ clip }) => clip.kind === 'element' && clip.elementId === id)!;
  const end = clipEnd(play, timeline.clockRate);
  const edits: TimelineEdit[] = [];
  // An edit that changes nothing is refused ("Nothing to move"), so only what differs is done.
  if (play.start !== mine.clip.start) {
    edits.push({
      op: 'move',
      clips: [mine.clip.id],
      delta: play.start - mine.clip.start,
      toTrack: mine.track.id,
      alone: false,
    });
  }
  const movedEnd = play.start + clipEnd(mine.clip, timeline.clockRate) - mine.clip.start;
  if (movedEnd !== end) {
    edits.push({ op: 'trim', clips: [mine.clip.id], edge: 'end', to: end, alone: false });
  }
  for (const edit of edits) {
    const refused = await page.evaluate((applied) => window.__ordTestEdit!(applied), edit);
    if (refused !== null) throw new Error(`The edit ${edit.op} was refused: ${refused}`);
  }
  await savedProjectWhen(page, ({ project }) =>
    project.timeline.video.some((track) =>
      track.clips.some(
        (clip) =>
          clip.kind === 'element' &&
          clip.elementId === id &&
          Math.abs(clip.start - play.start) < 1 &&
          Math.abs(clipEnd(clip, project.timeline.clockRate) - end) < 17,
      ),
    ),
  );
}

/** Chooses `file` (named `name`) for the selected element's picture or video, through the open dialog. */
export async function choosePicture(
  app: ElectronApplication,
  page: Page,
  file: string,
  name: string,
): Promise<void> {
  await answerImportDialog(app, [file]);
  await page.click('[data-asset-pick="file"]');
  await page.waitForFunction(
    (shown) => document.querySelector('[data-field="option-file-name"]')?.textContent === shown,
    name,
  );
}

/**
 * Moves the selected element `id`'s box to (`x`, `y`) with the inspector's X and Y fields, both
 * committed at once (before the panel is drawn again, as a quick typist can), then waits for the
 * project to keep that box.
 */
export async function placeElement(page: Page, id: string, x: number, y: number): Promise<void> {
  await page.evaluate(
    ([x, y]) => {
      for (const [field, value] of [
        ['transform-x', x],
        ['transform-y', y],
      ] as const) {
        const input = document.querySelector(`[data-field="${field}"]`) as HTMLInputElement;
        input.value = String(value);
        input.dispatchEvent(new Event('change'));
      }
    },
    [x, y] as const,
  );
  await savedProjectWhen(page, (saved) => {
    const rect = saved.project.layout.elements.find((element) => element.id === id)?.rect;
    return rect?.x === x && rect.y === y;
  });
}

/**
 * Queues an export of what the player shows through the export dialog, takes its job and
 * cancels it (the test queues its own copies).
 */
export async function playerJob(target: Page): Promise<ExportJob> {
  await target.keyboard.press('Control+KeyE');
  await target.waitForSelector('dialog[data-dialog="export"][open]');
  await target.click('#export-start');
  await target.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  const state = await invoke(target, 'export.queue', {});
  const item = state.items.at(-1)!;
  await invoke(target, 'export.cancel', { id: item.id });
  return item.job;
}

/** `job` small and short enough to draw quickly, into `folder` as `name`. */
export function quickJob(job: ExportJob, folder: string, name: string): ExportJob {
  const copy = structuredClone(job);
  copy.video = { ...copy.video, width: 1280, height: 720, fps: 30 };
  copy.video.motionBlur = { ...copy.video.motionBlur, enabled: false };
  copy.output = { folder, fileNameTemplate: name, range: null };
  return copy;
}

/**
 * Clicks the first clip of the element `id` on the timeline, opening the groups its track is in
 * first: the skin's and the widgets' groups start collapsed, so their member tracks are opened.
 * One closed group is looked for and pressed in the page in one step: the timeline draws its rows
 * again as a group opens, so a button counted a moment ago may already be gone.
 */
export async function clickClipOfElement(page: Page, id: string): Promise<void> {
  const clip = page.locator(`[data-clip][data-element="${id}"]`).first();
  for (let tries = 0; tries < 100 && (await clip.count()) === 0; tries++) {
    const pressed = await page.evaluate(() => {
      const button = document.querySelector<HTMLElement>(
        '[data-act="collapse"][aria-label^="Expand"]',
      );
      button?.click();
      return button !== null;
    });
    if (!pressed) break;
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
  }
  await clip.click();
}

/**
 * Selects the element `id` as a user does from the timeline: its clip is clicked, then "Select
 * the element" in the clip's panel; resolves once the monitor shows its box.
 */
export async function selectElement(page: Page, id: string): Promise<void> {
  await clickClipOfElement(page, id);
  await page.click('[data-studio="select-element"]');
  await page.waitForSelector('[data-studio="selection"]:not([hidden])');
  // The panel of the element is drawn on the next frame.
  await page.waitForSelector('[data-studio="inspector"] [data-field="transform-opacity"]');
}

/** The clip of the element `id` as the project the page keeps has it; throws when it has none. */
export async function savedElementClip(page: Page, id: string): Promise<ElementClip> {
  const { timeline } = (await savedProject(page)).project;
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind === 'element' && clip.elementId === id) return clip;
    }
  }
  throw new Error('The element has no clip');
}
