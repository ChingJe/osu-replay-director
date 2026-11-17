// End-to-end check of the clip speed (Speed/Duration), on a synthetic map played by Auto and a
// video of colours (half a second of red, green, blue and white each, with a 440 Hz tone) that
// ffmpeg makes at test time:
// - the right-click menu and Ctrl+R open the Speed/Duration dialog; on the gameplay clip the item
//   is disabled and says why;
// - 150 % in the dialog shortens the clip and its linked sound, and the clip shows a speed badge;
// - the Inspector's Speed field changes the speed by dragging and typing, and the sound's pitch
//   switch is there;
// - the export plays the video by its source time (the colours of the file's own times at 150 %
//   and at 75 %) and its sound keeps its pitch, or is heard at the speed's multiple of it when
//   the pitch is not kept;
// - a clip that would run into the next clip stops there and the toast says so.
// Screenshots go to test-results/e2e.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ExportJob, ExportQueueItem, PlacedElement } from '@ord/core';
import type { EditTimeline, ElementClip, MediaAudioClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { dragField } from './field-drag.ts';
import { runExport } from './export-run.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { closeOpenDialogs } from './media-panel.ts';
import { waitForPlayback } from './player.ts';
import { savedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { savedTimeline, savedWhen, xOfTime, rulerBox } from './timeline-parts.ts';
import {
  COLOURS,
  SEGMENT_MS,
  VIDEO_MS,
  colourName,
  decodeAudio,
  dominantFrequency,
  makeVideo,
  pixelAt,
} from './test-videos.ts';

const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';
/** Where the video element goes (reference pixels). Exports are 1280×720: two thirds of that. */
const BOX = { x: 0, y: 120, width: 480, height: 270 };
const SCALE = 1280 / 1920;

let launched: LaunchedApp;
let page: Page;
let id = '';

const out = () => path.join(launched.tempDir, 'out');
const videoClipOf = (timeline: EditTimeline): ElementClip =>
  timeline.video
    .flatMap((track) => track.clips)
    .find((clip) => clip.kind === 'element' && clip.elementId === id) as ElementClip;
const soundOf = (timeline: EditTimeline): MediaAudioClip =>
  timeline.audio
    .flatMap((track) => track.clips)
    .find(
      (clip) =>
        clip.kind === 'media' && clip.source.kind === 'element' && clip.source.elementId === id,
    ) as MediaAudioClip;
const clipNode = () => page.locator(`.tl-clip[data-element="${id}"]`).first();
const dialog = 'dialog[data-dialog="clip-speed"]';

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  const videos = path.join(launched.tempDir, 'videos');
  await mkdir(videos, { recursive: true });
  makeVideo(
    path.join(videos, 'Colours.mp4'),
    ['-c:v', 'libx264', '-bf', '2', '-pix_fmt', 'yuv420p'],
    ['-c:a', 'aac'],
  );
  const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Synthetic Song.osz');
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    makeZip([
      { name: DIFFICULTY, data: syntheticOsuFile('click.wav') },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  await answerImportDialog(launched.app, [archive]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, (now) => now.playing);
  await page.keyboard.press('Space');
  await waitForPlayback(page, (now) => !now.playing);
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
  // A video element that loops and mixes its sound in: its clip comes with a linked sound clip.
  await page.click('[data-tab="elements"]');
  await page.click('[data-add-custom="video"]');
  const kind = await page.waitForFunction(() => {
    const shown = document.querySelector('.studio-insp__kind')?.textContent ?? '';
    return shown.includes('custom-') ? shown : null;
  });
  id = (await kind.jsonValue())!.split('·')[1]!.trim();
  await answerImportDialog(launched.app, [path.join(videos, 'Colours.mp4')]);
  await page.click('[data-asset-pick="file"]');
  await page.waitForFunction(
    () => document.querySelector('[data-field="option-file-name"]')?.textContent === 'Colours.mp4',
  );
  await page.evaluate((box) => {
    for (const [field, value] of [
      ['transform-x', box.x],
      ['transform-y', box.y],
      ['transform-width', box.width],
      ['transform-height', box.height],
    ] as const) {
      const input = document.querySelector(`[data-field="${field}"]`) as HTMLInputElement | null;
      if (input === null) continue;
      input.value = String(value);
      input.dispatchEvent(new Event('change'));
    }
  }, BOX);
  await page.click('[data-switch="option-loop"]');
  await page.click('[data-select="option-audio"] .select__btn');
  await page.click('[data-select="option-audio"] [data-value="mix"]');
  await savedWhen(page, (timeline) => {
    const sound = soundOf(timeline);
    return videoClipOf(timeline) !== undefined && sound !== undefined;
  });
  await page.click('[data-tab="timeline"]').catch(() => undefined);
}, 240_000);

afterAll(async () => {
  await launched?.close();
});

const layoutOf = async (): Promise<PlacedElement[]> =>
  (await savedProject(page)).project.layout.elements;

/** Opens the dialog from the clip's right-click menu. */
async function openFromMenu(selector: string): Promise<void> {
  await page.click(selector, { button: 'right' });
  await page.waitForSelector('[role="menu"] [data-item="speed"]');
  await page.click('[role="menu"] [data-item="speed"]');
  await page.waitForSelector(`${dialog}[open]`);
}

describeWithFfmpeg('the clip speed', () => {
  it('starts at 100 % with no badge', async () => {
    const timeline = await savedTimeline(page);
    expect(videoClipOf(timeline).media.speed).toBe(1);
    expect(soundOf(timeline)).toMatchObject({ speed: 1, keepPitch: true });
    expect(await page.locator('.tl-clip__speed').count()).toBe(0);
    expect((await layoutOf()).some((element) => element.id === id)).toBe(true);
  });

  it('is disabled on the gameplay clip, with the reason', async () => {
    await page.click('.tl-clip[data-kind="playfield"]', { button: 'right' });
    const item = page.locator('[role="menu"] [data-item="speed"]');
    await item.waitFor();
    expect(await item.getAttribute('aria-disabled')).toBe('true');
    expect(await item.locator('.shortcut').textContent()).toMatch(/replay.s rate/);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[role="menu"]', { state: 'detached' });
  });

  it('opens from the right-click menu, and 150 % shortens the clip and its sound together', async () => {
    const before = videoClipOf(await savedTimeline(page));
    await openFromMenu(`.tl-clip[data-element="${id}"]`);
    expect(await page.textContent(`${dialog} .speed-dialog__who`)).toMatch(/linked sound/);
    await page.fill(`${dialog} [data-field="Speed"]`, '150');
    // Chained: the length follows (to 2/3 of what it was).
    const shown = await page.inputValue(`${dialog} [data-field="Duration"]`);
    const [minutes, seconds] = shown.split(':');
    const ms = (Number(minutes) * 60 + Number(seconds)) * 1000;
    expect(ms).toBeCloseTo(before.duration / 1.5, -1);
    await saveShot(page, 'clip-speed-dialog', { stable: ['dialog[data-dialog="clip-speed"]'] });
    await page.click(`${dialog} [data-action="confirm"]`);
    const timeline = await savedWhen(
      page,
      (candidate) => videoClipOf(candidate).media.speed === 1.5,
    );
    const video = videoClipOf(timeline);
    const sound = soundOf(timeline);
    expect(video.duration).toBeCloseTo(before.duration / 1.5, -2);
    expect(sound).toMatchObject({ speed: 1.5, keepPitch: true, duration: video.duration });
    expect(video.start).toBe(before.start);
    expect(await clipNode().locator('.tl-clip__speed').textContent()).toBe('150%');
  });

  it('opens with Ctrl+R on the selected clip and closes with Esc without changing it', async () => {
    await clipNode().click();
    await page.keyboard.press('Control+KeyR');
    await page.waitForSelector(`${dialog}[open]`);
    expect(await page.inputValue(`${dialog} [data-field="Speed"]`)).toBe('150');
    await page.keyboard.press('Escape');
    await page.waitForSelector(dialog, { state: 'detached' });
    expect(videoClipOf(await savedTimeline(page)).media.speed).toBe(1.5);
  });

  it('leaves the linked sound alone when Alt is held on the right-click that opens the menu', async () => {
    const before = await savedTimeline(page);
    await page.click(`.tl-clip[data-element="${id}"]`, { button: 'right', modifiers: ['Alt'] });
    await page.waitForSelector('[role="menu"] [data-item="speed"]');
    // Alt is let go before the item is chosen: it counted when the menu opened.
    await page.click('[role="menu"] [data-item="speed"]');
    await page.waitForSelector(`${dialog}[open]`);
    expect(await page.textContent(`${dialog} .speed-dialog__who`)).not.toMatch(/linked sound/);
    await page.fill(`${dialog} [data-field="Speed"]`, '200');
    await page.click(`${dialog} [data-action="confirm"]`);
    const after = await savedWhen(page, (timeline) => videoClipOf(timeline).media.speed === 2);
    expect(soundOf(after)).toMatchObject({
      speed: soundOf(before).speed,
      duration: soundOf(before).duration,
    });
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (timeline) => videoClipOf(timeline).media.speed === 1.5);
  });

  it('refuses a speed out of range in the dialog', async () => {
    await clipNode().click();
    await page.keyboard.press('Control+KeyR');
    await page.waitForSelector(`${dialog}[open]`);
    await page.fill(`${dialog} [data-field="Speed"]`, '5');
    expect(await page.textContent(`${dialog} [data-warning]`)).toMatch(/10% to 1000%/);
    expect(await page.isDisabled(`${dialog} [data-action="confirm"]`)).toBe(true);
    await page.click(`${dialog} [data-action="cancel"]`);
    await page.waitForSelector(dialog, { state: 'detached' });
  });

  it('is set in the Inspector by dragging and typing, and the sound has a pitch switch', async () => {
    await clipNode().click();
    const field = page.locator('[data-field="clip-speed"]');
    await field.waitFor();
    expect(Number(await field.inputValue())).toBe(150);
    const lengthBefore = videoClipOf(await savedTimeline(page)).duration;
    const drag = await dragField(page, field, [10, 20, 30]);
    expect(drag.after).toBeGreaterThan(drag.before);
    const dragged = await savedWhen(page, (timeline) => videoClipOf(timeline).media.speed > 1.5);
    expect(videoClipOf(dragged).duration).toBeLessThan(lengthBefore);
    // Typed: back to 150 %.
    await field.fill('150');
    await field.dispatchEvent('change');
    await savedWhen(page, (timeline) => Math.abs(videoClipOf(timeline).media.speed - 1.5) < 1e-6);
    await page.locator(`.tl-clip[data-kind="media"]`).first().click();
    await page.waitForSelector('[data-switch="clip-keep-pitch"]');
    expect(await page.getAttribute('[data-switch="clip-keep-pitch"]', 'aria-checked')).toBe('true');
  });

  /** An export job of what the studio shows, made small, with only the video's sound left audible. */
  async function job(
    name: string,
    tone: boolean,
  ): Promise<{ item: ExportQueueItem; job: ExportJob }> {
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.click('#export-start');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    const queue = await invoke(page, 'export.queue', {});
    const queued = queue.items.at(-1)!;
    await invoke(page, 'export.cancel', { id: queued.id });
    const copy = structuredClone(queued.job);
    copy.video = { ...copy.video, width: 1280, height: 720, fps: 30 };
    copy.video.motionBlur = { ...copy.video.motionBlur, enabled: false };
    copy.output = { folder: out(), fileNameTemplate: name, range: null };
    copy.timeline.master.normalize = false;
    for (const track of copy.timeline.audio) {
      const ours = track.clips.some(
        (clip) =>
          clip.kind === 'media' && clip.source.kind === 'element' && clip.source.elementId === id,
      );
      track.muted = !(ours && tone);
    }
    const exported = await runExport(page, copy);
    expect(exported.error).toBeNull();
    return { item: exported, job: copy };
  }

  /** The colours the export shows in the video's box at `rel` ms into the clip, and what the file shows there. */
  function checkColours(item: ExportQueueItem, job: ExportJob): void {
    const video = videoClipOf(job.timeline);
    const file = path.join(out(), item.fileName);
    const x = Math.round((BOX.x + BOX.width / 2) * SCALE);
    const y = Math.round((BOX.y + BOX.height / 2) * SCALE);
    let checked = 0;
    for (let rel = 100; rel < video.duration - 100; rel += 130) {
      const at = video.media.inPoint + rel * video.media.speed;
      const edge = Math.abs((((at % SEGMENT_MS) + SEGMENT_MS) % SEGMENT_MS) - SEGMENT_MS / 2);
      // Not near the change of colour: a frame is up to a frame off there.
      if (SEGMENT_MS / 2 - edge < 90) continue;
      const wanted = COLOURS[Math.floor((at % VIDEO_MS) / SEGMENT_MS)]![0];
      const shown = colourName(pixelAt(file, (video.start + rel) / 1000, x, y));
      expect(shown, `${rel} ms into the clip, file time ${Math.round(at)}`).toBe(wanted);
      checked++;
    }
    expect(checked).toBeGreaterThan(4);
  }

  it('exports the video by its source time at 150 %, and its sound keeps the pitch', async () => {
    const { item, job: made } = await job('speed-150', true);
    checkColours(item, made);
    const video = videoClipOf(made.timeline);
    const samples = decodeAudio(path.join(out(), item.fileName));
    expect(
      Math.abs(
        dominantFrequency(
          samples,
          video.start + 300,
          video.start + video.duration - 300,
          150,
          1500,
        ) - 440,
      ),
    ).toBeLessThanOrEqual(3);
  });

  it('without keeping the pitch, its sound is 150 % of the frequency', async () => {
    await page.locator(`.tl-clip[data-kind="media"]`).first().click();
    await page.click('[data-switch="clip-keep-pitch"]');
    await savedWhen(page, (timeline) => !soundOf(timeline).keepPitch);
    const { item, job: made } = await job('speed-150-nopitch', true);
    const video = videoClipOf(made.timeline);
    const samples = decodeAudio(path.join(out(), item.fileName));
    expect(
      Math.abs(
        dominantFrequency(
          samples,
          video.start + 300,
          video.start + video.duration - 300,
          150,
          1500,
        ) - 660,
      ),
    ).toBeLessThanOrEqual(3);
    await page.click('[data-switch="clip-keep-pitch"]');
    await savedWhen(page, (timeline) => soundOf(timeline).keepPitch);
  });

  it('exports at 75 % by the source time too, with the pitch kept', async () => {
    await openFromMenu(`.tl-clip[data-element="${id}"]`);
    await page.fill(`${dialog} [data-field="Speed"]`, '75');
    await page.click(`${dialog} [data-action="confirm"]`);
    await savedWhen(page, (timeline) => Math.abs(videoClipOf(timeline).media.speed - 0.75) < 1e-6);
    const { item, job: made } = await job('speed-75', true);
    checkColours(item, made);
    const video = videoClipOf(made.timeline);
    const samples = decodeAudio(path.join(out(), item.fileName));
    expect(
      Math.abs(
        dominantFrequency(
          samples,
          video.start + 300,
          video.start + video.duration - 300,
          150,
          1500,
        ) - 440,
      ),
    ).toBeLessThanOrEqual(3);
  });

  it('stops at the next clip when slowed down and says so in a toast', async () => {
    // Back to 100 %, then two cuts and the middle piece deleted leave a gap before the next piece.
    await openFromMenu(`.tl-clip[data-element="${id}"]`);
    await page.fill(`${dialog} [data-field="Speed"]`, '100');
    await page.click(`${dialog} [data-action="confirm"]`);
    const whole = videoClipOf(await savedWhen(page, (t) => videoClipOf(t).media.speed === 1));
    await rulerBox(page);
    const cutAt = async (ms: number): Promise<void> => {
      await clipNode().click();
      await page.mouse.click(await xOfTime(page, ms), (await rulerBox(page)).y + 8);
      await page.keyboard.press('Control+KeyK');
    };
    // The later cut first: the first piece (what the first clip on the track is) then holds the other.
    await cutAt(whole.start + whole.duration * 0.5);
    await cutAt(whole.start + whole.duration * 0.3);
    const pieces = await savedWhen(page, (t) =>
      t.video.some(
        (track) =>
          track.clips.filter((c) => c.kind === 'element' && c.elementId === id).length === 3,
      ),
    );
    const [first, middle, last] = pieces.video
      .flatMap((track) => track.clips)
      .filter((c): c is ElementClip => c.kind === 'element' && c.elementId === id)
      .sort((a, b) => a.start - b.start);
    await page.locator(`.tl-clip[data-clip="${middle!.id}"]`).click();
    await page.keyboard.press('Delete');
    await savedWhen(
      page,
      (t) => !t.video.flatMap((track) => track.clips).some((c) => c.id === middle!.id),
    );
    await page.locator(`.tl-clip[data-clip="${first!.id}"]`).click({ button: 'right' });
    await page.click('[role="menu"] [data-item="speed"]');
    await page.waitForSelector(`${dialog}[open]`);
    await page.fill(`${dialog} [data-field="Speed"]`, '50');
    expect(await page.textContent(`${dialog} [data-warning]`)).toMatch(/cut to/);
    await page.click(`${dialog} [data-action="confirm"]`);
    await page
      .locator('.toast', { hasText: /ends where the next clip/ })
      .waitFor({ timeout: 10_000 });
    const after = await savedWhen(page, (t) =>
      t.video
        .flatMap((track) => track.clips)
        .some((c) => c.id === first!.id && c.kind === 'element' && c.media.speed === 0.5),
    );
    const stopped = after.video.flatMap((track) => track.clips).find((c) => c.id === first!.id)!;
    expect(stopped.start + (stopped as ElementClip).duration).toBeCloseTo(last!.start, 0);
    // Nothing else moved, and one undo takes the whole change back.
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) =>
      t.video
        .flatMap((track) => track.clips)
        .some((c) => c.id === first!.id && c.kind === 'element' && c.media.speed === 1),
    );
    // The Inspector's drag into the next clip says so at its end, as the dialog does.
    await page.waitForFunction(() => document.querySelectorAll('.toast').length === 0, undefined, {
      timeout: 15_000,
    });
    await page.locator(`.tl-clip[data-clip="${first!.id}"]`).click();
    const field = page.locator('[data-field="clip-speed"]');
    await field.waitFor();
    await dragField(page, field, [-20, -40, -80, -120]);
    await page
      .locator('.toast', { hasText: /ends where the next clip/ })
      .waitFor({ timeout: 10_000 });
    const dragged = (await savedTimeline(page)).video
      .flatMap((track) => track.clips)
      .find((c) => c.id === first!.id) as ElementClip;
    expect(dragged.start + dragged.duration).toBeCloseTo(last!.start, 0);
    expect(launched.consoleErrors).toEqual([]);
    await closeOpenDialogs(page).catch(() => undefined);
  });
});
