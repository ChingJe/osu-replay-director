// What an online offset changes in an exported video: the song by that much, and nothing else.
import { EXPORT_JOB_VERSION } from '@ord/core';
import type { ExportJob } from '@ord/core';
import type { Page } from 'playwright';
import { expect } from 'vitest';
import {
  drawnFrameHashes,
  hashDrawnFrames,
  mixedAudioHash,
  renderWindowOf,
  runExport,
} from './export-run.ts';
import type { ExportedItem } from './export-run.ts';
import { setRenderSwitches } from './render-switches.ts';

/** The level a stem is silent at, dB. */
const SILENT_DB = -60;
/** The most that rounding makes of samples that are the same sum in another order. */
const ROUNDING = 1e-5;

function withoutOffset(job: ExportJob): ExportJob {
  const { songOffsetMs: _, ...rest } = job;
  return { ...rest, version: EXPORT_JOB_VERSION };
}

/** `job` with its sound as it is mixed: normalised, each mix has a level of its own. */
function asMixed(job: ExportJob): ExportJob {
  const { timeline } = job;
  return { ...job, timeline: { ...timeline, master: { ...timeline.master, normalize: false } } };
}

/** `job` with the song as the only sound of its play. */
function songOnly(job: ExportJob): ExportJob {
  const copy = structuredClone(job);
  for (const { clips } of copy.timeline.audio) {
    for (const clip of clips) {
      if (clip.kind === 'gameplayAudio') {
        clip.stems = { ...clip.stems, hitsoundsDb: SILENT_DB, effectsDb: SILENT_DB };
      }
      if (clip.kind === 'storyboardAudio') clip.disabled = true;
    }
  }
  return copy;
}

async function done(page: Page, job: ExportJob): Promise<ExportedItem> {
  const item = await runExport(page, job);
  if (item.state !== 'done') throw new Error(`The export ended ${item.state}: ${item.error}`);
  return item;
}

/** The left channel of the mix of `item` between the video times `from` and `to`, ms. */
export async function mixedSound(
  page: Page,
  item: ExportedItem,
  from = 0,
  to = Number.MAX_SAFE_INTEGER,
): Promise<{ sampleRate: number; samples: Float32Array }> {
  const { sampleRate, samples } = await renderWindowOf(page).evaluate(
    ([id, start, end]) => {
      const mix = window.__ordTestExports!.exports[id]!.audioPcm?.mix;
      if (mix === undefined) throw new Error('The export kept no samples of its mix');
      const at = (ms: number): number => Math.round((ms * mix.sampleRate) / 1000);
      return {
        sampleRate: mix.sampleRate,
        samples: [...mix.channels[0]!.subarray(at(start), at(end))],
      };
    },
    [item.id, from, to] as const,
  );
  return { sampleRate, samples: Float32Array.from(samples) };
}

const peakOf = (samples: Float32Array): number =>
  samples.reduce((top, value) => Math.max(top, Math.abs(value)), 0);

/** The most `a` differs from `b` read `by` samples further on, where both have sound. */
function mostApart(a: Float32Array, b: Float32Array, by = 0): number {
  let most = 0;
  for (let i = Math.max(0, -by); i < Math.min(a.length, b.length - by); i++) {
    most = Math.max(most, Math.abs(a[i]! - b[i + by]!));
  }
  return most;
}

const minus = (a: Float32Array, b: Float32Array): Float32Array => a.map((x, i) => x - b[i]!);

/**
 * Exports `asked`, which has an online offset, with and without it, and checks that the pictures are the same, that the song is moved by exactly the offset (real
 * time), and that the other sounds are where they were.
 */
export async function expectOnlySongMoved(
  page: Page,
  asked: ExportJob,
): Promise<{ moved: ExportedItem; still: ExportedItem }> {
  const job = asMixed(asked);
  const { songOffsetMs } = job;
  if (songOffsetMs === undefined) throw new Error('The job has no offset');
  await setRenderSwitches(page, { ordTestKeepAudio: '1' });
  await hashDrawnFrames(page);
  const moved = await done(page, job);
  const still = await done(page, withoutOffset(job));
  expect(await drawnFrameHashes(page, moved)).toEqual(await drawnFrameHashes(page, still));
  expect(await mixedAudioHash(page, moved)).not.toBe(await mixedAudioHash(page, still));

  const movedSong = await done(page, songOnly(job));
  const stillSong = await done(page, withoutOffset(songOnly(job)));
  const all = await mixedSound(page, moved);
  const song = await mixedSound(page, movedSong);
  const songBefore = await mixedSound(page, stillSong);
  const allBefore = await mixedSound(page, still);
  const by = (songOffsetMs * song.sampleRate) / 1000;
  expect(peakOf(song.samples)).toBeGreaterThan(0.01);
  expect(mostApart(song.samples, songBefore.samples)).toBeGreaterThan(0.01);
  expect(mostApart(song.samples, songBefore.samples, by)).toBeLessThan(ROUNDING);
  const others = minus(all.samples, song.samples);
  expect(peakOf(others)).toBeGreaterThan(0.01);
  expect(mostApart(others, minus(allBefore.samples, songBefore.samples))).toBeLessThan(ROUNDING);
  return { moved, still };
}
