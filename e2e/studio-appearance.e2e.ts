// End-to-end check of the clips of elements that are on screen only at times, on a synthetic map
// with a long intro and a long break played by Auto: a new project lays the skip button only over
// the skippable intro and the countdown only over the intro and the break; the timeline shows
// what a longer clip cannot show as dimmed. Screenshots go to test-results/e2e.
import path from 'node:path';
import type { EditTimeline, ElementClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { osuFile } from '../test-support/osu-file.ts';
import { launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForStableLayout } from './layout.ts';
import { savedTimeline } from './timeline-parts.ts';
import { openAutoStudio } from './studio-elements.ts';

let launched: LaunchedApp;
let page: Page;

/**
 * A map whose first object is at 9 s (an intro of 7 s to skip, 9 s long, counted down) and a
 * break from 12 s to 16 s between the objects.
 */
const OSU = osuFile({
  general: { AudioFilename: 'click.wav', AudioLeadIn: 0, Mode: 0, StackLeniency: undefined },
  metadata: {
    Title: 'Synthetic Song',
    Artist: 'Synthetic Artist',
    Creator: 'Test Mapper',
    Version: 'Auto Test',
  },
  difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 9 },
  events: ['2,12000,16000'],
  timingPoints: ['0,500,4,1,0,70,1,0'],
  hitObjects: [
    '100,100,9000,5,0,0:0:0:0:',
    '220,140,10000,1,2,0:0:0:0:',
    '340,100,11000,1,0,0:0:0:0:',
    '100,260,17000,1,0,0:0:0:0:',
    '300,260,18000,1,0,0:0:0:0:',
  ],
});

async function shot(name: string): Promise<void> {
  await waitForStableLayout(page, ['.playback-stage canvas', '[data-studio="timeline"]']);
  await page.screenshot({ path: path.join(screenshotDir, `${name}.png`) });
}

const clipsOf = (timeline: EditTimeline, elementId: string): ElementClip[] =>
  timeline.video.flatMap((track) =>
    track.clips.filter(
      (clip): clip is ElementClip => clip.kind === 'element' && clip.elementId === elementId,
    ),
  );

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  // "Skip intro automatically" (on by default) starts the video at the skip target: no skip button.
  await page.click('#settings-button');
  await page.click('[data-category="playback"]');
  await page.click('[data-setting="skip-intro"] [data-switch="skipIntro"]');
  await page.click('[data-settings="close"]');
  await page.waitForSelector('.settings', { state: 'detached' });
  await openAutoStudio(launched, OSU);
  await page.setViewportSize({ width: 1600, height: 1000 });
});

afterAll(async () => {
  await launched?.close();
});

describe('elements seen only at times', () => {
  it('lays the skip button over the skippable intro and the countdown over the intro and the break', async () => {
    const timeline = await savedTimeline(page);
    const play = timeline.video.flatMap((track) => track.clips).find((c) => c.kind === 'gameplay')!;
    if (play.kind !== 'gameplay') throw new Error('no gameplay');
    const skip = clipsOf(timeline, 'skip');
    // The attempt starts at 0 and the intro can be skipped up to 7 s (2 s before the first object).
    expect(skip.map((clip) => [clip.start - play.start, clip.duration])).toEqual([[0, 7000]]);
    const countdown = clipsOf(timeline, 'countdown');
    // The intro until the first object appears (9 s − 0.45 s of preempt at AR 9... read from the
    // clips: it starts with the attempt), then the break.
    expect(countdown).toHaveLength(2);
    expect(countdown[0]!.start).toBe(play.start);
    expect(countdown[0]!.duration).toBeGreaterThan(8000);
    expect(countdown[0]!.duration).toBeLessThan(9000);
    expect(countdown[1]!.start - play.start).toBe(12_000);
    expect(countdown[1]!.duration).toBe(4000);
    // The other elements of the look keep their clip over the whole play.
    const accuracy = clipsOf(timeline, 'skinAccuracy');
    expect(accuracy.map((clip) => clip.duration)).toEqual([play.outPoint - play.inPoint]);
  });

  it('shows no dimmed part on clips that are exactly where the element is seen', async () => {
    const timeline = await savedTimeline(page);
    const group = timeline.groups.find((entry) => entry.kind === 'video' && entry.collapsed)!;
    await page.click(`[data-group-head="${group.id}"] [data-act="collapse"]`);
    const skip = clipsOf(timeline, 'skip')[0]!;
    const node = page.locator(`[data-clip="${skip.id}"]`);
    await node.waitFor();
    expect(await node.locator('[data-unseen]').count()).toBe(0);
    await shot('timeline-appearance-exact');
  });

  it('dims the part of a longer clip where the element cannot be seen', async () => {
    const before = await savedTimeline(page);
    const skip = clipsOf(before, 'skip')[0]!;
    const node = page.locator(`[data-clip="${skip.id}"]`);
    await node.scrollIntoViewIfNeeded();
    const box = (await node.boundingBox())!;
    const edge = (await node.locator('[data-edge="end"]').boundingBox())!;
    // Stretch the end edge to the right: the clip now covers time the game never shows a skip in.
    await page.mouse.move(edge.x + edge.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(edge.x + edge.width / 2 + 160, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
    const after = await savedTimeline(page);
    const stretched = clipsOf(after, 'skip')[0]!;
    expect(stretched.duration).toBeGreaterThan(skip.duration);
    const dimmed = node.locator('[data-unseen]');
    await dimmed.first().waitFor();
    expect(await dimmed.count()).toBe(1);
    const clipBox = (await node.boundingBox())!;
    const dimBox = (await dimmed.first().boundingBox())!;
    // The dimmed part starts where the old clip ended and runs to the clip's new end.
    expect(dimBox.x - clipBox.x).toBeGreaterThan(box.width - 3);
    expect(dimBox.x - clipBox.x).toBeLessThan(box.width + 3);
    expect(dimBox.x + dimBox.width).toBeGreaterThan(clipBox.x + clipBox.width - 3);
    await shot('timeline-appearance-dimmed');
    await page.setViewportSize({ width: 1280, height: 720 });
    await shot('timeline-appearance-dimmed-720');
  });
});
