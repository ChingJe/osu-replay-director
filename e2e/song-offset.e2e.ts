// End-to-end check of a beatmap the osu! website gives an online offset: read from the osu!
// installation, kept in the project, and heard the same in the export, the studio's preview and the
// player, with the pictures and the hit sounds where they were.
import path from 'node:path';
import type { ExportJob, ExportPageApi } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { captureAudio, captureEvents, floats } from './audio-captures.ts';
import {
  afterExportStart,
  exportEnd,
  rememberQueuedJobs,
  rememberedJob,
  renderWindowOf,
} from './export-run.ts';
import type { ExportedItem } from './export-run.ts';
import { STABLE_FOLDER, makePlayableStable } from './fake-osu.ts';
import { invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTimeline, playbackSnapshot, waitForPlayback } from './player.ts';
import { savedProject } from './saved.ts';
import { expectOnlySongMoved, mixedSound } from './song-offset-rig.ts';
import { markAt, savedTimeline } from './timeline-parts.ts';

const OFFSET_MS = 60;
/** The part of the beatmap that is compared, ms: three circles, and a click of the song near each. */
const FROM = 800;
const TO = 2300;
/** The frame rate of a new project's video. */
const FPS = 60;
/** What is exported around it. */
const MARGIN = 300;

/** `samples` at `ratio` times their rate: the player plays at the rate of the sound card. */
function resampled(samples: Float32Array, ratio: number): Float32Array {
  if (ratio === 1) return samples;
  return Float32Array.from({ length: Math.floor((samples.length - 1) * ratio) }, (_, i) => {
    const at = i / ratio;
    const before = Math.floor(at);
    return samples[before]! + (samples[before + 1]! - samples[before]!) * (at - before);
  });
}

/** How well a part of `recording` matches `wanted` at the place it matches best: 1 is the same sound at some level. */
function bestMatch(recording: Float32Array, wanted: Float32Array): number {
  const energy = (samples: Float32Array): number =>
    samples.reduce((sum, value) => sum + value * value, 0);
  const wantedEnergy = energy(wanted);
  const matchAt = (at: number): number => {
    let product = 0;
    let own = 0;
    for (let i = 0; i < wanted.length; i++) {
      product += recording[at + i]! * wanted[i]!;
      own += recording[at + i]! ** 2;
    }
    return own === 0 ? 0 : product / Math.sqrt(own * wantedEnergy);
  };
  const BLOCK = 480;
  const levels = (samples: Float32Array): number[] =>
    Array.from({ length: Math.floor(samples.length / BLOCK) }, (_, block) =>
      Math.sqrt(energy(samples.subarray(block * BLOCK, (block + 1) * BLOCK))),
    );
  const [all, part] = [levels(recording), levels(wanted)];
  const places = all.slice(0, Math.max(0, all.length - part.length)).map((_, at) => {
    const own = Math.sqrt(part.reduce((sum, _level, i) => sum + all[at + i]! ** 2, 0));
    const product = part.reduce((sum, level, i) => sum + level * all[at + i]!, 0);
    return own < 1e-3 ? 0 : product / own;
  });
  // The sounds come every beat, so several places look alike by their levels.
  const likely = places
    .map((match, at) => ({ match, at: at * BLOCK }))
    .filter(({ match }, i) => match > (places[i - 1] ?? 0) && match >= (places[i + 1] ?? 0))
    .sort((a, b) => b.match - a.match)
    .slice(0, 8);
  let best = 0;
  for (const { at } of likely) {
    for (let lag = at - BLOCK; lag <= at + BLOCK; lag++) {
      if (lag < 0 || lag + wanted.length > recording.length) continue;
      best = Math.max(best, matchAt(lag));
    }
  }
  return best;
}

const PLAYS = [
  { play: 'the normal speed', mods: [], rate: 1 },
  { play: 'NC', mods: ['NC'], rate: 1.5 },
];

