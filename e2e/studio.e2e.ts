// End-to-end check of the studio on a synthetic map of about 40 s with a break, played by Auto:
// E opens it around the picture (library, inspector, timeline) and closes it again; a clip
// is selected and moved on the monitor (Esc takes a drag back), nudged with the arrows, given
// another style and option in the inspector; a preset is applied and marked edited after a
// change; S splits the playfield clip at the playhead, a clip edge is trimmed, a clip deleted; Ctrl+Z / Ctrl+Shift+Z undo and redo; the whole video is played with P and
// paused with Esc; the Showcase preset is applied with every element in its own style and its
// key trail selected, and the map info bar, hidden, is added back from the elements. Every step
// is checked in the export job the player queues (the render window is stood in for, as in
// export.e2e.ts), so that what the studio shows is what is exported.
// Screenshots of each state go to test-results/e2e.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  BUILTIN_LAYOUT_PRESETS,
  DEFAULT_BOARD_QUERY,
  boardQueryToOptions,
  layoutPresetChanges,
} from '@ord/core';
import type { ExportJob, ExportWork, IpcResult, SceneKind } from '@ord/core';
import {
  cardClipsOf,
  elementClipsOf,
  primaryPlayfieldLook,
  timelineStructure,
} from '@ord/core/edit';
import type { EditTimeline, ElementClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import type { PlaybackSnapshot } from './player.ts';
import { selectClip } from './studio-elements.ts';
import { clickTrackWav } from './synthetic-map.ts';
import { currentParts } from '../packages/web/src/layout-presets/layout-preset-look.ts';
import type { Prefs } from '../packages/web/src/prefs/prefs.ts';
import { effectivePrefs, savedProject as lastProject, savedProjectWhen } from './saved.ts';
import { rulerBox, selectClipAndShow } from './timeline-parts.ts';
import { saveShot } from './shots.ts';
import { stillBox } from './layout.ts';
import { quietFor } from './timing.ts';

/** How long the page is watched for something that must not happen (a longer time is only safer). */
const QUIET_MS = 300;

let launched: LaunchedApp;
let page: Page;
let _range: PlaybackSnapshot['range'];

/** Circles every 400 ms from 1 s to 40 s, with a break from 18 s to 24 s. */
function longOsuFile(): string {
  const hitObjects: string[] = [];
  for (let time = 1000; time <= 40_000; time += 400) {
    if (time > 17_000 && time < 24_000) continue;
    const k = hitObjects.length;
    hitObjects.push(`${80 + ((k * 97) % 350)},${80 + ((k * 61) % 220)},${time},1,0`);
  }
  return osuFile({
    general: { AudioFilename: 'click.wav', AudioLeadIn: 0, Mode: 0 },
    metadata: {
      Title: 'Studio Song',
      Artist: 'Synthetic Artist',
      Creator: 'Test Mapper',
      Version: 'Long',
    },
    difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 8 },
    events: ['2,18000,24000'],
    timingPoints: ['0,500,4,1,0,70,1,0'],
    hitObjects,
  });
}

const shot = (name: string): Promise<unknown> =>
  saveShot(page, name, { stable: ['.playback-stage canvas', '[data-studio="timeline"]'] });

/** The project the page keeps for the play (its storage), as the studio last saved it. */
async function savedProject(): Promise<{
  timeline: EditTimeline;
  layoutPresetId: string | null;
  scenes: Record<SceneKind, { styleId: string; options: Record<string, unknown> }[]>;
}> {
  return (await lastProject(page)).project as never;
}

/** The first element clip of `type` in `timeline`. */
function clipOfType(timeline: EditTimeline, type: ElementClip['type']): ElementClip {
  const found = elementClipsOf(timeline).find((clip) => clip.type === type);
  if (found === undefined) throw new Error(`The time line has no ${type} clip`);
  return found;
}

