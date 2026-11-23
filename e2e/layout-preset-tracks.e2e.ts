// End-to-end check of layout presets with tracks, on real plays (local data): in the studio of a
// real replay a video element (with its sound, linked), two texts (one trimmed to a few seconds
// of the play) are added; the save dialog lists the tracks and clips as a tree, says which group
// would be dissolved and which links dropped (screenshots at 1920×1080 and 1280×720), and a
// layout preset saved without a track has neither it nor its link. The full layout preset (with one clip more,
// anchored to the results card) is then applied to a failed play and to a play of another
// beatmap: the structure tracks stay, the HUD covers the replay (up to the fail of the failed
// one), the trimmed text keeps its place relative to the start of the play, and the clip of the
// results card is on the results of both (a failed play has them after its failure effect).
// Screenshots go to test-results/e2e.
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { parseOsr } from '@ord/core';
import type { StoredLayoutPreset } from '@ord/core';
import { clipEnd } from '@ord/core/edit';
import type { EditTimeline, LayoutPresetTracks } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../test-support/local-data.ts';
import { stableBeatmapIndex } from '../test-support/osu-songs.ts';
import { importRealPlays } from './export-run.ts';
import type { ImportedPlay } from './export-run.ts';
import { invoke, launchApp, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { addElement, addMediaElement, openReplayStudio } from './studio-elements.ts';
import { savedTimeline, savedWhen, xOfTime } from './timeline-parts.ts';
import { makeVideo } from './test-videos.ts';
import { saveShot } from './shots.ts';
import { layoutPresetNamed } from './saved.ts';

interface ManifestReplay {
  replayFile: string;
  client: string;
  osuPath: string;
}

let launched: LaunchedApp;
let page: Page;

async function shot(name: string, size: { width: number; height: number }): Promise<void> {
  await page.setViewportSize(size);
  await waitForStableLayout(page, ['.playback-stage canvas']);
  await saveShot(page, `${name}-${size.width}x${size.height}`);
}

/** The whole time line in view (and a little beyond), at both window sizes, screenshotted. */
async function shotTimeline(name: string): Promise<void> {
  for (const size of [
    { width: 1920, height: 1080 },
    { width: 1280, height: 720 },
  ]) {
    await page.setViewportSize(size);
    // Fitted, then one step out: what lies past the end of the video (a clip that could not be
    // placed) is in view.
    await page.evaluate(() => {
      document.querySelector<HTMLElement>('[data-studio="fit"]')?.click();
      document.querySelector<HTMLElement>('[data-studio="zoom-out"]')?.click();
    });
    await shot(name, size);
  }
  await page.setViewportSize({ width: 1920, height: 1080 });
}

const tracksOf = (timeline: EditTimeline) => [...timeline.video, ...timeline.audio];

/** The track of `timeline` that holds a clip of element `elementId`. */
function trackOfElement(timeline: EditTimeline, elementId: string) {
  return timeline.video.find((track) =>
    track.clips.some((clip) => clip.kind === 'element' && clip.elementId === elementId),
  )!;
}

/** Where the play is on `timeline`: from the start of its gameplay to the end of its failure. */
function playSpan(timeline: EditTimeline): { start: number; end: number } {
  const main = timeline.video.find((track) => track.id === 'playfield')!;
  const play = main.clips.filter((clip) => clip.kind === 'playfield' || clip.kind === 'fail');
  const rate = timeline.clockRate;
  const ends = play.map((clip) =>
    clip.kind === 'playfield'
      ? clip.start + (clip.outPoint - clip.inPoint) / rate
      : clip.start + (clip.kind === 'fail' ? clip.duration : 0),
  );
  return { start: play[0]!.start, end: Math.max(...ends) };
}

async function layoutPresets(): Promise<StoredLayoutPreset[]> {
  return invoke(page, 'layoutPresets.list', {});
}

const SAVE = 'dialog[data-dialog="layout-preset-save"]';

/** Opens the save dialog from the Layouts tab. */
async function openSaveDialog(): Promise<void> {
  await page.click('[data-tab="layouts"]');
  await page.click('[data-studio="save-layout-preset"]');
  await page.waitForSelector(`${SAVE}[open]`);
}

/** Ticks or unticks (`on`) the box with `selector` of the save dialog. */
async function tick(selector: string, on: boolean): Promise<void> {
  await page.setChecked(`${SAVE} ${selector}`, on);
}

describeWithLocalData(
  'Layout presets with tracks (local data)',
  [
    LOCAL_FILES.replaySetR1Manifest,
    LOCAL_FILES.stableInstall,
    LOCAL_FILES.failedReplaysManifest,
    LOCAL_FILES.osuPaths,
  ],
  () => {
    describeWithFfmpeg('layout presets with tracks', () => {
      let first: ImportedPlay;
      let failed: ImportedPlay;
      let other: ImportedPlay;
      /** The ids of the elements added, and the tracks they are on. */
      let video = '';
      let trimmed = '';
      let whole = '';
      let full: StoredLayoutPreset;
      /** How far the video's frame grid puts the end of a clip fitted to the first play from the play's end, ms. */
      let endGap = 0;
      let partial: StoredLayoutPreset;

      beforeAll(async () => {
        const r1 = localPath(LOCAL_FILES.replaySetR1Manifest);
        const stable = localPath(LOCAL_FILES.stableInstall);
        const manifest = JSON.parse(readFileSync(r1, 'utf8')) as { replays: ManifestReplay[] };
        const songs = path.join(stable, 'Songs');
        const stableReplays = manifest.replays.filter((replay) => replay.client === 'stable');
        const one = stableReplays[0]!;
        const another = stableReplays.find((replay) => replay.osuPath !== one.osuPath)!;
        const failedManifest = JSON.parse(
          readFileSync(localPath(LOCAL_FILES.failedReplaysManifest), 'utf8'),
        ) as { replays: { replayFile: string; reproduced: boolean }[] };
        const lost = failedManifest.replays.find((replay) => replay.reproduced)!;
        const lostFile = path.join(stable, /^stable:(.*)$/.exec(lost.replayFile)![1]!);
        const beatmaps = stableBeatmapIndex(localPath(LOCAL_FILES.osuPaths));
        const lostMap = beatmaps.get(parseOsr(readFileSync(lostFile)).beatmapMd5!)!;

        launched = await launchApp();
        page = launched.page;
        await page.setViewportSize({ width: 1920, height: 1080 });
        const [a, b, c] = await importRealPlays(launched, [
          {
            replayFile: path.join(path.dirname(r1), one.replayFile),
            beatmapFile: path.join(songs, one.osuPath),
          },
          { replayFile: lostFile, beatmapFile: lostMap },
          {
            replayFile: path.join(path.dirname(r1), another.replayFile),
            beatmapFile: path.join(songs, another.osuPath),
          },
        ]);
        [first, failed, other] = [a!, b!, c!];
        const videos = path.join(launched.tempDir, 'videos');
        await mkdir(videos, { recursive: true });
        makeVideo(
          path.join(videos, 'Colours.mp4'),
          ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'],
          ['-c:a', 'aac'],
        );
        await openReplayStudio(page, first);
        // A video element that mixes its sound in, and two texts.
        video = await addMediaElement(launched, path.join(videos, 'Colours.mp4'));
        await page.click('[data-segmented="option-audio"] [data-value="mix"]');
        trimmed = await addElement(page, 'text');
        whole = await addElement(page, 'text');
        const added = await savedWhen(page, (timeline) =>
          [video, trimmed, whole].every((id) => trackOfElement(timeline, id) !== undefined),
        );
        // The three of them in a group of their own, "Cam".
        const heads = [video, trimmed, whole].map(
          (id) => `.tl-head--track[data-track="${trackOfElement(added, id).id}"] .tl-name`,
        );
        await page.locator(heads[0]!).click();
        for (const head of heads.slice(1))
          await page.locator(head).click({ modifiers: ['Control'] });
        await page.click('[data-studio="group"]');
        await page.waitForSelector('input.tl-rename');
        await page.keyboard.type('Cam');
        await page.keyboard.press('Enter');
        await savedWhen(page, (timeline) => timeline.groups.some((group) => group.name === 'Cam'));
      }, 300_000);

      afterEach(async () => {
        if (await page.isVisible('dialog[open]')) await page.keyboard.press('Escape');
      });

      afterAll(async () => {
        await launched?.close();
      });

      it('trims a text to a few seconds of the play with the razor', async () => {
        const before = await savedTimeline(page);
        const span = playSpan(before);
        const frameMs = 1000 / 60;
        endGap = Math.round(span.end / frameMs) * frameMs - span.end;
        const lane = trackOfElement(before, trimmed).id;
        await page.locator(`[data-lane="${lane}"]`).scrollIntoViewIfNeeded();
        await page.keyboard.press('KeyC');
        for (const at of [span.start + 8000, span.start + 5000]) {
          // The time line is drawn again after the cut: the lane is waited for.
          const laneBox = page.locator(`[data-lane="${lane}"]`);
          await laneBox.waitFor({ state: 'visible' });
          const box = (await until(
            () => laneBox.boundingBox(),
            (found) => found !== null,
          ))!;
          await page.mouse.click(await xOfTime(page, at), box.y + box.height / 2);
        }
        await page.keyboard.press('KeyV');
        const split = await savedWhen(
          page,
          (timeline) => trackOfElement(timeline, trimmed).clips.length === 3,
        );
        const [head, middle, tail] = trackOfElement(split, trimmed).clips;
        for (const clip of [tail!, head!]) {
          await page.click(`[data-lane="${lane}"] [data-clip="${clip.id}"]`);
          await page.keyboard.press('Delete');
        }
        const after = await savedWhen(
          page,
          (timeline) => trackOfElement(timeline, trimmed).clips.length === 1,
        );
        const clip = trackOfElement(after, trimmed).clips[0]!;
        expect(clip.id).toBe(middle!.id);
        expect(clip.start).toBeGreaterThan(span.start + 4000);
        expect(clip.start).toBeLessThan(span.start + 6000);
      });

      it('lists the tracks and clips to save, with the links to drop and the group to dissolve', async () => {
        const timeline = await savedTimeline(page);
        const sound = tracksOf(timeline).find(
          (track) =>
            track.kind === 'audio' &&
            track.clips.some(
              (clip) =>
                clip.kind === 'media' &&
                clip.source.kind === 'element' &&
                clip.source.elementId === video,
            ),
        )!;
        const overlays = timeline.groups.find((group) => group.name === 'Cam')!;
        await openSaveDialog();
        // The groups and tracks, the structure not among them.
        for (const group of timeline.groups) {
          await page.waitForSelector(`${SAVE} [data-save-group="${group.id}"]`);
        }
        expect(await page.locator(`${SAVE} [data-save-track="playfield"]`).count()).toBe(0);
        expect(await page.locator(`${SAVE} [data-save-track="cards"]`).count()).toBe(0);
        expect(await page.locator(`${SAVE} [data-save-track="background"]`).count()).toBe(0);
        expect(await page.locator(`${SAVE} [data-save-track="gameplay-audio"]`).count()).toBe(0);
        expect(await page.locator(`${SAVE} [data-save-track="card-music"]`).count()).toBe(0);
        expect(await page.isChecked(`${SAVE} [data-field="save-keep-keys"]`)).toBe(true);
        // The video's clip has its sound beside it, and the files are listed.
        const videoClip = trackOfElement(timeline, video).clips[0]!;
        expect(
          await page
            .locator(`${SAVE} [data-save-clip="${videoClip.id}"]`)
            .locator('xpath=ancestor::div[contains(@class, "save-row")][1]')
            .textContent(),
        ).toContain('↔');
        await page.waitForSelector(`${SAVE} [data-save-note="files"]`);
        expect(await page.textContent(`${SAVE} [data-save-note="files"]`)).toContain('Colours.mp4');
        // Leave out the sound and the two texts: the link is dropped and the group dissolved.
        await tick(`[data-save-track="${sound.id}"]`, false);
        await page.waitForSelector(`${SAVE} [data-save-link="${videoClip.id}"]`);
        await tick(`[data-save-track="${trackOfElement(timeline, trimmed).id}"]`, false);
        await tick(`[data-save-track="${trackOfElement(timeline, whole).id}"]`, false);
        await page.waitForSelector(`${SAVE} [data-save-note="dissolved"]`);
        expect(await page.textContent(`${SAVE} [data-save-note="dissolved"]`)).toBe(
          `‘${overlays.name}’ group will be dissolved (only 1 track saved)`,
        );
        expect(await page.textContent(`${SAVE} [data-save-note="links"]`)).toBe(
          '1 link will be dropped',
        );
        await shot('layout-preset-tracks-save', { width: 1920, height: 1080 });
        await shot('layout-preset-tracks-save', { width: 1280, height: 720 });
        await page.setViewportSize({ width: 1920, height: 1080 });
        // A group ticked as a whole is all its tracks.
        await tick(`[data-save-group="${overlays.id}"]`, true);
        await page.waitForFunction(
          (selector) => document.querySelector(selector) === null,
          `${SAVE} [data-save-note="dissolved"]`,
        );
        await tick(`[data-save-group="${overlays.id}"]`, false);
        expect(await page.isChecked(`${SAVE} [data-save-track="${sound.id}"]`)).toBe(false);
        await page.click(`${SAVE} [data-action="cancel"]`);
        await page.waitForSelector(SAVE, { state: 'detached' });
      });

      it('puts a clip back with its element only if the user had not turned it off', async () => {
        const timeline = await savedTimeline(page);
        const clip = trackOfElement(timeline, video).clips[0]!;
        const clipBox = `${SAVE} [data-save-clip="${clip.id}"]`;
        await openSaveDialog();
        await page.setChecked(clipBox, false);
        // Leaving the element out and taking it back does not tick the clip again.
        await page.click(`${SAVE} .save-elements > summary`);
        await tick(`[data-save-element="${video}"]`, false);
        await tick(`[data-save-element="${video}"]`, true);
        expect(await page.isChecked(clipBox)).toBe(false);
        // An element left out and taken back brings the clips the user had not turned off.
        const text = trackOfElement(timeline, whole).clips[0]!;
        await tick(`[data-save-element="${whole}"]`, false);
        expect(await page.isChecked(`${SAVE} [data-save-clip="${text.id}"]`)).toBe(false);
        await tick(`[data-save-element="${whole}"]`, true);
        expect(await page.isChecked(`${SAVE} [data-save-clip="${text.id}"]`)).toBe(true);
        await page.click(`${SAVE} [data-action="cancel"]`);
        await page.waitForSelector(SAVE, { state: 'detached' });
      });

      it('saves a layout preset without the tracks left out, and without their links', async () => {
        const timeline = await savedTimeline(page);
        const sound = tracksOf(timeline).find(
          (track) => track.kind === 'audio' && track.clips.some((clip) => clip.kind === 'media'),
        )!;
        const left = trackOfElement(timeline, whole);
        await openSaveDialog();
        await tick(`[data-save-track="${sound.id}"]`, false);
        await tick(`[data-save-track="${left.id}"]`, false);
        await page.fill(`${SAVE} [data-field="layout-preset-name"]`, 'Partial');
        await page.click(`${SAVE} [data-action="confirm"]`);
        await page.waitForSelector(SAVE, { state: 'detached' });
        const saved = await layoutPresetNamed(page, 'Partial');
        partial = saved;
        const tracks = saved.layoutPreset.parts.tracks!;
        const ids = [...tracks.video, ...tracks.audio].flatMap((track) =>
          'id' in track ? [track.id] : [],
        );
        expect(ids).not.toContain(sound.id);
        expect(ids).not.toContain(left.id);
        expect(ids).toContain(trackOfElement(timeline, video).id);
        expect(ids).toContain(trackOfElement(timeline, trimmed).id);
        expect(tracks.links).toEqual([]);
        expect(saved.layoutPreset.assets.map((asset) => [asset.name, asset.packed])).toEqual([
          ['Colours.mp4', true],
        ]);
      });

      it('saves the whole look as a layout preset, with the clips anchored to the play', async () => {
        const timeline = await savedTimeline(page);
        await openSaveDialog();
        await page.fill(`${SAVE} [data-field="layout-preset-name"]`, 'Whole look');
        await page.click(`${SAVE} [data-action="confirm"]`);
        await page.waitForSelector(SAVE, { state: 'detached' });
        full = await layoutPresetNamed(page, 'Whole look');
        const tracks = full.layoutPreset.parts.tracks!;
        expect(tracks.links.length).toBe(1);
        const find = (id: string) =>
          tracks.video.find(
            (track): track is Extract<typeof track, { clips: unknown[] }> =>
              'clips' in track && track.clips.some((c) => 'elementId' in c && c.elementId === id),
          )!;
        const text = find(trimmed).clips[0]!;
        // The structure is saved as places, one each; the text reads the replay level with the playfield.
        const places = [...tracks.video, ...tracks.audio].flatMap((track) =>
          'role' in track ? [track.role] : [],
        );
        expect(places.sort()).toEqual([
          'background',
          'cardMusic',
          'cards',
          'gameplayAudio',
          'playfield',
        ]);
        expect(text.replay).toEqual({ offset: 0 });
        const span = playSpan(timeline);
        const start = trackOfElement(timeline, trimmed).clips[0]!.start;
        expect(text.timing.start).toEqual({ to: 'gameplayStart', offset: start - span.start });
        expect('duration' in text.timing.end).toBe(true);
        expect(find(whole).clips[0]!.timing).toEqual({
          start: { to: 'gameplayStart', offset: 0 },
          end: { to: 'gameplayEnd', offset: 0 },
        });
        // One clip more, on the results card (a failed play has it too, after its failure effect).
        const edited: LayoutPresetTracks = structuredClone(tracks);
        const copy = structuredClone(find(whole));
        copy.id = 'late';
        copy.group = null;
        copy.clips = [
          {
            ...structuredClone(copy.clips[0]!),
            id: 'late-1',
            name: 'Thanks',
            timing: {
              start: { to: 'sceneStart', scene: 'results', offset: 1000 },
              end: { duration: 3000 },
            },
          },
        ];
        edited.video.push(copy);
        await invoke(page, 'layoutPresets.save', {
          id: full.id,
          layoutPreset: {
            ...full.layoutPreset,
            parts: { ...full.layoutPreset.parts, tracks: edited },
          },
        });
        full = (await layoutPresets()).find((entry) => entry.id === full.id)!;
      });

      /** Chooses the layout preset `stored` in the Layouts tab of the studio that is open. */
      async function choose(stored: StoredLayoutPreset): Promise<void> {
        await page.click('[data-tab="layouts"]');
        await page.click(`[data-layout-preset="layoutPreset:${stored.id}"]`);
        await page.waitForFunction(
          (name) =>
            document.querySelector('[data-studio="status"]')?.textContent?.includes(name) === true,
          stored.layoutPreset.manifest.name,
        );
      }

      /**
       * Applies `full` to the studio of `play` with the Apply dialog (`parts` left ticked). The
       * play starts from the layout preset chosen last, which is not `full`, so that the project is one
       * that exists before it is applied.
       */
      async function applyFull(play: ImportedPlay, shotName: string): Promise<EditTimeline> {
        await choose(partial);
        await openReplayStudio(page, play);
        await page.click('[data-tab="layouts"]');
        const before = await savedTimeline(page);
        await page.click(`[data-layout-preset-menu="${full.id}"]`);
        await page.click('[data-item="apply"]');
        await page.waitForSelector('dialog[data-dialog="layout-preset-apply"][open]');
        await shot(`${shotName}-dialog`, { width: 1920, height: 1080 });
        await shot(`${shotName}-dialog`, { width: 1280, height: 720 });
        await page.setViewportSize({ width: 1920, height: 1080 });
        await page.click('dialog[data-dialog="layout-preset-apply"] [data-action="confirm"]');
        await page.waitForSelector('dialog[data-dialog="layout-preset-apply"]', {
          state: 'detached',
        });
        const after = await savedWhen(page, (timeline) =>
          timeline.video.some((track) => track.id === 'late'),
        );
        // The cuts of the play are as they were.
        for (const id of ['playfield', 'cards']) {
          expect(JSON.stringify(after.video.find((track) => track.id === id))).toBe(
            JSON.stringify(before.video.find((track) => track.id === id)),
          );
        }
        expect(JSON.stringify(after.audio.filter((t) => t.id === 'gameplay-audio'))).toBe(
          JSON.stringify(before.audio.filter((t) => t.id === 'gameplay-audio')),
        );
        return after;
      }

      it('applies to a failed play: the HUD covers the replay up to the fail, the results clip follows its failure effect', async () => {
        const after = await applyFull(failed, 'layout-preset-tracks-failed');
        const span = playSpan(after);
        const main = after.video.find((track) => track.id === 'playfield')!;
        expect(main.clips.some((clip) => clip.kind === 'fail')).toBe(true);
        // The HUD reads the replay: it ends where the replay does, at the fail.
        const replayEnd = Math.max(
          ...main.clips
            .filter((clip) => clip.kind === 'playfield')
            .map((clip) => clipEnd(clip, after.clockRate)),
        );
        const hud = after.video.find(
          (track) =>
            track.group !== null &&
            track.clips.some((c) => c.kind === 'element' && c.start === span.start),
        )!;
        const covering = hud.clips[0]!;
        expect(covering.start).toBeCloseTo(span.start, 6);
        expect(covering.start + (covering as { duration: number }).duration).toBeCloseTo(
          replayEnd,
          6,
        );
        // The trimmed text keeps its place relative to the start of the play.
        const text = trackOfElement(after, trimmed).clips[0]!;
        // On this play the text reads the replay from where this play's playfield is.
        const playfield = after.video
          .find((track) => track.id === 'playfield')!
          .clips.find((clip) => clip.kind === 'playfield')!;
        expect(text.kind === 'element' && text.replay?.inPoint).toBeCloseTo(
          playfield.inPoint + (text.start - playfield.start),
          6,
        );
        const original = full.layoutPreset.parts.tracks!.video.flatMap((track) =>
          'clips' in track ? track.clips.filter((c) => c.elementId === trimmed) : [],
        )[0]!;
        const offset = (original.timing.start as { offset: number }).offset;
        expect(text.start).toBeCloseTo(span.start + offset, 6);
        expect((text as { duration: number }).duration).toBeCloseTo(
          (original.timing.end as { duration: number }).duration,
          6,
        );
        // The clip of the results card is on the results of the failed play, after its failure effect.
        const late = after.video.find((track) => track.id === 'late')!.clips[0]!;
        const results = after.video
          .find((track) => track.id === 'cards')!
          .clips.find((clip) => clip.kind === 'scene' && clip.scene === 'results')!;
        const fail = main.clips.find((clip) => clip.kind === 'fail')!;
        expect(late.disabled).toBe(false);
        expect(late.start).toBeCloseTo(results.start + 1000, 6);
        expect(results.start).toBeCloseTo(fail.start + fail.duration, 6);
        await shotTimeline('layout-preset-tracks-failed-timeline');
        // The whole application is one step of the history.
        await page.keyboard.press('Control+KeyZ');
        await savedWhen(page, (timeline) => !timeline.video.some((track) => track.id === 'late'));
        await page.keyboard.press('Control+KeyY');
        await savedWhen(page, (timeline) => timeline.video.some((track) => track.id === 'late'));
      });

      it('lays a play never opened out with the tracks of the layout preset chosen last', async () => {
        // The layout preset is chosen (in the studio open now) and not applied to the play that opens:
        // the project of that play is new, made from the layout preset chosen last.
        await choose(full);
        await openReplayStudio(page, other);
        const after = await savedWhen(page, (timeline) =>
          timeline.video.some((track) => track.id === 'late'),
        );
        const span = playSpan(after);
        // The folder of the layout preset, with its three tracks, and the video's sound linked to it.
        const cam = after.groups.find((group) => group.name === 'Cam')!;
        expect(after.video.filter((track) => track.group === cam.id)).toHaveLength(3);
        const sound = after.audio.find((track) =>
          track.clips.some(
            (clip) =>
              clip.kind === 'media' &&
              clip.source.kind === 'element' &&
              clip.source.elementId === video,
          ),
        )!;
        expect(sound).toBeDefined();
        const picture = trackOfElement(after, video).clips[0]!;
        expect(
          after.links.some(
            (link) => link.clips.includes(picture.id) && link.clips.includes(sound.clips[0]!.id),
          ),
        ).toBe(true);
        // The clip over the whole play covers this play, which is of another length.
        expect(picture.start).toBeCloseTo(span.start, 6);
        // Its end was set on the video's frame grid, which put it `endGap` from the first play's
        // end, and the new play keeps that distance from its end.
        expect(picture.start + (picture as { duration: number }).duration - span.end).toBeCloseTo(
          endGap,
          0,
        );
        // The trimmed text keeps its place relative to the start of the play.
        const text = trackOfElement(after, trimmed).clips[0]!;
        const original = full.layoutPreset.parts.tracks!.video.flatMap((track) =>
          'clips' in track ? track.clips.filter((c) => c.elementId === trimmed) : [],
        )[0]!;
        expect(text.start).toBeCloseTo(
          span.start + (original.timing.start as { offset: number }).offset,
          6,
        );
        // This play has a results card, so the clip anchored to it is on.
        const late = after.video.find((track) => track.id === 'late')!.clips[0]!;
        const results = after.video
          .find((track) => track.id === 'cards')!
          .clips.find((clip) => clip.kind === 'scene' && clip.scene === 'results')!;
        expect(late.disabled).toBe(false);
        expect(late.start).toBeCloseTo(results.start + 1000, 6);
        await shotTimeline('layout-preset-tracks-new-timeline');
        expect(launched.consoleErrors).toEqual([]);
      });
    });
  },
);
