// End-to-end check of what a layout preset takes from the studio and what a new project starts
// with. In the studio of one play a video element is added and its clip taken off the time line,
// the health bar is dragged on the monitor, and the look is saved as a layout preset with its
// video clip taken off. A new project of another difficulty (never opened) then starts from that
// layout preset: the video is nowhere (not the element, not its file), the health bar is where it
// was dragged to, in the studio and in the player with the studio closed. A video whose track is
// hidden is saved as hidden, with its file.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ExportJob, StoredLayoutPreset } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { waitForInspector } from './inspector.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { stillBox, waitForStableLayout } from './layout.ts';
import { waitForPlayback } from './player.ts';
import { savedProject, savedProjectWhen, layoutPresetNamed } from './saved.ts';
import {
  addMediaElement,
  playerJob,
  savedElementClips,
  selectClipOnMonitor,
} from './studio-elements.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { makeVideo } from './test-videos.ts';
import { saveShot } from './shots.ts';
import { startNewProjectsFrom } from './settings-start-rows.ts';

const FIRST = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';
const SECOND = 'Synthetic Artist - Synthetic Song (Test Mapper) [Second].osu';
const SAVE = 'dialog[data-dialog="layout-preset-save"]';
/** The health bar of the skin: the element the monitor drags. */
const BAR = 'health';

let launched: LaunchedApp;
let page: Page;
let video = '';

/** Whether the player's element `id` (a look's key: a JSON list starting with the type, or `playfield`) is of `type`. */
const isOfType = (id: string, type: string): boolean => id === type || id.startsWith(`["${type}",`);

/** The player's picture as it is drawn of the (first) element of `type` (the test build's hook). */
async function drawn(type: string) {
  const state = await waitForPlayback(page, () => true);
  const found = state.elements.find((element) => isOfType(element.id, type));
  if (found === undefined) throw new Error(`The player draws no ${type}`);
  return found;
}

/** The element clips of `timeline` that `pick` takes. */
function clipsOf(timeline: EditTimeline, pick: (clip: ElementClip) => boolean): ElementClip[] {
  return elementClipsOf(timeline).filter(pick);
}

const ofType = (type: string) => (clip: ElementClip) => clip.type === type;

/** A screenshot of the page at 1920×1080, the window it is otherwise run at put back. */
async function shotAtFullHd(name: string): Promise<void> {
  const before = page.viewportSize()!;
  await page.setViewportSize({ width: 1920, height: 1080 });
  await waitForStableLayout(page, ['.playback-stage canvas']);
  await saveShot(page, name);
  await page.setViewportSize(before);
  await waitForStableLayout(page, ['.playback-stage canvas']);
}

