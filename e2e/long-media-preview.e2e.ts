// End-to-end check that the studio measures the loudness of a mix whose sound from media files is
// longer than five minutes. The mix used to be given up once it read more than 24 windows of a
// sound (about 4.4 minutes) and the Master said "Could not be measured"; it is measured a stretch
// of windows at a time now, so a video of six minutes on the time line gets its measure.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import type { LaunchedApp } from './launch.ts';
import { launchApp } from './launch.ts';
import { addFileThroughPanel, putRowOnTimeline } from './media-panel.ts';
import { savedWhen } from './timeline-parts.ts';
import { openAutoStudio } from './studio-elements.ts';
import { makeLongVideo } from './test-videos.ts';
import { untilValue } from './timing.ts';
import { timelineEnd } from '@ord/core/edit';

const SECONDS = 6 * 60;
const RESULT = '[data-mixer="loudness-result"]';
const MIXER = '[data-studio="mixer"]';

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1000 });
}, 180_000);

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('a video of six minutes on the time line', () => {
  it('has its loudness measured in the preview, not given up', async () => {
    const folder = path.join(launched.tempDir, 'long');
    await mkdir(folder, { recursive: true });
    const file = path.join(folder, 'six-minutes.mp4');
    makeLongVideo(file, SECONDS);
    await page.click('[data-tab="media"]');
    await addFileThroughPanel(launched, file);
    await putRowOnTimeline(page, 'six-minutes.mp4');
    // The sound is on the time line, all of it: the video is now six minutes long.
    const timeline = await savedWhen(page, (saved) => timelineEnd(saved) >= SECONDS * 1000 - 1000);
    expect(timelineEnd(timeline)).toBeGreaterThanOrEqual(SECONDS * 1000 - 1000);

    await page.click('[data-tl-tab="mixer"]');
    await page.waitForSelector(MIXER, { state: 'visible' });
    const said = async (): Promise<string> =>
      (await page
        .locator(RESULT)
        .first()
        .textContent({ timeout: 1000 })
        .catch(() => null)) ?? '';
    const line = await untilValue(said, (text) => /^(Measured|Could not)/.test(text), {
      timeoutMs: 420_000,
      intervalMs: 500,
    });
    expect(line).toMatch(/^Measured -?\d+\.\d LUFS/);
  }, 600_000);
});
