// End-to-end check, on real plays (local data), that a new project starts from the layout preset
// chosen last and never from the look of another project, and that a project that exists does
// not depend on its layout preset. A layout preset "Base" is saved from the studio of a first play (a video
// with its sound, a text); that play's layout and time line are then edited. A second play never
// opened is laid out as the layout preset was saved, not as the first one was edited. In the first
// play the layout preset is deleted: the project, with its media file, is as it was after reopening,
// the Layouts tab says the layout preset is gone and "Save to layout preset" opens the save dialog; a third
// play never opened starts from the default look and says why. Screenshots (1920×1080 and
// 1280×720) go to test-results/e2e (and ORD_PROJECT_START_SHOTS, when set).
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { PlacedElement, StoredLayoutPreset } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../test-support/local-data.ts';
import { importRealPlays } from './export-run.ts';
import type { ImportedPlay } from './export-run.ts';
import { invoke, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { waitForPlayback } from './player.ts';
import { addElement, choosePicture, placeElement, selectElement } from './studio-elements.ts';
import { savedWhen } from './timeline-parts.ts';
import { makeVideo } from './test-videos.ts';
import { flushSaves, savedPrefs } from './saved.ts';

interface ManifestReplay {
  replayFile: string;
  client: string;
  osuPath: string;
}

const SHOTS = process.env.ORD_PROJECT_START_SHOTS;
const SIZES = [
  { width: 1920, height: 1080 },
  { width: 1280, height: 720 },
] as const;

let launched: LaunchedApp;
let page: Page;

/** Both window sizes of the page as it is, screenshotted. */
async function shot(name: string): Promise<void> {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await waitForStableLayout(page, ['.playback-stage canvas']);
    const file = `${name}-${size.width}x${size.height}.png`;
    await page.screenshot({ path: path.join(screenshotDir, file) });
    if (SHOTS) {
      await mkdir(SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(SHOTS, file) });
    }
  }
  await page.setViewportSize(SIZES[0]);
}

/** Returns to the library and opens the studio of `play`'s replay, paused. */
async function openStudio(play: ImportedPlay): Promise<void> {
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
}

interface Stored {
  layout: { elements: PlacedElement[] };
  timeline: EditTimeline;
  layoutPresetId: string | null;
}

/**
 * The project the page keeps for `play`'s replay: its file, or while a play that was not changed
 * has none, the project as the studio of that play has it.
 */
async function stored(play: ImportedPlay): Promise<Stored> {
  // The replay is named by the hash of its file, the same in every source.
  const hash = play.replay.id.slice(play.replay.id.indexOf(':') + 1);
  const isThis = (plays: readonly { kind: string; hash?: string }[] | undefined): boolean =>
    plays?.some((entry) => entry.kind === 'replay' && entry.hash === hash) ?? false;
  await flushSaves(page);
  const latest = (await invoke(page, 'projects.list', {})).find((entry) =>
    isThis(entry.meta?.plays),
  );
  const found = latest === undefined ? null : await invoke(page, 'projects.get', { id: latest.id });
  if (found?.status === 'ok') return found.project as Stored;
  const live = await page.evaluate(() => window.__ordTestProject?.() ?? null);
  if (live !== null && isThis(live.meta.plays)) return live.project as Stored;
  throw new Error(`The project of replay ${hash} is not saved`);
}

/** Waits until `play`'s project is there to read (the studio of the play has made it). */
async function keptProject(play: ImportedPlay): Promise<Stored> {
  await expect
    .poll(() =>
      stored(play).then(
        () => true,
        () => false,
      ),
    )
    .toBe(true);
  return stored(play);
}

const textOf = (elements: readonly PlacedElement[], id: string) =>
  elements.find((element) => element.id === id)!;

const SAVE = 'dialog[data-dialog="layout-preset-save"]';

