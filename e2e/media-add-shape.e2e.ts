// End-to-end check of what a picture or video put on the time line from the Media tab gets: a box
// of the file's proportions (a portrait file is not given a 16:9 box), and, for a video, one clip
// of its own length that plays once, with its sound as a linked clip, all in one step of the
// history. ffmpeg makes the video (a 90x160 portrait with a tone) at test time. Screenshots go
// to test-results/e2e.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ElementClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { solidPng } from '../test-support/images.ts';
import { answerImportDialog, invoke, launchApp, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { closeOpenDialogs } from './media-panel.ts';
import { savedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { openAutoStudio } from './studio-elements.ts';
import { ffmpeg } from './test-videos.ts';

const VIDEO_MS = 1500;

let launched: LaunchedApp;
let page: Page;
const hashes = new Map<string, string>();

const row = (name: string): string => `[data-media="${hashes.get(name)}"]`;

/** Puts the file in the library, then in the project and on the time line from the Media tab. */
async function addFromMedia(name: string, types: ('png' | 'mp4')[]): Promise<void> {
  await answerImportDialog(launched.app, [path.join(launched.tempDir, name)]);
  const added = await invoke(page, 'dialog.pickAsset', { types });
  hashes.set(name, added!.sha256);
  await page.click('[data-media-import]');
  await page.click(`[data-import="${added!.sha256}"]`);
  await page.click('dialog[data-dialog="media-import"] [data-action="confirm"]');
  await page.waitForSelector('dialog[data-dialog="media-import"]', { state: 'detached' });
  await page.waitForSelector(row(name));
  await page.hover(row(name));
  await page.click(`${row(name)} [data-media-use]`);
  await until(
    async () => (await savedProject(page)).project.layout.elements,
    (elements) => elements.some((element) => element.options.file === added!.sha256),
  );
}

const elementOf = async (name: string) =>
  (await savedProject(page)).project.layout.elements.find(
    (element) => element.options.file === hashes.get(name),
  )!;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await writeFile(path.join(launched.tempDir, 'tall.png'), solidPng(27, 48, [200, 60, 60, 255]));
  ffmpeg([
    '-f',
    'lavfi',
    '-i',
    `color=c=blue:s=90x160:r=10:d=${VIDEO_MS / 1000}`,
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=440:sample_rate=48000:duration=${VIDEO_MS / 1000}`,
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-shortest',
    path.join(launched.tempDir, 'tall.mp4'),
  ]);
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.click('[data-tab="media"]');
}, 120_000);

// A test that failed must not leave a dialog over the page for the tests after it.
afterEach(async () => {
  if (page) await closeOpenDialogs(page).catch(() => undefined);
});

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('a picture or video put on the time line from Media', () => {
  it('gives a portrait picture a portrait box with the area of the default one', async () => {
    await addFromMedia('tall.png', ['png']);
    const { rect } = await elementOf('tall.png');
    expect(rect!.width / rect!.height).toBeCloseTo(27 / 48, 2);
    expect(rect!.width * rect!.height).toBeCloseTo(320 * 180, -2);
    expect(rect!.x + rect!.width / 2).toBeCloseTo(960, 0);
    expect(rect!.y + rect!.height / 2).toBeCloseTo(540, 0);
  });

  it('gives a portrait video a portrait box, one clip of its own length, and a linked sound', async () => {
    const before = (await savedProject(page)).project.timeline;
    const playhead = await page.evaluate(() => window.__ordTestPreview!.time());
    await addFromMedia('tall.mp4', ['mp4']);
    const element = await elementOf('tall.mp4');
    expect(element.rect!.width / element.rect!.height).toBeCloseTo(90 / 160, 2);
    expect(element.options).toMatchObject({ loop: false, audio: 'mix' });
    const { timeline } = (await savedProject(page)).project;
    const clips = timeline.video.flatMap((track) =>
      track.clips.filter(
        (clip): clip is ElementClip => clip.kind === 'element' && clip.elementId === element.id,
      ),
    );
    expect(clips).toHaveLength(1);
    const clip = clips[0]!;
    // The length of the video (to a frame), from the playhead, not over the whole play.
    // On a frame of the 60 fps video, the nearest to the playhead.
    const frameMs = 1000 / 60;
    expect(clip.start / frameMs).toBeCloseTo(Math.round(clip.start / frameMs), 6);
    expect(Math.abs(clip.start - playhead)).toBeLessThanOrEqual(frameMs / 2 + 1e-6);
    expect(Math.abs(clip.duration - VIDEO_MS)).toBeLessThan(70);
    expect(clip.replay).toBeNull();
    const sound = timeline.audio
      .flatMap((track) => track.clips)
      .find(
        (c) =>
          c.kind === 'media' && c.source.kind === 'element' && c.source.elementId === element.id,
      )!;
    expect(sound).toMatchObject({ start: clip.start, duration: clip.duration, inPoint: 0 });
    expect(
      timeline.links.some((l) => l.clips.includes(clip.id) && l.clips.includes(sound.id)),
    ).toBe(true);
    await saveShot(page, 'media-portrait-video', { stable: ['.playback-stage canvas'] });
    // One Ctrl+Z takes all of it back.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Control+KeyZ');
    await until(
      async () => (await savedProject(page)).project.layout.elements,
      (elements) => !elements.some((e) => e.options.file === hashes.get('tall.mp4')),
    );
    const after = (await savedProject(page)).project.timeline;
    expect(after.links).toEqual(before.links);
    expect(after.audio).toEqual(before.audio);
  });
});
