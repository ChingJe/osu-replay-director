// End-to-end check of the fades of a clip on the timeline: the small handles at the top corners of
// a gameplay clip fade its picture, and its game sound fades with it (linked fades) unless Alt is
// held or the link's fades are unlinked in the inspector; the inspector shows the Picture and
// Sound sections of a play and the signal path of a game sound; and the preview draws the picture
// in the middle of a fade as an export does, neither black nor in full. Screenshots go to
// test-results/e2e (and ORD_TIMELINE_SHOTS, when set).
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { AudioClip, EditTimeline, GameplayClip, VideoClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import type { LaunchedApp } from './launch.ts';
import { screenshotDir } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import {
  comparePreviewWithExport,
  onFrameGrid,
  playStart,
  previewLevel,
  waitForPreview,
} from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import { dragTo, savedTimeline, savedWhen } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;
let render: { log: string[]; errors: string[] };
let from = 0;

/** A screenshot at the two window sizes the user has: 1920×1080 and 1280×720. */
async function shot(name: string): Promise<void> {
  const before = page.viewportSize()!;
  await mkdir(screenshotDir, { recursive: true });
  for (const [width, height] of [
    [1920, 1080],
    [1280, 720],
  ] as const) {
    await page.setViewportSize({ width, height });
    await waitForStableLayout(page, ['.playback-stage canvas', '[data-studio="timeline"]']);
    await page.screenshot({ path: path.join(screenshotDir, `${name}-${width}.png`) });
    const extra = process.env.ORD_TIMELINE_SHOTS;
    if (extra) {
      await mkdir(extra, { recursive: true });
      await page.screenshot({ path: path.join(extra, `${name}-${width}.png`) });
    }
  }
  await page.setViewportSize(before);
}

/** The play on the main track and the game sound linked to it, in a saved time line. */
function pair(timeline: EditTimeline): { video: GameplayClip; audio: AudioClip } {
  const video = timeline.video
    .find((track) => track.id === 'main')!
    .clips.find((clip): clip is GameplayClip => clip.kind === 'gameplay')!;
  const link = timeline.links.find((entry) => entry.video === video.id)!;
  const audio = timeline.audio
    .flatMap((track) => track.clips)
    .find((clip) => clip.id === link.audio)!;
  return { video, audio };
}

const fades = (clip: VideoClip | AudioClip): [number, number] => [clip.fadeInMs, clip.fadeOutMs];

/** The link of the clip `id`. */
const linkOf = (timeline: EditTimeline, id: string) =>
  timeline.links.find((link) => link.video === id || link.audio === id)!;

/** Drags the fade handle `side` of the clip `id` by `ms` of video time (to the right when positive); Alt held when asked. */
async function dragHandle(id: string, side: 'in' | 'out', ms: number, alt = false): Promise<void> {
  const handle = page.locator(`[data-clip="${id}"] .tl-fade--${side}`);
  await handle.scrollIntoViewIfNeeded();
  const box = (await handle.boundingBox())!;
  const px = Number(await page.getAttribute('[data-px-per-ms]', 'data-px-per-ms'));
  if (alt) await page.keyboard.down('Alt');
  await dragTo(
    page,
    box.x + box.width / 2,
    box.y + box.height / 2,
    box.x + box.width / 2 + ms * px,
  );
  if (alt) await page.keyboard.up('Alt');
}

beforeAll(async () => {
  ({ launched, page, render } = await launchWithLongMap());
  await openStudioWith(
    page,
    true,
    () => undefined,
    () => {},
  );
  const timeline = (await savedProject(page)).project.timeline;
  from = onFrameGrid(playStart(timeline));
  await page.setViewportSize({ width: 1920, height: 1080 });
  await waitForPreview(page, (now) => now.ready, 120_000);
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

describe('the fade handles of a gameplay clip', () => {
  it('fade the picture and, linked, the game sound with it, as one step', async () => {
    const { video, audio } = pair(await savedTimeline(page));
    expect(fades(video)).toEqual([0, 0]);
    expect(fades(audio)).toEqual([0, 0]);
    expect(await page.locator(`[data-clip="${video.id}"] .tl-fade`).count()).toBe(2);
    await dragHandle(video.id, 'in', 1000);
    const after = pair(await savedWhen(page, (t) => pair(t).video.fadeInMs > 0));
    expect(after.video.fadeInMs).toBeGreaterThan(800);
    expect(after.video.fadeInMs).toBeLessThan(1200);
    // The linked sound follows, to the same length; the fade out is untouched.
    expect(fades(after.audio)).toEqual([after.video.fadeInMs, 0]);
    // The picture shows the fade: a darkened triangle over the clip's start.
    expect(await page.locator(`[data-clip="${video.id}"] .tl-fade-shade`).count()).toBe(1);
    expect(await page.locator(`[data-clip="${video.id}"] .tl-fade-ramp`).count()).toBe(1);
    await shot('clip-fades-in');
    // One drag, one step for both clips.
    await page.keyboard.press('Control+KeyZ');
    const undone = pair(await savedWhen(page, (t) => pair(t).video.fadeInMs === 0));
    expect(fades(undone.audio)).toEqual([0, 0]);
  });

  it('change only this clip with Alt, and a double-click on a handle removes its fade', async () => {
    const { video } = pair(await savedTimeline(page));
    await dragHandle(video.id, 'in', 1000, true);
    const alone = pair(await savedWhen(page, (t) => pair(t).video.fadeInMs > 0));
    expect(alone.video.fadeInMs).toBeGreaterThan(800);
    expect(fades(alone.audio)).toEqual([0, 0]);
    await page.locator(`[data-clip="${video.id}"] .tl-fade--in`).dblclick();
    await savedWhen(page, (t) => pair(t).video.fadeInMs === 0);
  });

  it('change only the picture after the link’s fades are unlinked in the inspector', async () => {
    const { video } = pair(await savedTimeline(page));
    const node = page.locator(`[data-clip="${video.id}"]`);
    await node.scrollIntoViewIfNeeded();
    const box = (await node.boundingBox())!;
    await node.click({ position: { x: Math.min(60, box.width / 2), y: box.height / 2 } });
    // A play has a Picture section and a Sound section, and the switch that links the two.
    await page.waitForSelector('[data-field="clip-fade-in"]');
    const sections = await page.locator('.studio-sec').allTextContents();
    expect(sections).toEqual(expect.arrayContaining(['Picture', 'Sound']));
    expect(await page.locator('[data-field="sound-fade-in"]').count()).toBe(1);
    expect(await page.getAttribute('[data-switch="link-fades"]', 'aria-checked')).toBe('true');
    await shot('clip-fades-inspector');
    // Typing the picture's fade in the inspector fades the sound with it while they are linked.
    await page.fill('[data-field="clip-fade-in"]', '0.5');
    await page.keyboard.press('Enter');
    const typed = pair(await savedWhen(page, (t) => pair(t).video.fadeInMs === 500));
    expect(fades(typed.audio)).toEqual([500, 0]);
    // Unlinked, the picture's fade is its own.
    await page.click('[data-switch="link-fades"]');
    await savedWhen(page, (t) => !linkOf(t, video.id).fadesLinked);
    await dragHandle(video.id, 'out', -1000);
    const apart = pair(await savedWhen(page, (t) => pair(t).video.fadeOutMs > 0));
    expect(apart.video.fadeOutMs).toBeGreaterThan(800);
    expect(fades(apart.audio)).toEqual([500, 0]);
    // Linking them again copies the fades of the clip that is selected.
    await page.click('[data-switch="link-fades"]');
    const joined = pair(await savedWhen(page, (t) => linkOf(t, video.id).fadesLinked));
    expect(fades(joined.audio)).toEqual(fades(joined.video));
    await page.keyboard.press('Control+KeyZ');
    await savedWhen(page, (t) => !linkOf(t, video.id).fadesLinked);
  });

  it('names what an undo undoes for a person: no field names of the program', async () => {
    const { video } = pair(await savedTimeline(page));
    await dragHandle(video.id, 'in', 600);
    await savedWhen(page, (t) => pair(t).video.fadeInMs > 500);
    await page.keyboard.press('Control+KeyZ');
    const toast = await page.locator('.toast').last().textContent();
    expect(toast).toContain('Undid');
    expect(toast).not.toMatch(/fadeInMs|fadeOutMs|gainDb|volumeDb/);
  });
});

describe('the inspector of a game sound', () => {
  it('writes the signal path of each stem, adding the stages up', async () => {
    const { audio } = pair(await savedTimeline(page));
    const node = page.locator(`[data-clip="${audio.id}"]`);
    await node.scrollIntoViewIfNeeded();
    const box = (await node.boundingBox())!;
    await node.click({ position: { x: Math.min(60, box.width / 2), y: box.height / 2 } });
    await page.waitForSelector('[data-studio="signal-path"]');
    const lines = await page.locator('[data-studio="signal-path"]').allTextContents();
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain('Hitsounds: clip 0.0 · stem Hitsounds 0.0');
    expect(lines[1]).toContain('Master — (normalization sets the level)');
    expect(lines[1]).toMatch(/= 0\.0 dB$/);
    // The clip's gain goes into the sum.
    await page.fill('.studio-insp [data-field="clip-gain"]', '-6');
    await page.keyboard.press('Enter');
    await savedWhen(page, (t) => pair(t).audio.gainDb === -6);
    const path = page.locator('[data-studio="signal-path"]').first();
    const deadline = Date.now() + 10_000;
    let shown = (await path.textContent()) ?? '';
    while (!shown.endsWith('= -6.0 dB')) {
      if (Date.now() > deadline) throw new Error(`The signal path reads: ${shown}`);
      await page.waitForTimeout(100);
      shown = (await path.textContent()) ?? '';
    }
    await page.keyboard.press('Control+KeyZ');
  });
});

describeWithFfmpeg('the fade in the preview and in an export', () => {
  it('draws the picture in the middle of a fade as the export does: neither black nor in full', async () => {
    const { video } = pair(await savedTimeline(page));
    // The span of the range is marked in the project, then the studio is opened again on it.
    await openStudioWith(
      page,
      false,
      () => undefined,
      (project) => {
        project.inOut = { in: from, out: from + 3000 };
        // The fades the tests before made are taken off, and the link's fades linked again.
        const main = project.timeline.video.find((track) => track.id === 'main')!;
        const play = main.clips.find((clip) => clip.kind === 'gameplay')!;
        const link = project.timeline.links.find((entry) => entry.video === play.id)!;
        for (const clip of [play, ...project.timeline.audio.flatMap((track) => track.clips)]) {
          if (clip.id === play.id || clip.id === link.audio) {
            clip.fadeInMs = 0;
            clip.fadeOutMs = 0;
          }
        }
        link.fadesLinked = true;
      },
    );
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    await dragHandle(video.id, 'in', 1000);
    const faded = pair(await savedWhen(page, (t) => pair(t).video.fadeInMs > 800));
    expect(faded.video.fadeInMs).toBeLessThan(1200);
    const { unequal } = await comparePreviewWithExport(page, from, {
      span: 3000,
      scenarios: [
        { name: 'fading in', at: 300 },
        { name: 'half faded in', at: 500 },
        { name: 'faded in', at: 1500 },
      ],
    });
    expect(unequal).toEqual([]);
    const during = await previewLevel(page, from + 300);
    const after = await previewLevel(page, from + 1500);
    expect(during).toBeGreaterThan(0);
    expect(during).toBeLessThan(after * 0.6);
    expect(render.errors).toEqual([]);
  }, 900_000);

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