for (const { play, mods, rate } of PLAYS) {
  describeWithFfmpeg(`a beatmap with an online offset, at ${play}`, () => {
    let launched: LaunchedApp;
    let page: Page;
    /** The video time of beatmap time 0. */
    let origin = 0;
    const videoTime = (time: number): number => origin + time / rate;
    let job: ExportJob;
    let moved: ExportedItem;
    let still: ExportedItem;

    beforeAll(async () => {
      let root = '';
      launched = await launchApp(
        async ({ tempDir }) => {
          root = path.join(tempDir, 'osu!');
          await makePlayableStable(root, OFFSET_MS);
        },
        () => ({ ORD_STABLE_PATH: root }),
      );
      ({ page } = launched);
      await page.setViewportSize({ width: 1600, height: 900 });
      await page.click(`[data-set-id="stable:${STABLE_FOLDER}"]`);
      await page.click('[data-subtab="auto"]');
      for (const mod of mods) await page.click(`[data-auto-mod="${mod}"]`);
      await page.click('#play-button');
      await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
      await waitForPlayback(page, (now) => now.playing);
      await page.keyboard.press('Space');
      await waitForPlayback(page, (now) => !now.playing);
      await page.keyboard.press('KeyE');
      await page.waitForSelector('.playback[data-studio]');
      const { audio } = await savedTimeline(page);
      const [game] = audio
        .flatMap(({ clips }) => clips)
        .filter((clip) => clip.kind === 'gameplayAudio' && clip.part === 'play');
      if (game?.kind !== 'gameplayAudio' || game.part !== 'play') throw new Error('No game sound');
      origin = game.start - game.inPoint / rate;
      await markAt(page, videoTime(FROM - MARGIN), 'KeyI');
      await markAt(page, videoTime(TO + MARGIN), 'KeyO');
    }, 300_000);

    afterAll(async () => {
      await launched?.close();
    });

    it('has it in its project, and so in the jobs made of it', async () => {
      expect((await savedProject(page)).project.songOffsetMs).toBe(OFFSET_MS);
      await rememberQueuedJobs(page);
      await page.keyboard.press('Control+KeyE');
      await page.waitForSelector('dialog[data-dialog="export"][open]');
      await page.click('[data-segmented="export-range"] [data-value="marks"]');
      await page.click('#export-start');
      await afterExportStart(page);
      await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
      const { id } = (await invoke(page, 'export.queue', {})).items.at(-1)!;
      expect((await exportEnd(page, id)).state).toBe('done');
      job = await rememberedJob(page, id);
      expect(job).toMatchObject({ version: 3, songOffsetMs: OFFSET_MS });
    }, 600_000);

    it('moves the song in the export, and neither the pictures nor the other sounds', async () => {
      ({ moved, still } = await expectOnlySongMoved(page, job));
    }, 900_000);

    it('has it in a job of a replay that was never opened', async () => {
      const [replay] = await invoke(page, 'library.listReplays', {});
      const beatmap = { setId: `stable:${STABLE_FOLDER}`, md5: replay!.beatmapMd5! };
      const made = await renderWindowOf(page).evaluate(
        (asked) =>
          (window as unknown as { ordExportPage: ExportPageApi }).ordExportPage.replayJob(asked),
        { replayId: replay!.id, beatmap },
      );
      expect(made).toMatchObject({ job: { version: 3, songOffsetMs: OFFSET_MS } });
    }, 120_000);

    it('sounds in the preview and in the player as in the export', async () => {
      await page.evaluate(
        (frame) => window.__ordTestPreview!.seekFrame(frame),
        Math.round((videoTime(FROM - MARGIN) * FPS) / 1000),
      );
      await page.waitForFunction(
        (until) => window.__ordTestPreview!.status().time <= until,
        videoTime(FROM),
        { timeout: 30_000 },
      );
      await page.evaluate(() => window.__ordTestPreview!.play());
      await page.waitForFunction(
        (until) => window.__ordTestPreview!.status().time >= until,
        videoTime(TO + MARGIN),
        { timeout: 60_000 },
      );
      await page.evaluate(() => window.__ordTestPreview!.pause());
      await page.keyboard.press('KeyE');
      await page.waitForFunction(() => !document.querySelector('.playback[data-studio]'));
      const { range } = (await playbackSnapshot(page))!;
      await clickTimeline(page, FROM - MARGIN, range);
      await page.keyboard.press('Space');
      await waitForPlayback(page, (now) => now.time >= TO + MARGIN);
      await page.keyboard.press('Space');
      await waitForPlayback(page, (now) => !now.playing);

      const folder = await captureAudio(page);
      const { taps } = await captureEvents(folder);
      const start = MARGIN / rate;
      const end = (MARGIN + TO - FROM) / rate;
      const wanted = await mixedSound(page, moved, start, end);
      const unmoved = await mixedSound(page, still, start, end);
      // The preview's two (before and after the volume) and the player's.
      expect(new Set(Object.values(taps).map(({ context }) => context))).toEqual(
        new Set(['preview', 'player']),
      );
      for (const tap of Object.keys(taps)) {
        const captured = await floats(folder, tap);
        const left = resampled(captured.left, wanted.sampleRate / taps[tap]!.sampleRate);
        const match = bestMatch(left, wanted.samples);
        const otherwise = bestMatch(left, unmoved.samples);
        console.info(
          `${play}, ${tap}: ${match.toFixed(5)}, without the offset ${otherwise.toFixed(5)}`,
        );
        expect(match, tap).toBeGreaterThan(0.98);
        expect(otherwise, tap).toBeLessThan(0.9);
      }
    }, 600_000);
  });
}
