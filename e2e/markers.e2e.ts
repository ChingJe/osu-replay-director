// End-to-end check of the player's timeline markers: the synthetic replay
// (`synthetic-replay.ts`) misses the second circle and hits the third for a
// 100, so its timeline has one miss marker and one 100 marker. A click on a
// marker moves the playback a second before it, paused; with the miss
// markers hidden, the next-marker key only goes to the 100. A replay that
// never clicks on a map with HP 10 fails: a flag marks where, and the rest of
// the timeline is greyed out; the play ends there with the project's failure
// effect. Auto's timeline has no markers and says why.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { EditTimeline, TimelineEdit } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { osrFile } from '../test-support/osr.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTimeline, playbackSnapshot, waitForPlayback } from './player.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticBeatmapMd5, syntheticReplayFile } from './synthetic-replay.ts';
import { saveShot } from './shots.ts';

let launched: LaunchedApp;
let page: Page;

const OSU_TEXT = syntheticOsuFile('click.wav');

/** Sixty circles at HP 10: missing them all fails long before the end. */
const FAIL_TEXT = osuFile({
  general: { AudioFilename: 'click.wav', AudioLeadIn: 0, Mode: 0 },
  metadata: {
    Title: 'Fail Song',
    Artist: 'Synthetic Artist',
    Creator: 'Test Mapper',
    Version: 'Fail',
  },
  difficulty: { HPDrainRate: 10 },
  hitObjects: Array.from(
    { length: 20 },
    (_, k) => `${100 + (k % 5) * 70},200,${1000 + k * 300},1,0`,
  ),
});

/** The times of the markers of `kind` on the timeline. */
/** Goes back to the library and plays the replay of the set titled `title`. */
async function playReplayOf(title: string): Promise<void> {
  if (await page.$('.playback')) {
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  }
  await page.locator('.library-set', { hasText: title }).click();
  await page.waitForFunction(
    (text) => document.querySelector('#detail')?.textContent?.includes(text),
    title,
  );
  await page.click('#detail [data-replay] [data-action="play-replay"]');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
}

