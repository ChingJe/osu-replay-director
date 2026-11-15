// End-to-end check of putting a file of the Media tab on the timeline with real media (the local
// data folder's samples, made by `scripts/make-media-samples.mjs`): a recording with two sound
// tracks comes with a clip for each track on tracks of their own, linked to the picture;
// Source in and Source out are plain text, dragging the clip's edge shows the frame it would start
// or end at, and the edge may go past the end of the file; a video
// that makes the video longer says so and leaves the results card alone, whose edge lengthens it
// with its song and its background; and a recording of two hours is placed whole.
// Screenshots go to test-results/e2e.
import path from 'node:path';
import type { AssetInfo } from '@ord/core';
import { timelineEnd } from '@ord/core/edit';
import type {
  AudioClip,
  EditTimeline,
  ElementClip,
  MediaAudioClip,
  SceneClip,
  VideoClip,
} from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { LOCAL_DIR, LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import { invoke, launchApp, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { addFileThroughPanel, putRowOnTimeline } from './media-panel.ts';
import { savedProject } from './saved.ts';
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
      // Only the picture is selected; the Inspector shows where in the file it is, as text.
      await page.waitForFunction(() =>
        /Source in/.test(document.querySelector('[data-studio="inspector"]')?.textContent ?? ''),
      );
      expect(await page.locator('[data-field="clip-in-point"]').count()).toBe(0);
      const inspector = await page.textContent('[data-studio="inspector"]');
      expect(inspector).toContain('Source in');
      expect(inspector).toContain('Source out');
      expect(inspector).toMatch(/Length\s*\d+:\d\d\.\d\d of \d+:\d\d\.\d\d/);
      await shot('recording-on-timeline');
    }, 120_000);

    it('shows the frame the clip would start at while its start is dragged, and the sounds follow', async () => {
      await page.locator(`[data-clip="${video.id}"]`).click();
      const edge = page.locator(`[data-clip="${video.id}"] [data-edge="start"]`);
      await edge.scrollIntoViewIfNeeded();
      const box = (await edge.boundingBox())!;
      const y = box.y + box.height / 2;
      await page.mouse.move(box.x + box.width / 2, y);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 90, y, { steps: 9 });
      // The frame of the file at the new in point covers the picture, labelled with its time.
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
      await shot('trim-start-peek');
      await page.mouse.up();
      await peek.waitFor({ state: 'hidden' });
      // The picture and both sounds start at the same part of the file now.
      const trimmed = await savedWhen(
        page,
        (t) => clipsOf(t, [video.elementId]).pictures[0]!.media.inPoint > 0,
      );
      const after = clipsOf(trimmed, [video.elementId]);
      const moved = after.pictures[0]!.media.inPoint;
      expect(after.sounds.map(({ clip }) => (clip as { inPoint: number }).inPoint)).toEqual([
        moved,
        moved,
      ]);
      // One step of the history.
      await page.keyboard.press('Control+KeyZ');
      await savedWhen(page, (t) => clipsOf(t, [video.elementId]).pictures[0]!.media.inPoint === 0);
    }, 120_000);

    it('lets the end go past the end of the file, with the sounds following it', async () => {
      await page.locator(`[data-clip="${video.id}"]`).click();
      const edge = page.locator(`[data-clip="${video.id}"] [data-edge="end"]`);
      await edge.scrollIntoViewIfNeeded();
      const box = (await edge.boundingBox())!;
      const y = box.y + box.height / 2;
      await page.mouse.move(box.x + box.width / 2, y);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 60, y, { steps: 6 });
      await page.mouse.up();
      const longer = await savedWhen(
        page,
        (t) => clipsOf(t, [video.elementId]).pictures[0]!.duration > video.duration + 500,
      );
      const found = clipsOf(longer, [video.elementId]);
      // The picture holds the file's last frame and the sounds go silent there: their clips are as
      // long as the picture's, past the file's end.
      expect(found.sounds.map(({ clip }) => clip.duration)).toEqual([
        found.pictures[0]!.duration,
        found.pictures[0]!.duration,
      ]);
      expect(found.pictures[0]!.media.inPoint).toBe(0);
      // The inspector says Source out past the end of the file, as text.
      expect(await page.textContent('[data-studio="inspector"]')).toMatch(
        /Length\s*\d+:\d\d\.\d\d of \d+:\d\d\.\d\d/,
      );
      await shot('end-past-file');
      await page.keyboard.press('Control+KeyZ');
      await savedWhen(
        page,
        (t) => clipsOf(t, [video.elementId]).pictures[0]!.duration === video.duration,
      );
    }, 120_000);

    it('turns Loop of the picture and of its sound on and off together, one step each', async () => {
      const loopsOf = async () => {
        const { project } = await savedProject(page);
        const found = clipsOf(project.timeline, [video.elementId]);
        const element = project.layout.elements.find((entry) => entry.id === video.elementId)!;
        return {
          option: element.options.loop === true,
          sounds: found.sounds.map(({ clip }) => clip.loop),
        };
      };
      const switchOf = (name: string) => page.locator(`[data-switch="${name}"]`);
      const waitFor = async (expected: { option: boolean; sounds: boolean[] }) => {
        await until(loopsOf, (now) => JSON.stringify(now) === JSON.stringify(expected));
      };
      const before = await loopsOf();
      expect(before.sounds).toEqual([false, false]);
      // The picture's Loop (an option of the element) carries to both of its sounds.
      await page.locator(`[data-clip="${video.id}"]`).click();
      await switchOf('option-loop').click();
      await waitFor({ option: true, sounds: [true, true] });
      // A sound linked to a picture carries its Loop to the picture and to every other sound of the video.
      const first = sounds[0]!.clip.id;
      await page.locator(`[data-clip="${first}"]`).scrollIntoViewIfNeeded();
      await page.locator(`[data-clip="${first}"]`).click();
      await switchOf('clip-loop').click();
      await waitFor({ option: false, sounds: [false, false] });
      await shot('loop-linked');
      // Each is one step of the history.
      await page.keyboard.press('Control+KeyZ');
      await waitFor({ option: true, sounds: [true, true] });
      await page.keyboard.press('Control+KeyZ');
      await waitFor(before);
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

    it('leaves the results card alone when the video gets longer, and its edge lengthens it with its song and its background', async () => {
      const timeline = await savedTimeline(page);
      const end = timelineEnd(timeline);
      const clipById = (t: EditTimeline, id: string) =>
        [...t.video, ...t.audio]
          .flatMap((track): (VideoClip | AudioClip)[] => track.clips)
          .find((clip) => clip.id === id)!;
      const card = (t: EditTimeline): SceneClip => clipById(t, 'results') as SceneClip;
      expect(card(timeline).start + card(timeline).duration).toBeCloseTo(end, 3);
      // The playhead two seconds before the end: the recording makes the video longer.
      const ruler = await rulerBox(page);
      await page.mouse.click(await xOfTime(page, end - 2000), ruler.y + ruler.height / 2);
      await putRowOnTimeline(page, 'obs-mkv.mkv');
      const longer = await savedWhen(page, (t) => timelineEnd(t) > end + 1000);
      // Nothing that was there changed: the card, its song and the background under it.
      for (const id of ['results', 'results-music', 'background-results']) {
        expect(clipById(longer, id), id).toEqual(clipById(timeline, id));
      }
      const toast = page.locator('.toast', { hasText: 'the video is now' });
      await toast.waitFor();
      expect(await toast.locator('[data-toast-action]').allTextContents()).toEqual(['Fit']);
      await shot('video-longer-notice');
      // Dragging the card's right edge past the old end lengthens it, and the song linked to it.
      const edge = page.locator('[data-clip="results"] [data-edge="end"]');
      await edge.scrollIntoViewIfNeeded();
      const box = (await edge.boundingBox())!;
      const y = box.y + box.height / 2;
      await page.mouse.move(box.x + box.width / 2, y);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 40, y, { steps: 8 });
      await page.mouse.up();
      const lengthened = await savedWhen(
        page,
        (t) => card(t).duration > card(timeline).duration + 500,
      );
      const song = clipById(lengthened, 'results-music');
      const cardEnd = card(lengthened).start + card(lengthened).duration;
      expect(cardEnd).toBeGreaterThan(end + 500);
      expect(song.start + (song as { duration: number }).duration).toBeCloseTo(cardEnd, 3);
      // The background under the card is in its link, so it is lengthened with it.
      const background = clipById(lengthened, 'background-results') as {
        start: number;
        duration: number;
      };
      expect(background.start + background.duration).toBeCloseTo(cardEnd, 3);
      // One step for the drag: undone, the card, the song and the background are as they were.
      await page.keyboard.press('Control+KeyZ');
      const back = await savedWhen(page, (t) => card(t).duration === card(timeline).duration);
      for (const id of ['results-music', 'background-results']) {
        expect(clipById(back, id), id).toEqual(clipById(timeline, id));
      }
      // And the recording goes the way the other tests of this file expect.
      await page.keyboard.press('Control+KeyZ');
      await savedWhen(page, (t) => timelineEnd(t) <= end + 1);
    }, 120_000);

    it('places a recording of two hours whole, without asking, and leaves the results card as it was', async () => {
      await addFileThroughPanel(launched, sample('long-2h.mkv'));
      const long = await asset('long-2h.mkv');
      await page.click('[data-tab="media"]');
      const before = await savedTimeline(page);
      const end = timelineEnd(before);
      // The playhead early in the video: the whole file is placed from there.
      const ruler = await rulerBox(page);
      await page.mouse.click(await xOfTime(page, 1000), ruler.y + ruler.height / 2);
      await putRowOnTimeline(page, 'long-2h.mkv');
      const placed = await until(
        async () => clipsOf(await savedTimeline(page), await elementsShowing(long.sha256)).pictures,
        (found) => found.length === 1,
      );
      expect(await page.locator('dialog[open]').count()).toBe(0);
      expect(Math.abs(placed[0]!.duration - long.durationMs!)).toBeLessThan(FRAME_MS);
      // The video is as long as the recording now; the results card is as it was.
      const after = await savedTimeline(page);
      expect(Math.abs(timelineEnd(after) - (placed[0]!.start + placed[0]!.duration))).toBeLessThan(
        1,
      );
      expect(timelineEnd(after)).toBeGreaterThan(end + 3_600_000);
      const results = (t: EditTimeline) =>
        t.video.flatMap((track) => track.clips).find((clip) => clip.id === 'results');
      expect(results(after)).toEqual(results(before));
      await shot('long-video-whole');
      // The preview does not measure the loudness of a mix of hours of media sound, and says so in
      // the console; nothing else is wrong.
      expect(
        launched.consoleErrors.filter((line) => !line.includes('could not measure the loudness')),
      ).toEqual([]);
    }, 300_000);
  },
);
