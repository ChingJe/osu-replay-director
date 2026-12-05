// Helpers of the end-to-end tests that add elements in the studio: a synthetic map played by Auto
// opened in the studio, text elements added from the Elements tab, pictures and videos added from the Media tab and
// placed with the inspector, and the export job the player
// queues.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ExportJob } from '@ord/core';
import { clipEnd } from '@ord/core/edit';
import type { EditTimeline, ElementClip, TimelineEdit } from '@ord/core/edit';
import type { ElectronApplication, Locator, Page } from 'playwright';
import { makeZip } from '../test-support/archives.ts';
import { answerImportDialog, invoke, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import type { ImportedPlay } from './export-run.ts';
import { addFileThroughPanel, putRowOnTimeline } from './media-panel.ts';
import { waitForPlayback } from './player.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticReplayFile } from './synthetic-replay.ts';
import { waitForInspector } from './inspector.ts';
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

/**
 * Imports the synthetic map and a replay of it, plays the replay for a moment, pauses it and opens
 * the studio on it (the replay's pp is known by then).
 */
export async function openSyntheticReplayStudio(app: LaunchedApp): Promise<void> {
  const target = app.page;
  const osu = syntheticOsuFile('click.wav');
  const picked = path.join(app.tempDir, 'picked');
  await mkdir(picked, { recursive: true });
  const set = path.join(picked, 'Synthetic Artist - Synthetic Song.osz');
  const replay = path.join(picked, 'Synthetic Player - Synthetic Song.osr');
  await writeFile(
    set,
    makeZip([
      { name: DIFFICULTY, data: osu },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  await writeFile(replay, syntheticReplayFile(osu));
  await answerImportDialog(app.app, [set, replay]);
  await target.waitForSelector('#beatmap-sets[data-state="ready"]');
  await target.click('#import-button');
  await target.click('[data-item="import-files"]');
  await target.waitForSelector('#beatmap-sets[data-count="1"]');
  await target.waitForSelector('#detail [data-replay]');
  await target.click('#detail [data-replay] [data-action="play-replay"]');
  await target.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(target, (now) => now.playing);
  await waitForPlayback(target, (now) => (now.widgets?.pp.current ?? 0) >= 30);
  await target.keyboard.press('Space');
  await waitForPlayback(target, (now) => !now.playing);
  await target.keyboard.press('KeyE');
  await target.waitForSelector('.playback[data-studio]');
  await waitForPreviewCanvas(target);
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

/** Every element clip of the project the page keeps (its storage), as the studio last saved it. */
export async function savedElementClips(page: Page): Promise<ElementClip[]> {
  const { timeline } = (await savedProject(page)).project;
  return timeline.video.flatMap((track) =>
    track.clips.filter((clip): clip is ElementClip => clip.kind === 'element'),
  );
}

/**
 * The element clips of the project as the studio has it now (not as its file has it: a write
 * that is held back, or blocked by the test, leaves the file behind).
 */
async function liveElementClips(page: Page): Promise<ElementClip[]> {
  const live = await page.evaluate(() => window.__ordTestProject?.() ?? null);
  if (live === null) return savedElementClips(page);
  const { timeline } = live.project as { timeline: EditTimeline };
  return timeline.video.flatMap((track) =>
    track.clips.filter((clip): clip is ElementClip => clip.kind === 'element'),
  );
}

/** The ids of the element clips the project has now. */
async function elementClipIds(page: Page): Promise<Set<string>> {
  return new Set((await liveElementClips(page)).map((clip) => clip.id));
}

/** The element clip made after the clips `known`: waits for the project to keep it. */
async function newElementClip(
  page: Page,
  known: ReadonlySet<string>,
  type?: ElementClip['type'],
): Promise<ElementClip> {
  const found = await until(
    async () =>
      (await liveElementClips(page)).find(
        (clip) => !known.has(clip.id) && (type === undefined || clip.type === type),
      ),
    (clip) => clip !== undefined,
    { timeoutMs: 60_000 },
  );
  return found!;
}

/** Adds a text element from the Elements tab; resolves to the id of its clip (selected). */
export async function addElement(page: Page, type: 'text'): Promise<string> {
  const known = await elementClipIds(page);
  await page.click('[data-tab="elements"]');
  await page.dblclick(`[data-add-custom="${type}"]`);
  const { id } = await newElementClip(page, known, type);
  // The new clip is selected: its panel is drawn on the next frame.
  await waitForInspector(page, [id]);
  return id;
}

/**
 * Adds the picture or video `file` to the project as a user does: Add file… in the Media tab (the
 * import panel confirms it), then the row's Add button puts it on the timeline at the playhead.
 * Resolves to the id of the element clip it made, selected in the studio.
 */
export async function addMediaElement(launched: LaunchedApp, file: string): Promise<string> {
  const { page } = launched;
  const known = await elementClipIds(page);
  // The playhead at the start of the play, where the file goes (the Media tab's Add puts it at
  // the playhead), and it lasts to the end of the video.
  const { timeline } = (await savedProject(page)).project;
  const play = timeline.video.flatMap((track) => track.clips).find((c) => c.kind === 'playfield')!;
  const ruler = await rulerBox(page);
  await page.mouse.click(await xOfTime(page, play.start), ruler.y + ruler.height / 2);
  await page.click('[data-tab="media"]');
  await addFileThroughPanel(launched, file, 'copy');
  await putRowOnTimeline(page, path.basename(file));
  const added = await newElementClip(page, known);
  // The clip's panel; its box on the monitor shows only when the playhead is in the clip, which
  // a file just added need not be.
  await selectClip(page, added.id);
  await fitElementClipToPlay(page, added.id);
  await selectClip(page, added.id);
  await page.waitForSelector('[data-studio="inspector"] [data-field="prop-position-x"]');
  return added.id;
}

/**
 * Gives the element clip `id` the play's span, as far as edits go: it is moved to the play's
 * start and its end trimmed to the play's end, as two edits of the open studio (edits land on the
 * video's frames, so the end can be up to a frame short of the play's). The linked sound clips follow, as they do for a user.
 */
async function fitElementClipToPlay(page: Page, id: string): Promise<void> {
  const { timeline } = (await savedProject(page)).project;
  const clips = timeline.video.flatMap((track) => track.clips.map((clip) => ({ clip, track })));
  const play = clips.find((entry) => entry.clip.kind === 'playfield')!.clip;
  const mine = clips.find(({ clip }) => clip.id === id)!;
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
          clip.id === id &&
          Math.abs(clip.start - play.start) < 1 &&
          Math.abs(clipEnd(clip, project.timeline.clockRate) - end) < 17,
      ),
    ),
  );
}

/** Replaces the selected clip's file with `file` (named `name`), through the open dialog and Replace file…. */
export async function choosePicture(
  app: ElectronApplication,
  page: Page,
  file: string,
  name: string,
): Promise<void> {
  await answerImportDialog(app, [file]);
  await page.click('[data-studio="replace-file"]');
  await page.waitForFunction(
    (shown) => document.querySelector('[data-file="name"]')?.textContent === shown,
    name,
  );
}

/**
 * Offsets the selected clip `id`'s box to (`x`, `y`) from the place its style gives it, with the
 * inspector's Position fields, both committed at once (before the panel is drawn again, as a quick
 * typist can), then waits for the project to keep that offset. The fields show the box's corner
 * plus the offset, so the corner (what a field shows now, less the offset kept) is added to what
 * is typed.
 */
export async function placeElement(page: Page, id: string, x: number, y: number): Promise<void> {
  const [kx, ky] = (await savedElementClip(page, id)).transform.position.value;
  await waitForInspector(page);
  await page.evaluate(
    ([x, y, kx, ky]) => {
      const shown = (field: string): number =>
        Number((document.querySelector(`[data-field="${field}"]`) as HTMLInputElement).value);
      // The corner of the box, to hundredths (what a field shows).
      const corner = {
        x: Math.round((shown('prop-position-x') - kx) * 100) / 100,
        y: Math.round((shown('prop-position-y') - ky) * 100) / 100,
      };
      for (const [field, value] of [
        ['prop-position-x', x + corner.x],
        ['prop-position-y', y + corner.y],
      ] as const) {
        const input = document.querySelector(`[data-field="${field}"]`) as HTMLInputElement;
        input.value = String(value);
        input.dispatchEvent(new Event('change'));
      }
    },
    [x, y, kx, ky] as const,
  );
  await savedProjectWhen(page, (saved) =>
    saved.project.timeline.video.some((track) =>
      track.clips.some((clip) => {
        if (clip.id !== id || clip.kind !== 'element') return false;
        const [px, py] = clip.transform.position.value;
        return Math.abs(px - x) < 0.01 && Math.abs(py - y) < 0.01;
      }),
    ),
  );
}

/**
 * Makes the box of the selected clip `id` the box `box` (reference pixels) with the inspector's
 * Position and Scale fields: the clip's own box is where its file was put, and the clip is scaled
 * about its middle and moved (the box itself is not a field). The box must have the proportions of
 * the clip's own.
 */
export async function placeClipBox(
  page: Page,
  id: string,
  box: { x: number; y: number; width: number; height: number },
): Promise<void> {
  const { rect } = (await savedElementClip(page, id)).transform;
  if (rect === null) throw new Error('The clip has no box of its own');
  const scale = box.width / rect.width;
  const position = [
    Math.round(box.x + box.width / 2 - (rect.x + rect.width / 2)),
    Math.round(box.y + box.height / 2 - (rect.y + rect.height / 2)),
  ] as const;
  await waitForInspector(page);
  await page.evaluate(
    ([percent, x, y]) => {
      for (const [field, value] of [
        ['prop-scale', percent],
        ['prop-position-x', x],
        ['prop-position-y', y],
      ] as const) {
        const input = document.querySelector(`[data-field="${field}"]`) as HTMLInputElement;
        input.value = String(value);
        input.dispatchEvent(new Event('change'));
      }
    },
    // The fields show the box's corner plus the offset.
    [scale * 100, position[0] + rect.x, position[1] + rect.y] as const,
  );
  await savedProjectWhen(page, (saved) =>
    saved.project.timeline.video.some((track) =>
      track.clips.some(
        (clip) =>
          clip.kind === 'element' &&
          clip.id === id &&
          Math.abs(clip.transform.scale.value - scale) < 1e-6 &&
          clip.transform.position.value[0] === position[0] &&
          clip.transform.position.value[1] === position[1],
      ),
    ),
  );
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

/** The frame rate of the jobs `quickJob` makes. */
const QUICK_FPS = 30;

/**
 * The part `from` to `to` (video ms) of a video at `fps`, as a job's range: its start moves to the
 * first frame at or after `from`, as a range must start on a frame of the video it writes.
 */
export function frameRange(
  from: number,
  to: number,
  fps: number = QUICK_FPS,
): { start: number; end: number } {
  const frames = Math.ceil((from * fps) / 1000 - 1e-6);
  return { start: (Math.max(0, frames) * 1000) / fps, end: to };
}

/**
 * `job` small and short enough to draw quickly, into `folder` as `name`: the whole video, or only
 * `range` of it (see `frameRange`).
 */
export function quickJob(
  job: ExportJob,
  folder: string,
  name: string,
  range: { start: number; end: number } | null = null,
): ExportJob {
  const copy = structuredClone(job);
  copy.video = { ...copy.video, width: 1280, height: 720, fps: QUICK_FPS };
  copy.video.motionBlur = { ...copy.video.motionBlur, enabled: false };
  copy.output = { folder, fileNameTemplate: name, range };
  return copy;
}

/**
 * Clicks the clip `id` on the timeline, opening the groups its track is in first: the skin's and
 * the widgets' groups start collapsed, so their member tracks are opened. One closed group is
 * looked for and pressed in the page in one step: the timeline draws its rows again as a group
 * opens, so a button counted a moment ago may already be gone. `click` is how the clip is clicked
 * (the modifier keys, and where in the clip: a short clip may have a transition over its middle).
 */
export async function clickClip(
  page: Page,
  id: string,
  click: Parameters<Locator['click']>[0] = {},
): Promise<void> {
  const clip = page.locator(`[data-clip="${id}"]`).first();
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
  await clip.click(click);
  // The inspector is drawn on the next frame: until then it is the previous selection's.
  await waitForInspector(page);
}

/**
 * Selects the clip `id` as a user does from the timeline: it is clicked; resolves once the
 * clip's panel is drawn (its Transform rows).
 */
export async function selectClip(page: Page, id: string): Promise<void> {
  await clickClip(page, id);
  await waitForInspector(page);
  await page.waitForSelector('[data-studio="inspector"] [data-field="prop-opacity"]');
}

/**
 * Selects the clip `id` and has its box on the monitor: the playhead is put in the middle of the
 * clip first (the monitor shows the box of a selected clip only while the playhead is in it).
 */
export async function selectClipOnMonitor(page: Page, id: string): Promise<void> {
  const clip = await savedElementClip(page, id);
  const ruler = await rulerBox(page);
  await page.mouse.click(
    await xOfTime(page, clip.start + clip.duration / 2),
    ruler.y + ruler.height / 2,
  );
  await selectClip(page, id);
  await page.waitForSelector('[data-studio="selection"]:not([hidden])');
}

/** The ids of the element clips of `type` the project the page keeps has, in time line order. */
export async function savedClipIdsOfType(page: Page, type: ElementClip['type']): Promise<string[]> {
  return (await savedElementClips(page)).filter((clip) => clip.type === type).map((c) => c.id);
}

/** The element clip `id` as the project the page keeps has it; throws when it has none. */
export async function savedElementClip(page: Page, id: string): Promise<ElementClip> {
  const found = (await savedElementClips(page)).find((clip) => clip.id === id);
  if (found === undefined) throw new Error('The element has no clip');
  return found;
}