async function markerTimes(kind: string): Promise<number[]> {
  return page.$$eval(`.timeline__marker[data-kind="${kind}"]`, (markers) =>
    markers.map((marker) => Number((marker as HTMLElement).dataset.time)),
  );
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1280, height: 720 });
  const picked = path.join(launched.tempDir, 'picked');
  await mkdir(picked, { recursive: true });
  const set = path.join(picked, 'Synthetic Artist - Synthetic Song.osz');
  const replay = path.join(picked, 'Synthetic Player - Synthetic Song.osr');
  await writeFile(
    set,
    makeZip([
      { name: 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu', data: OSU_TEXT },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  await writeFile(replay, syntheticReplayFile(OSU_TEXT));
  const failSet = path.join(picked, 'Synthetic Artist - Fail Song.osz');
  const failReplay = path.join(picked, 'Synthetic Player - Fail Song.osr');
  await writeFile(
    failSet,
    makeZip([
      { name: 'Synthetic Artist - Fail Song (Test Mapper) [Fail].osu', data: FAIL_TEXT },
      { name: 'click.wav', data: clickTrackWav(14000), deflate: true },
    ]),
  );
  await writeFile(
    failReplay,
    osrFile({
      beatmapMd5: syntheticBeatmapMd5(FAIL_TEXT),
      playerName: 'Synthetic Player',
      counts: { miss: 60 },
      // A frame every 50 ms (the fail comes at the first frame after the health runs out).
      frames: Array.from({ length: 281 }, (_, k) => ({ time: k * 50, x: 256, y: 192, buttons: 0 })),
    }),
  );
  await answerImportDialog(launched.app, [set, replay, failSet, failReplay]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="2"]');
});

afterAll(async () => {
  await launched?.close();
});

describe('timeline markers', () => {
  it('marks the miss and the 100 of the replay, and a click jumps a second before one', async () => {
    await playReplayOf('Synthetic Song');
    await waitForPlayback(page, (state) => state.playing);
    await page.keyboard.press('Space');
    await waitForPlayback(page, (state) => !state.playing);

    const misses = await markerTimes('miss');
    const hundreds = await markerTimes('hit100');
    expect(misses).toHaveLength(1);
    expect(hundreds).toHaveLength(1);
    expect(await markerTimes('sliderBreak')).toEqual([]);
    expect(await markerTimes('hit50')).toEqual([]);
    expect(await page.textContent('[data-marker-chip="miss"] b')).toBe('1');
    expect(await page.textContent('[data-marker-chip="hit100"] b')).toBe('1');
    // The miss is judged when its 50 window has passed, after the circle's time; the
    // 100 is the third circle, clicked 70 ms late.
    expect(misses[0]).toBeGreaterThan(1500);
    expect(hundreds[0]).toBe(2070);

    await page.locator('.timeline__marker[data-kind="hit100"]').click();
    const state = await waitForPlayback(page, (now) => Math.abs(now.time - 1070) < 2);
    expect(state.playing).toBe(false);
    // The tooltip is below the track and tells the offset.
    await page.locator('.timeline__marker[data-kind="miss"]').hover();
    const tip = page.locator('.timeline__tip');
    await tip.waitFor({ state: 'visible' });
    expect(await tip.textContent()).toContain('Miss');
    const tipBox = await tip.boundingBox();
    const trackBox = await page.locator('[data-player="timeline"]').boundingBox();
    expect(tipBox!.y).toBeGreaterThanOrEqual(trackBox!.y + trackBox!.height);
    await saveShot(page, 'player-markers');
  });

  it('jumps with N only to the kinds shown', async () => {
    const start = await waitForPlayback(page, () => true);
    await clickTimeline(page, start.range.start, start.range);
    await page.click('[data-marker-chip="miss"]');
    expect(await page.getAttribute('[data-marker-chip="miss"]', 'aria-pressed')).toBe('false');
    expect(await page.locator('.timeline__marker[data-kind="miss"]').isHidden()).toBe(true);
    // Away from the chip: the keys are the player's.
    await page.locator('.playback-stage').click();
    await page.keyboard.press('KeyN');
    await waitForPlayback(page, (now) => Math.abs(now.time - 1070) < 2 && !now.playing);
    await page.keyboard.press('KeyN');
    await page.waitForSelector('.toast:has-text("No marker after this point.")');
    expect((await waitForPlayback(page, () => true)).time).toBeCloseTo(1070, 0);
    // Shown again, Shift+N goes back to the miss.
    await page.click('[data-marker-chip="miss"]');
    await page.locator('.playback-stage').click();
    await page.keyboard.press('Shift+KeyN');
    const misses = await markerTimes('miss');
    await waitForPlayback(page, (now) => Math.abs(now.time - (misses[0]! - 1000)) < 2);
  });

  it('flags where a replay fails, and a click on the flag jumps a second before it', async () => {
    await playReplayOf('Fail Song');
    await page.keyboard.press('Space');
    await waitForPlayback(page, (state) => !state.playing);
    const flag = page.locator('[data-player="fail-flag"]');
    await flag.waitFor();
    expect(await page.$$('[data-player="failed-span"]')).toHaveLength(1);
    expect(await markerTimes('miss')).not.toHaveLength(0);
    const failTime = Number(await flag.getAttribute('data-time'));
    // The misses before the fail are on the timeline; none after it.
    const misses = await markerTimes('miss');
    expect(misses.length).toBeLessThan(60);
    expect(Math.max(...misses)).toBeLessThanOrEqual(failTime);
    await flag.click();
    await waitForPlayback(
      page,
      (now) => !now.playing && Math.abs(now.time - (failTime - 1000)) < 2,
    );
    await saveShot(page, 'player-fail-flag');
  });

  it('shows the failure effect at the fail and stops there; the rest cannot be played', async () => {
    await playReplayOf('Fail Song');
    const flag = page.locator('[data-player="fail-flag"]');
    await flag.waitFor();
    const failTime = Number(await flag.getAttribute('data-time'));
    // Playing on from the start: the play slows down past the fail, and the effect is on.
    const slowing = await waitForPlayback(
      page,
      (now) => now.playing && now.time > failTime + 80,
      90_000,
    );
    await saveShot(page, 'player-fail-effect');
    expect(slowing.time).toBeGreaterThan(failTime);
    // Then it stops, and stays; the playhead is at the fail.
    const stopped = await waitForPlayback(page, (now) => !now.playing && now.time > failTime);
    // The Classic effect of a new project slows the play over 1.5 s, which plays half of that.
    expect(stopped.hudTime).toBeCloseTo(failTime + 750, 0);
    await saveShot(page, 'player-fail-stopped', { stable: ['.playback-stage canvas'] });
    // A click far past the fail goes to the fail, paused.
    const box = await page.locator('[data-player="timeline"]').boundingBox();
    await page.mouse.click(box!.x + box!.width * 0.97, box!.y + box!.height / 2);
    await waitForPlayback(page, (now) => !now.playing && Math.abs(now.time - failTime) < 2);
    // Play after the fail starts over from the beginning.
    await page.keyboard.press('Space');
    const again = await waitForPlayback(page, (now) => now.playing && now.time < failTime - 500);
    expect(again.time).toBeLessThan(stopped.time);
    await page.keyboard.press('Space');
    await waitForPlayback(page, (now) => !now.playing);
  });

  it('ends with the failure effect of the project: held at the fail in Freeze, none without a clip', async () => {
    const edit = async (change: (clip: string) => TimelineEdit): Promise<void> => {
      const id = await page.evaluate(() => {
        const project = window.__ordTestProject!()!.project as { timeline: EditTimeline };
        const clips = project.timeline.video.flatMap((track) => track.clips);
        return clips.find((clip) => clip.kind === 'fail')!.id;
      });
      const refused = await page.evaluate((next) => window.__ordTestEdit!(next), change(id));
      expect(refused).toBeNull();
    };
    const failTime = Number(
      await page.locator('[data-player="fail-flag"]').getAttribute('data-time'),
    );
    const playToEnd = async () => {
      await clickTimeline(page, failTime - 1000, (await playbackSnapshot(page))!.range);
      await page.keyboard.press('Space');
      await waitForPlayback(page, (now) => now.playing);
      return waitForPlayback(page, (now) => !now.playing && now.time > failTime - 1);
    };
    await edit((clip) => ({ op: 'setClip', clip, patch: { style: 'freeze' }, alone: false }));
    const frozen = await playToEnd();
    expect(frozen.hudTime).toBeCloseTo(failTime, 0);
    expect(frozen.time).toBeGreaterThan(failTime + 1499);
    await saveShot(page, 'player-fail-freeze', { stable: ['.playback-stage canvas'] });

    await edit((clip) => ({ op: 'delete', clips: [clip], alone: false }));
    const cut = await playToEnd();
    expect(cut.hudTime).toBeCloseTo(failTime, 0);
    expect(cut.time).toBeLessThan(failTime + 500);
    await saveShot(page, 'player-fail-no-effect', { stable: ['.playback-stage canvas'] });
  });

  it("says that Auto's timeline has no markers", async () => {
    await page.keyboard.press('Escape');
    await page.waitForSelector('#play-button');
    await page.click('#play-button');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    expect(await page.textContent('[data-player="markers"]')).toContain(
      'Auto is all 300s, so there are no markers.',
    );
    expect(await page.$$('.timeline__marker')).toHaveLength(0);
  });
});
