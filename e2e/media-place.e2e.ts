// End-to-end check of putting a file of the Media tab on the timeline with real media (the local
// data folder's samples, made by `scripts/make-media-samples.mjs`): a recording with two sound
// tracks comes with a clip for each track on tracks of their own, linked to the picture;
// Source in slips the picture and the linked sounds together while the monitor shows the frame of
// the file there, and dragging the clip's edge shows the frame it would start or end at; a video
// that makes the video longer lengthens the results card, with a notice that can keep its length;
// and a recording of two hours asks what to do first, remembering the answer when told to.
// Screenshots go to test-results/e2e.
import path from 'node:path';
import type { AssetInfo } from '@ord/core';
import { timelineEnd } from '@ord/core/edit';
import type { EditTimeline, ElementClip, MediaAudioClip, SceneClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { LOCAL_DIR, LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import { invoke, launchApp, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { addFileThroughPanel, putRowOnTimeline } from './media-panel.ts';
import { savedPrefs, savedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { openAutoStudio } from './studio-elements.ts';
import { rulerBox, savedTimeline, savedWhen, xOfTime } from './timeline-parts.ts';

/** A frame of the video at 60 fps, ms: a clip cut to the video's end stops within one frame of it. */
const FRAME_MS = 1000 / 60 + 0.5;

let launched: LaunchedApp;
let page: Page;

const sample = (name: string): string => path.join(LOCAL_DIR, 'media-samples', name);
const shot = (name: string): Promise<unknown> => saveShot(page, `media-place-${name}`);

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.click('[data-tab="media"]');
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

/** The clips of the time line that show the elements `elementIds`: their pictures, and the sound clips they play. */
function clipsOf(timeline: EditTimeline, elementIds: readonly string[]) {
  const pictures = timeline.video
    .flatMap((track) => track.clips)
    .filter(
      (clip): clip is ElementClip => clip.kind === 'element' && elementIds.includes(clip.elementId),
    );
  const sounds = timeline.audio.flatMap((track) =>
    track.clips.flatMap((clip): { clip: MediaAudioClip; track: string }[] =>
      clip.kind === 'media' &&
      clip.source.kind === 'element' &&
      elementIds.includes(clip.source.elementId)
        ? [{ clip, track: track.id }]
        : [],
    ),
  );
  return { pictures, sounds };
}

/** The ids of the elements that show `sha256`, as the saved project has them. */
async function elementsShowing(sha256: string): Promise<string[]> {
  const { project } = await savedProject(page);
  return project.layout.elements
    .filter((element) => element.options.file === sha256)
    .map((element) => element.id);
}

/** The file as the library lists it (hash and length), once its import has finished. */
async function asset(name: string): Promise<AssetInfo> {
  const found = await until(
    async () => (await invoke(page, 'assets.list', {})).find((entry) => entry.name === name),
    (entry) => entry !== undefined,
    { timeoutMs: 120_000 },
  );
  return found!;
}

describeWithLocalData(
  'putting a recording on the timeline',
  [LOCAL_FILES.mediaSampleManifest],
  () => {
    let recording: AssetInfo;
    let video: ElementClip;
    let sounds: { clip: MediaAudioClip; track: string }[];

    it('comes with a clip for each sound track, on tracks of their own, linked to the picture', async () => {
      await addFileThroughPanel(launched, sample('obs-mkv.mkv'));
      recording = await asset('obs-mkv.mkv');
      await page.click('[data-tab="media"]');
      const before = await savedTimeline(page);
      await putRowOnTimeline(page, 'obs-mkv.mkv');
      const timeline = await savedWhen(page, (t) => t.audio.length > before.audio.length);
      const ids = await elementsShowing(recording.sha256);
      expect(ids).toHaveLength(1);
      const found = clipsOf(timeline, ids);
      expect(found.pictures).toHaveLength(1);
      video = found.pictures[0]!;
      sounds = found.sounds;
      // The picture lasts as long as the file, from the playhead, on a track of its own.
      expect(video.start).toBeGreaterThanOrEqual(0);
      expect(Math.abs(video.duration - recording.durationMs!)).toBeLessThan(40);
      // One clip for each sound track, each on its own audio track, all as long as the picture.
      expect(sounds.map(({ clip }) => (clip as { stream: number }).stream)).toEqual([0, 1]);
      expect(new Set(sounds.map(({ track }) => track)).size).toBe(2);
      for (const { clip } of sounds) {
        expect([clip.start, clip.duration]).toEqual([video.start, video.duration]);
      }
      // They are linked to the picture: one link of three.
      const link = timeline.links.find((candidate) => candidate.clips.includes(video.id));
      expect(link?.clips.sort()).toEqual([video.id, ...sounds.map(({ clip }) => clip.id)].sort());
      // Only the picture is selected; the Inspector shows where in the file it is.
      await page.waitForSelector('[data-field="clip-in-point"]');
      const inspector = await page.textContent('[data-studio="inspector"]');
      expect(inspector).toContain('Source in');
      expect(inspector).toContain('Source out');
      expect(inspector).toMatch(/Length\s*\d+:\d\d\.\d\d of \d+:\d\d\.\d\d/);
      await shot('recording-on-timeline');
    }, 120_000);

    it('slips the picture and its sounds together while the monitor shows the frame of the file there', async () => {
      await page.locator(`[data-clip="${video.id}"]`).click();
      const field = page.locator('[data-field="clip-in-point"]');
      await field.waitFor();
      const box = (await field.boundingBox())!;
      const y = box.y + box.height / 2;
      await page.mouse.move(box.x + box.width / 2, y);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 90, y, { steps: 9 });
      // The frame of the file at the new Source in covers the picture, labelled with its time.
      const peek = page.locator('[data-studio="peek"]');
      await peek.waitFor({ state: 'visible' });
      await until(
        () =>
          page.evaluate(
            () => document.querySelector<HTMLCanvasElement>('[data-peek="frame"]')?.width ?? 0,
          ),
        (width) => width > 1,
      );
      expect(await peek.textContent()).toMatch(/In-point.*obs-mkv\.mkv · source \d+:\d\d\.\d\d/i);
      await shot('slip-peek');
      await page.mouse.up();
      await peek.waitFor({ state: 'hidden' });
      // The picture and both sounds show the same part of the file now, and none moved or changed length.
      const slipped = await savedWhen(
        page,
        (t) => clipsOf(t, [video.elementId]).pictures[0]!.media.inPoint > 0,
      );
      const after = clipsOf(slipped, [video.elementId]);
      const moved = after.pictures[0]!.media.inPoint;
      expect(after.sounds.map(({ clip }) => (clip as { inPoint: number }).inPoint)).toEqual([
        moved,
        moved,
      ]);
      expect([after.pictures[0]!.start, after.pictures[0]!.duration]).toEqual([
        video.start,
        video.duration,
      ]);
      // One step of the history.
      await page.keyboard.press('Control+KeyZ');
      const back = await savedWhen(
        page,
        (t) => clipsOf(t, [video.elementId]).pictures[0]!.media.inPoint === 0,
      );
      expect(
        clipsOf(back, [video.elementId]).sounds.map(
          ({ clip }) => (clip as { inPoint: number }).inPoint,
        ),
      ).toEqual([0, 0]);
    }, 120_000);

    it('takes a time typed in Source in, in any of the ways to write one, and slips the sounds with it', async () => {
      await page.locator(`[data-clip="${video.id}"]`).click();
      // A clip shorter than its file, so that it can slip: its end dragged in by about 2 s.
      const edge = page.locator(`[data-clip="${video.id}"] [data-edge="end"]`);
      await edge.scrollIntoViewIfNeeded();
      const box = (await edge.boundingBox())!;
      const y = box.y + box.height / 2;
      await page.mouse.move(box.x + box.width / 2, y);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 - 100, y, { steps: 8 });
      await page.mouse.up();
      const cut = await savedWhen(
        page,
        (t) => clipsOf(t, [video.elementId]).pictures[0]!.duration < video.duration - 1500,
      );
      const lasts = clipsOf(cut, [video.elementId]).pictures[0]!.duration;
      const field = page.locator('[data-field="clip-in-point"]');
      await field.waitFor();
      // The field shows the time like Source out and Length do.
      expect(await field.inputValue()).toBe('0:00.00');
      const inPoints = async (ms: number) => {
        const timeline = await savedWhen(
          page,
          (t) => Math.abs(clipsOf(t, [video.elementId]).pictures[0]!.media.inPoint - ms) < 1,
        );
        const found = clipsOf(timeline, [video.elementId]);
        for (const { clip } of found.sounds) expect(Math.abs(clip.inPoint - ms)).toBeLessThan(1);
      };
      for (const [typed, ms, shown] of [
        ['0:01.00', 1000, '0:01.00'],
        ['2', 2000, '0:02.00'],
        ['0:02', 2000, '0:02.00'],
      ] as const) {
        await field.fill(typed);
        await field.press('Enter');
        if (typed === '0:02') {
          // The same time again: nothing to change; text that is no time puts the old one back.
          await field.fill('nonsense');
          await field.press('Enter');
        }
        await inPoints(ms);
        await page.waitForFunction(
          ([name, text]) =>
            document.querySelector<HTMLInputElement>(`[data-field="${name}"]`)?.value === text,
          ['clip-in-point', shown],
        );
      }
      // Beyond the end of the file the in-point stops where the clip still fits in it, for the
      // picture and the sounds linked to it.
      await field.fill('1:00');
      await field.press('Enter');
      const last = recording.durationMs! - lasts;
      await inPoints(last);
      await page.waitForFunction(
        (text) =>
          document.querySelector<HTMLInputElement>('[data-field="clip-in-point"]')!.value === text,
        await field.inputValue(),
      );
      expect(await page.textContent('[data-studio="inspector"]')).toMatch(
        new RegExp(`Source out\\s*0:03\\.0[0-4]`),
      );
      await shot('source-in-typed');
      // Back to the start, and the clip as long as it was.
      await field.fill('0');
      await field.press('Enter');
      await inPoints(0);
      for (let n = 0; n < 12; n++) {
        const now = clipsOf(await savedTimeline(page), [video.elementId]).pictures[0]!;
        if (now.duration === video.duration && now.media.inPoint === 0) break;
        await page.keyboard.press('Control+KeyZ');
        await page.waitForTimeout(300);
      }
      await savedWhen(
        page,
        (t) => clipsOf(t, [video.elementId]).pictures[0]!.duration === video.duration,
      );
    }, 120_000);

    it('shows the frame the clip would end at while its end is dragged on the timeline', async () => {
      const edge = page.locator(`[data-clip="${video.id}"] [data-edge="end"]`);
      await edge.scrollIntoViewIfNeeded();
      const box = (await edge.boundingBox())!;
      const y = box.y + box.height / 2;
      await page.mouse.move(box.x + box.width / 2, y);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 - 60, y, { steps: 6 });
      const peek = page.locator('[data-studio="peek"]');
      await peek.waitFor({ state: 'visible' });
      expect(await peek.textContent()).toMatch(/Out-point/i);
      await shot('trim-end-peek');
      await page.mouse.up();
      await peek.waitFor({ state: 'hidden' });
      const trimmed = await savedWhen(
        page,
        (t) => clipsOf(t, [video.elementId]).pictures[0]!.duration < video.duration,
      );
      // The sounds linked to it are as short as the picture; the file's part before the cut is unchanged.
      const shorter = clipsOf(trimmed, [video.elementId]);
      expect(shorter.pictures[0]!.media.inPoint).toBe(0);
      expect(shorter.sounds.map(({ clip }) => clip.duration)).toEqual([
        shorter.pictures[0]!.duration,
        shorter.pictures[0]!.duration,
      ]);
      await page.keyboard.press('Control+KeyZ');
      await savedWhen(
        page,
        (t) => clipsOf(t, [video.elementId]).pictures[0]!.duration === video.duration,
      );
    }, 120_000);

    it('lengthens the results card when the video gets longer, and can keep its length', async () => {
      const timeline = await savedTimeline(page);
      const end = timelineEnd(timeline);
      const card = (t: EditTimeline): SceneClip =>
        t.video
          .flatMap((track) => track.clips)
          .find((clip): clip is SceneClip => clip.id === 'results')!;
      expect(card(timeline).start + card(timeline).duration).toBeCloseTo(end, 3);
      // The playhead two seconds before the end: the recording makes the video longer.
      const ruler = await rulerBox(page);
      await page.mouse.click(await xOfTime(page, end - 2000), ruler.y + ruler.height / 2);
      await putRowOnTimeline(page, 'obs-mkv.mkv');
      const longer = await savedWhen(page, (t) => timelineEnd(t) > end + 1000);
      const newEnd = timelineEnd(longer);
      expect(card(longer).start + card(longer).duration).toBeCloseTo(newEnd, 3);
      // The song linked to the card follows it; the background under it, linked to nothing, stays.
      const song = longer.audio
        .flatMap((track) => track.clips)
        .find((clip) => clip.id === 'results-music');
      expect(song?.kind).toBe('song');
      if (song?.kind === 'song') expect(song.start + song.duration).toBeCloseTo(newEnd, 3);
      const background = longer.video
        .flatMap((track) => track.clips)
        .find((clip) => clip.id === 'background-results')!;
      expect(background).toEqual(
        timeline.video
          .flatMap((track) => track.clips)
          .find((clip) => clip.id === 'background-results')!,
      );
      const toast = page.locator('.toast', { hasText: 'the results card now lasts until' });
      await toast.waitFor();
      expect(await toast.locator('[data-toast-action]').allTextContents()).toEqual([
        'Keep card length',
        'Fit',
      ]);
      await shot('card-follows-notice');
      // Keep card length: the recording is there, the card is as it was, in the history one step.
      await toast.locator('[data-toast-action="keep card length"]').click();
      const kept = await savedWhen(
        page,
        (t) => card(t).duration === card(timeline).duration && timelineEnd(t) > end + 1000,
      );
      expect(timelineEnd(kept)).toBeCloseTo(newEnd, 3);
      await page.keyboard.press('Control+KeyZ');
      const undone = await savedWhen(page, (t) => timelineEnd(t) <= end + 1);
      expect(card(undone).duration).toBe(card(timeline).duration);
    }, 120_000);

    it('asks before a recording of two hours is placed whole, and remembers the answer when told to', async () => {
      await addFileThroughPanel(launched, sample('long-2h.mkv'));
      const long = await asset('long-2h.mkv');
      await page.click('[data-tab="media"]');
      const before = await savedTimeline(page);
      const end = timelineEnd(before);
      // The playhead early in the video, so that the clip cut to the video's end has room.
      const ruler = await rulerBox(page);
      await page.mouse.click(await xOfTime(page, 1000), ruler.y + ruler.height / 2);
      const dialog = page.locator('dialog[data-dialog="long-video"]');
      const placements = async (): Promise<ElementClip[]> =>
        clipsOf(await savedTimeline(page), await elementsShowing(long.sha256)).pictures;
      await putRowOnTimeline(page, 'long-2h.mkv');
      await dialog.waitFor({ state: 'visible' });
      expect(await dialog.locator('[data-long="text"]').textContent()).toContain('is 2 h long');
      // The dialog fades in: the picture is taken when it is all there.
      await page.waitForFunction(() =>
        document.getAnimations().every((a) => a.playState !== 'running'),
      );
      await shot('long-video-question');
      // Cancel places nothing.
      await dialog.locator('[data-action="cancel"]').click();
      await dialog.waitFor({ state: 'detached' });
      expect(await placements()).toEqual([]);
      expect(timelineEnd(await savedTimeline(page))).toBe(end);
      // Trim to the end of the video: the clip ends where the video does, and it is asked again next time.
      await putRowOnTimeline(page, 'long-2h.mkv');
      await dialog.waitFor({ state: 'visible' });
      await dialog.locator('[data-action="trim"]').click();
      await dialog.waitFor({ state: 'detached' });
      await until(placements, (found) => found.length === 1);
      const [first] = await placements();
      expect(Math.abs(first!.start + first!.duration - end)).toBeLessThan(FRAME_MS);
      expect(first!.duration).toBeGreaterThan(20_000);
      expect(Math.abs(timelineEnd(await savedTimeline(page)) - end)).toBeLessThan(FRAME_MS);
      await putRowOnTimeline(page, 'long-2h.mkv');
      await dialog.waitFor({ state: 'visible' });
      // Don't ask again, and trim: the settings keep the choice, and the next one is not asked about.
      await dialog.locator('[data-long="remember"]').check();
      await dialog.locator('[data-action="trim"]').click();
      await dialog.waitFor({ state: 'detached' });
      await until(
        async () =>
          ((await savedPrefs(page)).media as { longVideo?: { ask?: boolean } } | undefined)
            ?.longVideo,
        (longVideo) => longVideo?.ask === false,
      );
      await until(placements, (found) => found.length === 2);
      await putRowOnTimeline(page, 'long-2h.mkv');
      const all = await until(placements, (found) => found.length === 3);
      expect(await dialog.count()).toBe(0);
      for (const clip of all)
        expect(Math.abs(clip.start + clip.duration - end)).toBeLessThan(FRAME_MS);
      expect(Math.abs(timelineEnd(await savedTimeline(page)) - end)).toBeLessThan(FRAME_MS);
      expect(launched.consoleErrors).toEqual([]);
    }, 300_000);
  },
);