describeWithLocalData(
  'New projects start from the chosen layout preset (local data)',
  [LOCAL_FILES.replaySetR1Manifest, LOCAL_FILES.stableInstall],
  () => {
    describeWithFfmpeg('project start', () => {
      let first: ImportedPlay;
      let second: ImportedPlay;
      let third: ImportedPlay;
      let video = '';
      let text = '';
      let base: StoredLayoutPreset;

      beforeAll(async () => {
        const r1 = localPath(LOCAL_FILES.replaySetR1Manifest);
        const songs = path.join(localPath(LOCAL_FILES.stableInstall), 'Songs');
        const manifest = JSON.parse(readFileSync(r1, 'utf8')) as { replays: ManifestReplay[] };
        // Three plays of three different beatmaps.
        const plays: ManifestReplay[] = [];
        for (const replay of manifest.replays.filter((entry) => entry.client === 'stable')) {
          if (!plays.some((entry) => entry.osuPath === replay.osuPath)) plays.push(replay);
        }
        expect(plays.length).toBeGreaterThanOrEqual(3);
        launched = await launchApp();
        page = launched.page;
        await page.setViewportSize(SIZES[0]);
        const imported = await importRealPlays(
          launched,
          plays.slice(0, 3).map((replay) => ({
            replayFile: path.join(path.dirname(r1), replay.replayFile),
            beatmapFile: path.join(songs, replay.osuPath),
          })),
        );
        [first, second, third] = [imported[0]!, imported[1]!, imported[2]!];
        await mkdir(screenshotDir, { recursive: true });
        const videos = path.join(launched.tempDir, 'videos');
        await mkdir(videos, { recursive: true });
        makeVideo(
          path.join(videos, 'Colours.mp4'),
          ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'],
          ['-c:a', 'aac'],
        );
        await openStudio(first);
        video = await addElement(page, 'video');
        await choosePicture(launched.app, page, path.join(videos, 'Colours.mp4'), 'Colours.mp4');
        await page.click('[data-select="option-audio"] .select__btn');
        await page.click('[data-select="option-audio"] [data-value="mix"]');
        text = await addElement(page, 'text');
        await savedWhen(page, (timeline) =>
          [video, text].every((id) =>
            timeline.video.some((track) =>
              track.clips.some((clip) => clip.kind === 'element' && clip.elementId === id),
            ),
          ),
        );
        // The look so far is saved as the layout preset "Base", which makes it the one chosen.
        await page.click('[data-tab="layouts"]');
        await page.click('[data-studio="save-layout-preset"]');
        await page.waitForSelector(`${SAVE}[open]`);
        await page.fill(`${SAVE} [data-field="layout-preset-name"]`, 'Base');
        await page.click(`${SAVE} [data-action="confirm"]`);
        await page.waitForSelector(SAVE, { state: 'detached' });
        base = (await invoke(page, 'layoutPresets.list', {})).find(
          (entry) => entry.layoutPreset.manifest.name === 'Base',
        )!;
        expect(base).toBeDefined();
      }, 300_000);

      afterAll(async () => {
        await launched?.close();
      });

      /** The element `id` of the layout preset's layout. */
      const inPreset = (id: string) => textOf(base.layoutPreset.parts.layout!.elements, id);

      it('edits the first play: the text moves and its clip is deleted, which takes it out of the layout', async () => {
        await selectElement(page, text);
        await placeElement(page, text, 111, 222);
        const before = await stored(first);
        expect(textOf(before.layout.elements, text).rect).toMatchObject({ x: 111, y: 222 });
        const clip = before.timeline.video
          .flatMap((track) => track.clips)
          .find((entry) => entry.kind === 'element' && entry.elementId === text)!;
        await page.click(`[data-clip="${clip.id}"]`);
        await page.keyboard.press('Delete');
        await savedWhen(
          page,
          (timeline) =>
            !timeline.video.some((track) => track.clips.some((entry) => entry.id === clip.id)),
        );
        // With its last clip the element left the layout (it is not "in the video" any more).
        const edited = await stored(first);
        expect(edited.layout.elements.some((element) => element.id === text)).toBe(false);
        expect(inPreset(text).rect).not.toMatchObject({ x: 111, y: 222 });
      });

      it('lays a play never opened out as the layout preset was saved, not as the first one was edited', async () => {
        await openStudio(second);
        const project = await keptProject(second);
        expect(project.layoutPresetId).toBe(`layoutPreset:${base.id}`);
        expect(textOf(project.layout.elements, text).rect).toEqual(inPreset(text).rect);
        // The text's clip, deleted in the first play, is on the second one's time line.
        expect(
          project.timeline.video.some((track) =>
            track.clips.some((clip) => clip.kind === 'element' && clip.elementId === text),
          ),
        ).toBe(true);
        // The video's sound is linked to it, as saved.
        expect(project.timeline.links.length).toBeGreaterThan(0);
        const status = await page.textContent('[data-studio="status"]');
        expect(status).toContain('Base');
        expect(status).not.toContain('edited');
        await shot('project-start-second');
      });

      it('keeps the first play as it was edited when it is opened again', async () => {
        await openStudio(first);
        const project = await stored(first);
        expect(project.layout.elements.some((element) => element.id === text)).toBe(false);
        expect(await page.textContent('[data-studio="status"]')).toContain('edited');
      });

      it('leaves a project as it is when its layout preset is deleted, and says so', async () => {
        const before = await stored(first);
        const files = JSON.stringify(await invoke(page, 'assets.list', {}));
        expect(files).toContain('Colours.mp4');
        await page.click('[data-tab="layouts"]');
        await page.click(`[data-layout-preset-menu="${base.id}"]`);
        await page.click('[data-item="delete"]');
        await page.click('dialog[data-dialog="confirm-delete"] [data-action="confirm"]');
        await page.waitForSelector('[data-studio="layout-preset-unavailable"]');
        expect(await page.textContent('[data-studio="status"]')).toContain(
          'Layout preset not available',
        );
        await shot('project-start-deleted');
        expect(await invoke(page, 'layoutPresets.list', {})).toEqual([]);
        // Out of the studio and in again: the look, the time line and the media are as they were.
        await openStudio(first);
        await page.click('[data-tab="layouts"]');
        await page.waitForSelector('[data-studio="layout-preset-unavailable"]');
        expect(await stored(first)).toEqual(before);
        expect(JSON.stringify(await invoke(page, 'assets.list', {}))).toContain('Colours.mp4');
        // Saving offers a new layout preset: the save dialog, with a name to give.
        await page.click(
          '[data-studio="layout-preset-unavailable"] [data-studio="save-to-layout-preset"]',
        );
        await page.waitForSelector(`${SAVE}[open]`);
        expect(await page.isVisible(`${SAVE} [data-field="layout-preset-name"]`)).toBe(true);
        await page.keyboard.press('Escape');
        await page.waitForSelector(SAVE, { state: 'detached' });
      });

      it('starts a play never opened from Default, telling the layout preset is gone', async () => {
        await openStudio(third);
        const project = await keptProject(third);
        expect(project.layoutPresetId).toBeNull();
        expect(project.layout.elements.some((element) => element.id === text)).toBe(false);
        await page.waitForFunction(() =>
          [...document.querySelectorAll('.toast')].some((toast) =>
            toast.textContent?.includes(
              'The layout preset ‘Base’ is not available (deleted or unreadable); the new project starts from Default',
            ),
          ),
        );
        // Told once: the choice is forgotten, so the next new project starts from Default silently.
        expect((await savedPrefs(page)).selectedLayoutPreset ?? null).toBeNull();
        await shot('project-start-third');
        expect(launched.consoleErrors).toEqual([]);
      });
    });
  },
);