/** Whether the status line marks the project as modified from its layout preset. */
const markedModified = (): Promise<boolean> =>
  page.locator('[data-studio="status"] .studio-modified-badge').isVisible();

/** What differs between the built-in preset `id` and the project (for a failure message). */
async function whyModified(project: { timeline: EditTimeline }, id: string): Promise<string> {
  const prefs = (await effectivePrefs(page)) as never as Prefs;
  const skins = await invoke(page, 'library.listSkins', {});
  const full = (await lastProject(page)).project as never as Parameters<
    typeof currentParts
  >[0]['project'];
  const skin = skins.find((entry) => entry.id === primaryPlayfieldLook(full.timeline).skinId);
  const frameMs = 1000 / prefs.export.video.fps;
  const now = currentParts({
    project: full,
    prefs,
    skinName: skin?.name ?? null,
    // A built-in preset keeps no rules: the settings' are what the project is read against.
    rules: { base: prefs.export.timeline, failed: false },
    frameMs,
  });
  const preset = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === id)!;
  return JSON.stringify(
    layoutPresetChanges(preset.parts, now, {
      structure: timelineStructure(project.timeline),
      frameMs,
    }),
  );
}

/** Calls a render window channel from the main process, as the render window would. */
async function worker<T>(channel: string, request: Record<string, unknown>): Promise<T> {
  const result = (await launched.app.evaluate(
    (_electron, [name, body]) =>
      (
        globalThis as unknown as {
          ordTestExportWorker: (channel: string, request: unknown) => Promise<unknown>;
        }
      ).ordTestExportWorker(name, body),
    [channel, request] as const,
  )) as IpcResult<T>;
  if (!result.ok) throw new Error(`${channel}: ${result.error.code} ${result.error.message}`);
  return result.value;
}

/** Queues an export of what the player shows and returns the job the render window would get. */
async function exportedJob(): Promise<ExportJob> {
  await page.keyboard.press('Control+KeyE');
  await page.waitForSelector('dialog[data-dialog="export"][open]');
  await page.click('#export-start');
  await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
  const work = await worker<ExportWork | null>('exportWorker.next', {});
  expect(work).not.toBeNull();
  await worker('exportWorker.fail', { id: work!.id, message: 'Stopped by the test.' });
  return work!.job;
}

/** Selects the first clip of the element type `type` on the timeline. */
async function selectLayer(type: ElementClip['type']): Promise<void> {
  await selectClip(page, clipOfType((await savedProject()).timeline, type).id);
}

/** The play's clip on the playfield track: where it is in the video and which beatmap time it shows. */
async function mainPlay(): Promise<{ start: number; inPoint: number; clockRate: number }> {
  const { timeline } = await savedProject();
  const clip = timeline.video
    .find((track) => track.id === 'playfield')!
    .clips.find((entry) => entry.kind === 'playfield');
  if (clip?.kind !== 'playfield') throw new Error('The playfield track has no play');
  return { start: clip.start, inPoint: clip.inPoint, clockRate: timeline.clockRate };
}

/** The point of the ruler at video time `ms`. */
async function videoPoint(ms: number): Promise<{ x: number; y: number }> {
  const ruler = await rulerBox(page);
  const scale = Number(await page.locator('[data-studio="lanes"]').getAttribute('data-px-per-ms'));
  return { x: ruler.x + ms * scale, y: ruler.y + ruler.height / 2 };
}

/** The point of the ruler at beatmap time `time`. */
async function rulerPoint(time: number): Promise<{ x: number; y: number }> {
  const play = await mainPlay();
  return videoPoint(play.start + (time - play.inPoint) / play.clockRate);
}

/** Moves the playhead to beatmap time `time` with a click on the ruler; the playback pauses there. */
async function seek(time: number): Promise<void> {
  const point = await rulerPoint(time);
  await page.mouse.click(point.x, point.y);
  await waitForPlayback(page, (state) => !state.playing && Math.abs(state.time - time) < 150);
}