/** Opens Auto on difficulty `file` in the player, paused. */
async function openPlay(file: string): Promise<void> {
  if (await page.isVisible('.playback')) await page.click('[data-tip="Back to the library"]');
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click(`[data-difficulty="${file}"]`);
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, (now) => now.playing);
  await page.keyboard.press('Space');
  await waitForPlayback(page, (now) => !now.playing);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  const videos = path.join(launched.tempDir, 'videos');
  await mkdir(videos, { recursive: true });
  makeVideo(
    path.join(videos, 'Colours.mp4'),
    ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'],
    ['-c:a', 'aac'],
  );
  const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Synthetic Song.osz');
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    makeZip([
      { name: FIRST, data: syntheticOsuFile('click.wav') },
      { name: SECOND, data: syntheticOsuFile('click.wav', 'Second') },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  await answerImportDialog(launched.app, [archive]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('a layout preset saved with a video', () => {
  let bar: { x: number; y: number; width: number; height: number };
  let moved: { x: number; y: number; width: number; height: number };
  let stored: StoredLayoutPreset;

  it('moves the health bar in the studio and the player draws it there', async () => {
    await openPlay(FIRST);
    bar = (await drawn(BAR)).box;
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    video = await addMediaElement(launched, path.join(launched.tempDir, 'videos', 'Colours.mp4'));
    // Its clip is taken off the time line: nothing of it shows.
    await page.click(`[data-clip="${video}"]`);
    await page.keyboard.press('Delete');
    await savedProjectWhen(
      page,
      (saved) => clipsOf(saved.project.timeline, (clip) => clip.id === video).length === 0,
    );
    // The health bar is dragged on the monitor.
    await selectClipOnMonitor(page, (await savedElementClips(page)).find(ofType(BAR))!.id);
    const box = await stillBox(page.locator('[data-studio="selection"]'));
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.keyboard.down('Alt');
    await page.mouse.move(from.x + 120, from.y + 90, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await savedProjectWhen(page, (saved) => {
      const clips = clipsOf(saved.project.timeline, ofType(BAR));
      return clips.some((entry) => JSON.stringify(entry.transform.position.value) !== '[0,0]');
    });
    // Back to the player: it draws the bar where the studio has it.
    await page.click('[data-player="studio"]');
    await page.waitForSelector('.playback:not([data-studio])');
    await waitForStableLayout(page, ['.playback-stage canvas']);
    moved = (await drawn(BAR)).box;
    expect(Math.abs(moved.x - bar.x) + Math.abs(moved.y - bar.y)).toBeGreaterThan(50);
    await shotAtFullHd('layout-preset-save-player-moved');
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
  });

  it('saves the look as a layout preset, its video clip deleted', async () => {
    await page.click('[data-tab="layouts"]');
    await page.click('[data-studio="save-layout-preset"]');
    await page.waitForSelector(`${SAVE}[open]`);
    await page.fill(`${SAVE} [data-field="layout-preset-name"]`, 'Moved bar');
    await page.click(`${SAVE} [data-action="confirm"]`);
    await page.waitForSelector(SAVE, { state: 'detached' });
    stored = await layoutPresetNamed(page, 'Moved bar');
    // Saving does not choose it: new projects are told to start from it.
    await startNewProjectsFrom(page, `layoutPreset:${stored.id}`);
    const { parts, assets } = stored.layoutPreset;
    // Not the element, not its file, not a clip of it.
    expect(
      parts.tracks!.video.some(
        (track) => 'clips' in track && track.clips.some((clip) => clip.type === 'video'),
      ),
    ).toBe(false);
    expect(assets.map((asset) => asset.name)).not.toContain('Colours.mp4');
    // The dragged bar is in it.
    expect(JSON.stringify(parts.tracks)).toContain(BAR);
  });

  describe('a new project of another difficulty, from that layout preset', () => {
    let job: ExportJob;

    it('is as the studio had it, without the video', async () => {
      await openPlay(SECOND);
      await page.keyboard.press('KeyE');
      await page.waitForSelector('.playback[data-studio]');
      expect(await page.textContent('[data-studio="status"]')).toContain('Moved bar');
      job = await playerJob(page);
      expect(elementClipsOf(job.timeline).some(ofType('video'))).toBe(false);
      expect(job.look.assets.map((asset) => asset.name)).not.toContain('Colours.mp4');
      const there = clipsOf(job.timeline, ofType(BAR));
      const was = clipsOf((await savedProject(page)).project.timeline, ofType(BAR));
      expect(there.length).toBeGreaterThan(0);
      expect(JSON.stringify(there[0]!.transform)).toBe(JSON.stringify(was[0]!.transform));
      await waitForStableLayout(page, ['.preview-canvas']);
      await saveShot(page, 'layout-preset-save-new-studio');
    });

    it('is drawn by the player, with the studio closed, as the studio has it', async () => {
      await page.click('[data-player="studio"]');
      await page.waitForSelector('.playback:not([data-studio])');
      await waitForStableLayout(page, ['.playback-stage canvas']);
      const now = (await drawn(BAR)).box;
      expect(now).toEqual(moved);
      expect(
        (await waitForPlayback(page, () => true)).elements.some((e) => isOfType(e.id, 'video')),
      ).toBe(false);
      await shotAtFullHd('layout-preset-save-new-player');
    });
  });

  it('saves a video whose track is hidden as hidden, with its file', async () => {
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    const another = await addMediaElement(
      launched,
      path.join(launched.tempDir, 'videos', 'Colours.mp4'),
    );
    const saved = await savedProjectWhen(
      page,
      (project) => clipsOf(project.project.timeline, (clip) => clip.id === another).length > 0,
    );
    const track = saved.project.timeline.video.find((entry) =>
      entry.clips.some((clip) => clip.id === another),
    )!;
    const eye = `[data-act="hide"][data-track="${track.id}"]`;
    await page.click(eye);
    await page.waitForSelector(`${eye}[aria-pressed="true"]`);
    await page.click('[data-tab="layouts"]');
    await page.click('[data-studio="save-layout-preset"]');
    await page.waitForSelector(`${SAVE}[open]`);
    await page.fill(`${SAVE} [data-field="layout-preset-name"]`, 'Hidden video');
    // A layout preset is saved whole: the dialog has no tick to leave the video out.
    await page.click(`${SAVE} [data-action="confirm"]`);
    await page.waitForSelector(SAVE, { state: 'detached' });
    const { parts, assets } = (await layoutPresetNamed(page, 'Hidden video')).layoutPreset;
    const kept = parts.tracks!.video.flatMap((entry) =>
      'clips' in entry && entry.clips.some((clip) => clip.type === 'video') ? [entry] : [],
    );
    expect(kept).toHaveLength(1);
    expect(kept[0]!.disabled).toBe(true);
    expect(assets.map((asset) => asset.name)).toContain('Colours.mp4');
  });

  it('draws the play where its clip puts it, scaled and moved, in the player with the studio closed', async () => {
    // The studio is open on the play of the second difficulty.
    const timeline = (await savedProject(page)).project.timeline;
    const play = timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'playfield')!;
    const field = async (name: string, value: number): Promise<void> => {
      await page.fill(`[data-field="${name}"]`, String(value));
      await page.keyboard.press('Enter');
    };
    // The playhead is where the play is, so that the inspector shows the clip's fields.
    await page.click(`[data-clip="${play.id}"]`);
    await waitForInspector(page);
    await page.waitForSelector('[data-field="prop-scale"]');
    await page.click('[data-player="studio"]');
    await page.waitForSelector('.playback:not([data-studio])');
    await waitForStableLayout(page, ['.playback-stage canvas']);
    const rest = (await drawn('playfield')).box;
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await page.click(`[data-clip="${play.id}"]`);
    await waitForInspector(page);
    await page.waitForSelector('[data-field="prop-scale"]');
    await field('prop-scale', 50);
    await field('prop-position-x', 200);
    await field('prop-position-y', 100);
    await savedProjectWhen(page, (saved) => {
      const clip = saved.project.timeline.video
        .flatMap((track) => track.clips)
        .find((entry) => entry.id === play.id);
      return clip?.kind === 'playfield' && clip.transform.scale.value === 0.5;
    });
    await page.click('[data-player="studio"]');
    await page.waitForSelector('.playback:not([data-studio])');
    await waitForStableLayout(page, ['.playback-stage canvas']);
    // The playfield of the player: half the size about its centre, moved by (200, 100).
    const moved = (await drawn('playfield')).box;
    expect(moved.width).toBeCloseTo(rest.width / 2, 3);
    expect(moved.height).toBeCloseTo(rest.height / 2, 3);
    expect(moved.x + moved.width / 2).toBeCloseTo(rest.x + rest.width / 2 + 200, 3);
    expect(moved.y + moved.height / 2).toBeCloseTo(rest.y + rest.height / 2 + 100, 3);
    await shotAtFullHd('layout-preset-save-player-scaled-play');
  });
});
