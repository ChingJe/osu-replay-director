// End-to-end check of layout presets with tracks, on real plays (local data): in the studio of a
// real replay a video element (with its sound, linked), two texts (one trimmed to a few seconds
// of the play) are added; the save dialog asks only for a name and says what the file holds
// (screenshots at 1920×1080 and 1280×720), and a layout preset saved with "Choose parts…" has only
// the parts ticked. The full layout preset (with one clip more,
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
import { soundsOf } from './edit-timeline.ts';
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

/**
 * The tracks the clips added in the studio are on, by the ids the clips had then (a cut makes new
 * clips, so a track is told by its own id afterwards).
 */
const addedTracks = new Map<string, string>();

/** The video track of `timeline` that holds the clip `clipId` (or, for a clip added in the studio, its track). */
function trackOfElement(timeline: EditTimeline, clipId: string) {
  const track = addedTracks.get(clipId);
  return timeline.video.find((entry) =>
    track === undefined ? entry.clips.some((clip) => clip.id === clipId) : entry.id === track,
  )!;
}

/** The sound track of `timeline` that holds the sound linked to the video clip `clipId`. */
function soundTrackOf(timeline: EditTimeline, clipId: string) {
  const sound = soundsOf(timeline, clipId)[0];
  return timeline.audio.find((track) => track.clips.some((clip) => clip.id === sound?.id))!;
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
      /** A layout preset of the same, without two of its tracks. */
      let partial: StoredLayoutPreset;
      /** How far the video's frame grid puts the end of a clip fitted to the first play from the play's end, ms. */
      let endGap = 0;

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
        // A video element (its sound is linked to it), and two texts.
        video = await addMediaElement(launched, path.join(videos, 'Colours.mp4'));
        trimmed = await addElement(page, 'text');
        whole = await addElement(page, 'text');
        const added = await savedWhen(page, (timeline) =>
          [video, trimmed, whole].every((id) => trackOfElement(timeline, id) !== undefined),
        );
        for (const id of [video, trimmed, whole]) addedTracks.set(id, trackOfElement(added, id).id);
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

      it('asks only for a name, and says what the layout preset will hold', async () => {
        const timeline = await savedTimeline(page);
        await openSaveDialog();
        // No tree of tracks and clips, no keyframes switch, no tick for each file.
        for (const hook of [
          '[data-save-group]',
          '[data-save-track]',
          '[data-save-clip]',
          '[data-field="save-keep-keys"]',
          '[data-save-pack]',
        ]) {
          expect(await page.locator(`${SAVE} ${hook}`).count(), hook).toBe(0);
        }
        const summary = await page.textContent(`${SAVE} [data-save-summary]`);
        expect(summary).toMatch(/^\d+ tracks? · \d+ clips? · 1 file packed/);
        // "Choose parts…" is folded away until asked for, with every part ticked.
        const block = page.locator(`${SAVE} [data-parts-block]`);
        expect(await block.getAttribute('open')).toBeNull();
        expect(await block.locator('summary').textContent()).toContain('All');
        expect(await page.isDisabled(`${SAVE} [data-action="confirm"]`)).toBe(true);
        await page.fill(`${SAVE} [data-field="layout-preset-name"]`, 'A name');
        expect(await page.textContent(`${SAVE} [data-action="confirm"]`)).toBe('Save');
        await shot('layout-preset-tracks-save', { width: 1920, height: 1080 });
        await shot('layout-preset-tracks-save', { width: 1280, height: 720 });
        await page.setViewportSize({ width: 1920, height: 1080 });
        // The parts are there when opened; leaving one out says so.
        await block.locator('summary').click();
        expect(await page.locator(`${SAVE} [data-part]`).count()).toBeGreaterThan(3);
        await page.setChecked(`${SAVE} [data-part="youtube"]`, false);
        expect(await block.locator('summary').textContent()).toMatch(/\d+ of \d+/);
        expect(timeline.video.length).toBeGreaterThan(0);
        await page.click(`${SAVE} [data-action="cancel"]`);
        await page.waitForSelector(SAVE, { state: 'detached' });
      });

      it('saves only the parts ticked in "Choose parts…"', async () => {
        await openSaveDialog();
        await page.fill(`${SAVE} [data-field="layout-preset-name"]`, 'Without tracks');
        await page.locator(`${SAVE} [data-parts-block] summary`).click();
        await page.setChecked(`${SAVE} [data-part="tracks"]`, false);
        await page.click(`${SAVE} [data-action="confirm"]`);
        await page.waitForSelector(SAVE, { state: 'detached' });
        const saved = await layoutPresetNamed(page, 'Without tracks');
        expect(saved.layoutPreset.parts.tracks).toBeUndefined();
        expect(saved.layoutPreset.parts.scenes).toBeDefined();
        expect(saved.layoutPreset.assets).toEqual([]);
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
              'clips' in track && track.id === addedTracks.get(id),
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
        // Its end is where the play stops (`playEnd`: the same as the gameplay's for a passed play).
        expect(find(whole).clips[0]!.timing).toEqual({
          start: { to: 'gameplayStart', offset: 0 },
          end: { to: 'playEnd', offset: 0 },
        });
        // A layout preset without the sound and the whole text, and the link between the video and
        // its sound: a play made from it lacks them, and applying the full one adds them.
        const without = structuredClone(tracks);
        const left = new Set([addedTracks.get(whole)!, soundTrackOf(timeline, video).id]);
        without.video = without.video.filter((track) => !('id' in track && left.has(track.id)));
        without.audio = without.audio.filter((track) => !('id' in track && left.has(track.id)));
        without.links = [];
        await invoke(page, 'layoutPresets.save', {
          id: null,
          layoutPreset: {
            ...full.layoutPreset,
            manifest: { ...full.layoutPreset.manifest, name: 'Partial' },
            parts: { ...full.layoutPreset.parts, tracks: without },
          },
        });
        partial = await layoutPresetNamed(page, 'Partial');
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
          'clips' in track ? track.clips.filter(() => track.id === addedTracks.get(trimmed)) : [],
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
        const sound = soundTrackOf(after, video);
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
          'clips' in track ? track.clips.filter(() => track.id === addedTracks.get(trimmed)) : [],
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