/** How many playfield clips the playfield track has. */
const mainPlays = (): Promise<number> =>
  page.locator('[data-lane="playfield"] [data-kind="playfield"]').count();

beforeAll(async () => {
  launched = await launchApp(undefined, () => ({ ORD_TEST_EXPORT_WORKER: '1' }));
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Studio Song.osz');
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    makeZip([
      { name: 'Synthetic Artist - Studio Song (Test Mapper) [Long].osu', data: longOsuFile() },
      { name: 'click.wav', data: clickTrackWav(46_000), deflate: true },
    ]),
  );
  await answerImportDialog(launched.app, [archive]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  const state = await waitForPlayback(page, (now) => now.playing);
  _range = state.range;
  await page.keyboard.press('Space');
  await waitForPlayback(page, (now) => !now.playing);
});

afterAll(async () => {
  await launched?.close();
});

describe('the studio', () => {
  it('opens with E around the picture and closes with the Playback view button', async () => {
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    expect(await page.textContent('[data-player="studio"]')).toBe('Playback view');
    expect(await page.getAttribute('[data-player="studio"] svg', 'data-icon')).toBe('monitor-play');
    for (const part of ['library', 'inspector', 'timeline', 'monitor']) {
      expect(await page.isVisible(`[data-studio="${part}"]`)).toBe(true);
    }
    // The picture sits between the library and the inspector, above the timeline.
    const view = (await page.locator('.playback-view').boundingBox())!;
    const library = (await page.locator('.studio-lib').boundingBox())!;
    const inspector = (await page.locator('.studio-insp').boundingBox())!;
    const timeline = (await page.locator('[data-studio="timeline"]').boundingBox())!;
    expect(view.x).toBeGreaterThanOrEqual(library.x + library.width);
    expect(inspector.x).toBeGreaterThanOrEqual(view.x + view.width);
    expect(timeline.y).toBeGreaterThanOrEqual(view.y + view.height);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    // The program: the intro cards, the whole play and the results.
    expect(await mainPlays()).toBe(1);
    expect(await page.locator('[data-lane="cards"] [data-kind="scene"]').count()).toBe(3);
    await shot('studio-open');
    await page.click('[data-player="studio"]');
    await page.waitForSelector('.playback:not([data-studio])');
    expect(await page.isVisible('[data-studio="timeline"]')).toBe(false);
    expect(await page.getAttribute('[data-player="studio"] svg', 'data-icon')).toBe('scissors');
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
  });

  /** The position of the (first) clip of element type `type` in the project the page keeps. */
  async function clipPosition(type: ElementClip['type']): Promise<[number, number]> {
    return clipOfType((await savedProject()).timeline, type).transform.position.value;
  }

  it('selects and moves a clip on the monitor; Esc takes a drag back; the arrows nudge', async () => {
    await seek(10_000);
    await selectLayer('pp');
    await page.waitForSelector('[data-studio="selection"]:not([hidden])');
    const before = await clipPosition('pp');
    const box = await stillBox(page.locator('[data-studio="selection"]'));
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    // A drag taken back with Esc changes nothing.
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x - 60, from.y + 40, { steps: 5 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await page.isVisible('[data-studio="selection"]')).toBe(true);
    expect(await clipPosition('pp')).toEqual(before);
    // A real move, without snapping (Alt, held once the button is down: Alt in the click picks
    // the clip beneath). The press is on the spot of the drag taken back: it drags the clip
    // selected, not the layer under it.
    const spot = from;
    await page.mouse.move(spot.x, spot.y);
    await page.mouse.down();
    await page.keyboard.down('Alt');
    await page.mouse.move(spot.x - 150, spot.y + 100, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    const moved = await clipPosition('pp');
    // 150 CSS px of a monitor narrower than 1920 is more than 150 reference px.
    expect(moved[0]).toBeLessThan(before[0] - 150);
    expect(moved[1]).toBeGreaterThan(before[1] + 100);
    // The arrows move it by 1 px, Shift by 10, while the monitor has the keyboard.
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowDown');
    await savedProjectWhen(page, (saved) => {
      const [px, py] = clipOfType(saved.project.timeline, 'pp').transform.position.value;
      return Math.abs(px - (moved[0] + 1)) < 0.01 && Math.abs(py - (moved[1] + 10)) < 0.01;
    });
    // The safe areas show over the picture while their button is on.
    await page.click('[data-studio="safe"]');
    expect(await page.isVisible('[data-studio="safe-areas"]')).toBe(true);
    await shot('studio-moved');
    await page.click('[data-studio="safe"]');
    expect(await page.isVisible('[data-studio="safe-areas"]')).toBe(false);
  });

  it('changes an element’s style and option in the inspector', async () => {
    await selectLayer('score');
    await page.click('[data-style="builtin:score.classic"]');
    await page.waitForSelector('[data-style="builtin:score.classic"][aria-pressed="true"]');
    expect(clipOfType((await savedProject()).timeline, 'score').styleId).toBe(
      'builtin:score.classic',
    );
    await selectLayer('leaderboard');
    await page.fill('[data-field="option-rows"]', '8');
    await page.press('[data-field="option-rows"]', 'Enter');
    await savedProjectWhen(
      page,
      (saved) => clipOfType(saved.project.timeline, 'leaderboard').options.rows === 8,
    );
    await shot('studio-inspector');
    const job = await exportedJob();
    expect(clipOfType(job.timeline, 'score').styleId).toBe('builtin:score.classic');
    expect(clipOfType(job.timeline, 'leaderboard').options.rows).toBe(8);
    expect(clipOfType(job.timeline, 'pp').transform).toEqual(
      clipOfType((await savedProject()).timeline, 'pp').transform,
    );
  });

  it('applies a preset, and marks it edited after a change', async () => {
    await page.click('[data-tab="layouts"]');
    await page.click('[data-layout-preset="builtin:no-hud"]');
    await page.waitForSelector('[data-layout-preset="builtin:no-hud"][aria-pressed="true"]');
    let project = await savedProject();
    expect(project.layoutPresetId).toBe('builtin:no-hud');
    expect(await markedModified(), await whyModified(project, 'builtin:no-hud')).toBe(false);
    expect(elementClipsOf(project.timeline).some((clip) => clip.type === 'leaderboard')).toBe(
      false,
    );
    expect(await page.textContent('[data-studio="status"]')).toBe('Layout No HUD');
    await shot('studio-layout-presets');
    // The leaderboard and the pp counter come back from the elements, and the preset shows as
    // edited.
    await page.click('[data-tab="elements"]');
    await page.dblclick('[data-add="leaderboard"]');
    await page.dblclick('[data-add="pp"]');
    project = await savedProject();
    await page.waitForSelector('[data-studio="status"] .studio-modified-badge');
    // Each is a track of its own with a clip in the type's default style.
    expect(
      elementClipsOf(project.timeline).filter((clip) => clip.type === 'leaderboard'),
    ).toHaveLength(1);
    expect(elementClipsOf(project.timeline).filter((clip) => clip.type === 'pp')).toHaveLength(1);
    const job = await exportedJob();
    expect(elementClipsOf(job.timeline).map((clip) => [clip.type, clip.styleId])).toEqual(
      elementClipsOf(project.timeline).map((clip) => [clip.type, clip.styleId]),
    );
  });

  it("shows a scene clip's scene on the monitor and changes its style", async () => {
    await selectClipAndShow(page, '[data-clip="results"]');
    await page.waitForSelector('[data-studio="style-picker"]');
    // The preview draws the results in place of the gameplay.
    await page.waitForSelector('[data-studio="monitor"][data-scene="Results"]');
    await page.waitForFunction(() => window.__ordTestPreview?.snapshot().exact === true);
    await shot('studio-scene-results');
    const pressed = (style: string) =>
      `[data-studio="style-picker"] [data-style="${style}"][aria-pressed="true"]`;
    await page.waitForSelector(pressed('builtin:results.arc'));
    await page.click('[data-studio="style-picker"] [data-style="builtin:results.block"]');
    await page.waitForSelector(pressed('builtin:results.block'));
    // Its options are a form made from the style's schema.
    await page.click('[data-studio="inspector"] [data-switch="option-topPlays"]');
    const project = await savedProject();
    // The card clip has the style; the look kept for new cards is not changed by it.
    const results = cardClipsOf(project.timeline).find((card) => card.scene === 'results')!;
    expect({ styleId: results.styleId, options: results.options }).toEqual({
      styleId: 'builtin:results.block',
      options: {
        accent: 'accent',
        topPlays: false,
        ppSource: true,
        credit: true,
        ...boardQueryToOptions(DEFAULT_BOARD_QUERY),
      },
    });
    expect(project.scenes.results[0]!.styleId).toBe('builtin:results.arc');
    await page.waitForSelector('[data-studio="status"] .studio-modified-badge');
    await page.waitForSelector('[data-studio="monitor"][data-scene="Results"]');
    await page.waitForFunction(() => window.__ordTestPreview?.snapshot().exact === true);
    await shot('studio-scene-block');
    // Back to the gameplay: the playhead goes into the play and the monitor shows it again.
    await page.keyboard.press('Escape');
    await seek(10_000);
    await page.waitForSelector('[data-studio="monitor"]:not([data-scene])');
    // The export takes the scenes as the studio left them.
    const job = await exportedJob();
    const exported = cardClipsOf(job.timeline).find((card) => card.scene === 'results')!;
    expect(exported.styleId).toBe('builtin:results.block');
    expect(exported.options.topPlays).toBe(false);
  });

  it('splits at the playhead, trims and deletes a clip, and undoes it all', async () => {
    // Esc drops the selection; with nothing left to cancel it keeps the studio open.
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    expect(await page.isVisible('.playback[data-studio]')).toBe(true);
    expect(await page.isVisible('[data-studio="selection"]')).toBe(false);
    // Split: the clip is selected, the playhead put inside it, Ctrl+K.
    await page.locator('[data-clip="playfield-1"]').click();
    await seek(10_000);
    await page.keyboard.press('Control+KeyK');
    await page.waitForFunction(
      () =>
        document.querySelectorAll('[data-lane="playfield"] [data-kind="playfield"]').length === 2,
    );
    await page.locator('[data-lane="playfield"] [data-kind="playfield"]').nth(1).click();
    await seek(30_000);
    await page.keyboard.press('Control+KeyK');
    await page.waitForFunction(
      () =>
        document.querySelectorAll('[data-lane="playfield"] [data-kind="playfield"]').length === 3,
    );
    // Trim the middle clip's end back to the break's start, from its edge on the timeline.
    const middle = page.locator('[data-lane="playfield"] [data-kind="playfield"]').nth(1);
    const edge = await stillBox(middle.locator('[data-edge="end"]'));
    const to = await rulerPoint(17_000);
    await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x, edge.y + edge.height / 2, { steps: 8 });
    await page.mouse.up();
    let plays = (await savedProject()).timeline.video
      .find((track) => track.id === 'playfield')!
      .clips.filter((clip) => clip.kind === 'playfield');
    expect(plays.map((clip) => (clip.kind === 'playfield' ? clip.outPoint : 0))[1]).toBeCloseTo(
      17_000,
      -3,
    );
    // The last clip, deleted: its time stays empty.
    await page.locator('[data-lane="playfield"] [data-kind="playfield"]').nth(2).click();
    await page.keyboard.press('Delete');
    await page.waitForFunction(
      () =>
        document.querySelectorAll('[data-lane="playfield"] [data-kind="playfield"]').length === 2,
    );
    plays = (await savedProject()).timeline.video
      .find((track) => track.id === 'playfield')!
      .clips.filter((clip) => clip.kind === 'playfield');
    expect(plays).toHaveLength(2);
    expect(await page.locator('[data-lane="playfield"] [data-gap]').count()).toBeGreaterThan(0);
    await shot('studio-timeline');
    const job = await exportedJob();
    const gameplay = job.timeline.video
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'playfield');
    expect(gameplay).toHaveLength(2);
    // The sound is cut with the picture: its clips on the gameplay audio track follow.
    const sound = job.timeline.audio
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'gameplayAudio' && clip.part === 'play');
    expect(sound).toHaveLength(2);
  });

  it('undoes and redoes with Ctrl+Z and Ctrl+Shift+Z, and the export follows', async () => {
    await page.keyboard.press('Control+KeyZ');
    await page.waitForFunction(
      () =>
        document.querySelectorAll('[data-lane="playfield"] [data-kind="playfield"]').length === 3,
    );
    await page.keyboard.press('Control+Shift+KeyZ');
    await page.waitForFunction(
      () =>
        document.querySelectorAll('[data-lane="playfield"] [data-kind="playfield"]').length === 2,
    );
    // Back past the delete, the trim and both splits.
    for (let i = 0; i < 4; i++) await page.keyboard.press('Control+KeyZ');
    await page.waitForFunction(
      () =>
        document.querySelectorAll('[data-lane="playfield"] [data-kind="playfield"]').length === 1,
    );
    const job = await exportedJob();
    const kept = job.timeline.video
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'playfield');
    expect(kept).toHaveLength(1);
    // Undoing the cuts gave back the one clip of the whole replay.
    expect(kept[0]).toMatchObject({
      inPoint: job.timeline.playExtent.start,
      outPoint: job.timeline.playExtent.end,
    });
  });

  it('plays the whole video with P, and Esc pauses it where it is', async () => {
    await seek(5000);
    await page.keyboard.press('KeyP');
    await page.waitForFunction(() => window.__ordTestPreview?.snapshot().playing === true);
    // The video plays from its start, on the sound's clock: its time moves on.
    await page.waitForFunction(() => window.__ordTestPreview!.snapshot().time > 600);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__ordTestPreview?.snapshot().playing === false);
    const paused = await page.evaluate(() => window.__ordTestPreview!.snapshot().time);
    expect(paused).toBeGreaterThan(600);
    // A quiet time: a paused video must not move on.
    await quietFor(QUIET_MS);
    expect(await page.evaluate(() => window.__ordTestPreview!.snapshot().time)).toBe(paused);
    expect(await page.isVisible('.playback[data-studio]')).toBe(true);
  });

  it('applies Showcase with every element in its own style, and offers the map info bar', async () => {
    await page.click('[data-tab="layouts"]');
    await page.click('[data-layout-preset="builtin:showcase"]');
    await page.waitForSelector('[data-layout-preset="builtin:showcase"][aria-pressed="true"]');
    await seek(6000);
    await selectLayer('keys');
    await page.waitForSelector('[data-style="builtin:keys.trail"][aria-pressed="true"]');
    await page.waitForSelector('[data-field="option-speed"]');
    await shot('studio-showcase-trail');
    let job = await exportedJob();
    const preset = (await savedProject()).timeline;
    expect(elementClipsOf(job.timeline).map((clip) => clip.styleId)).toEqual(
      elementClipsOf(preset).map((clip) => clip.styleId),
    );
    expect(clipOfType(job.timeline, 'mapInfo').styleId).toBe('builtin:mapInfo.broadcast');
    // Its clip taken off the time line, the bar is offered by the elements and comes back.
    await selectLayer('mapInfo');
    await page.keyboard.press('Delete');
    await page.click('[data-tab="elements"]');
    await page.dblclick('[data-add="mapInfo"]');
    job = await exportedJob();
    expect(clipOfType(job.timeline, 'mapInfo')).toMatchObject({ type: 'mapInfo', disabled: false });
  });
});
