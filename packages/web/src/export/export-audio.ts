/**
 * The audio of an export: the offline mix of its time line (`audioSchedule`, `planMix`,
 * `mixBlocks`), normalised to the job's loudness target when asked (`LoudnessMeter`,
 * `normalizationResult`), handed on a block at a time. The song, the
 * samples and the sound of video elements mixed in (`media-sources.ts`) are decoded at the
 * export's sample rate by the page's decoder (an `OfflineAudioContext` of 48 kHz decodes and
 * resamples them); everything after that is our own, deterministic, code.
 */

import { EXPORT_SAMPLE_RATE, longSoundOf } from '@ord/core';
import type { ExportJob, PeakLimitedLoudness } from '@ord/core';
import { clipsOfPlay, gameSoundSkinIds } from '@ord/core/edit';
import type { PerPlay } from '@ord/core/edit';
import { loadSoundSkin } from '../playback/load.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { longSongText } from '../audio/long-song.ts';
import { isInaudible, isSilentFile } from '../audio/silent-file.ts';
import { fetchBytes } from '../fetch.ts';
import { nextTask } from '../next-task.ts';
import { logToApp } from '../page-log.ts';
import { ExportFailure } from './export-failure.ts';
import { skinFailure } from './skin-failure.ts';
import { mixPlanOf, playSounds } from './audio/audio-plan.ts';
import { MediaSoundError, closeMedia, mixMediaOf } from './audio/media-sources.ts';
import type { MediaDecodeCache } from './audio/media-sources.ts';
import type { BlockHandler } from './audio/mixer.ts';
import { mixFinished } from './audio/mix-finish.ts';
import type { LoudnessMeasurement } from './audio/loudness.ts';
import { mixKey, mixSources } from './audio/mix-key.ts';
import type { MixPlan, MixSound, Pcm } from './audio/mix-types.ts';
import { SparsePcm, WINDOW_FRAMES } from '../render/media/sparse-pcm.ts';
import type { MixedMedia } from './audio/media-sources.ts';
import type { MixAssets } from './audio/mixer.ts';
import type { LoadedExport, LoadedPlay } from './export-load.ts';

/** The name of the file `url` points at, for a message. */
function fileNameOf(url: string): string {
  const last = url.split(/[/\\]/).pop() ?? url;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/**
 * Decodes an audio file at the export's sample rate; null when it cannot be read. A file that
 * cannot be read or decoded (other than one that is silent on purpose, `isSilentFile`) is left
 * out of the video, and `problems` is told so, naming it. `read` is given the file's bytes before
 * they are decoded.
 */
export async function decode(
  url: string,
  problems?: string[],
  read?: (bytes: Uint8Array) => Promise<void>,
): Promise<Pcm | null> {
  try {
    const bytes = await fetchBytes(url);
    await read?.(new Uint8Array(bytes));
    if (isSilentFile(bytes)) return null;
    const context = new OfflineAudioContext(2, 1, EXPORT_SAMPLE_RATE);
    const buffer = await context.decodeAudioData(bytes);
    // As short as the player's silent samples: left out the same way, without a report.
    if (isInaudible(buffer.duration)) return null;
    const channels: Float32Array[] = [];
    for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
    return { sampleRate: buffer.sampleRate, channels };
  } catch (error) {
    console.warn(`Could not decode ${url}:`, error);
    problems?.push(`${fileNameOf(url)} could not be read as audio: it is left out of the video.`);
    return null;
  }
}

/**
 * The beatmap's song, decoded. One that takes much memory is only told of in the log: no export is
 * stopped by it, or asks.
 *
 * @internal Exported for its tests.
 */
export async function decodeSong(url: string, problems?: string[]): Promise<Pcm | null> {
  let told = false;
  const tell = (song: { durationMs: number; channels: number } | null): void => {
    const text = song && longSongText(song, [EXPORT_SAMPLE_RATE], 'while the video is made');
    if (!text || told) return;
    told = true;
    logToApp('warn', text);
  };
  const song = await decode(url, problems, async (bytes) =>
    tell(await longSoundOf(bytes, nextTask)),
  );
  if (song !== null) {
    const frames = song.channels[0]?.length ?? 0;
    tell({ durationMs: (frames / song.sampleRate) * 1000, channels: song.channels.length });
  }
  return song;
}

/** The sample files `plans` play, each once. */
export function sampleUrls(plans: readonly MixPlan[]): string[] {
  return [...new Set(plans.flatMap((plan) => plan.sounds.map((sound) => sound.sample)))];
}

/** Every sample file the plan plays, decoded, by URL (a file that cannot be read is left out). */
export async function decodeSamples(plan: MixPlan, problems?: string[]): Promise<Map<string, Pcm>> {
  const urls = sampleUrls([plan]);
  const decoded = await Promise.all(
    urls.map(async (url) => [url, await decode(url, problems)] as const),
  );
  const samples = new Map<string, Pcm>();
  for (const [url, pcm] of decoded) if (pcm !== null) samples.set(url, pcm);
  return samples;
}

/**
 * The loudness the preview measured for this mix, when the export may use it instead of measuring:
 * the whole video is exported (a range is measured on its own) and the preview's measure is of a
 * mix with the same key as `plan`'s. Null otherwise, and when the key cannot be worked out: the
 * export then measures its mix, as it always did, and is never failed by this.
 */
export async function reusableLoudness(
  job: Pick<ExportJob, 'loudness'> & { readonly output: Pick<ExportJob['output'], 'range'> },
  plan: MixPlan,
  songUrl: string | null,
): Promise<LoudnessMeasurement | null> {
  const { loudness } = job;
  if (loudness == null || job.output.range !== null) return null;
  try {
    // The song and the samples are named by URL in the plan: what is under the URLs is in the key.
    if (loudness.key !== (await mixKey(plan, await mixSources(plan, songUrl)))) return null;
  } catch (error) {
    console.warn('The loudness the preview measured could not be checked; measuring it:', error);
    return null;
  }
  return {
    integratedLufs: loudness.lufs === null ? Number.NEGATIVE_INFINITY : loudness.lufs,
    samplePeak: loudness.peak,
  };
}

/** The sparse sounds over this many frames are not kept for `onMediaSound` (a test cannot hold them). */
const MAX_REPORTED_FRAMES = 16 * 1024 * 1024;

/**
 * Tells `report` the sound each media file handed to the mixer: a whole sound as it is, a sparse
 * one as a whole track of the windows `seen` (silent where the mix read none).
 */
function reportMediaSounds(
  mixed: Pick<MixedMedia, 'files' | 'sounds'>,
  seen: ReadonlyMap<string, ReadonlyMap<number, readonly Float32Array[]>>,
  report: (hash: string, sound: Pcm) => void,
): void {
  for (const [hash, file] of mixed.files) {
    const sound = mixed.sounds.get(file.sample);
    if (sound === undefined) continue;
    if (!(sound instanceof SparsePcm)) {
      report(hash, sound);
      continue;
    }
    // Only for sounds of a size a test can keep.
    if (sound.frames > MAX_REPORTED_FRAMES) continue;
    const channels = Array.from(
      { length: sound.channelCount },
      () => new Float32Array(sound.frames),
    );
    for (const [window, data] of seen.get(file.sample) ?? []) {
      for (const [c, samples] of data.entries()) channels[c]?.set(samples, window * WINDOW_FRAMES);
    }
    report(hash, { sampleRate: sound.sampleRate, channels });
  }
}

export interface ExportAudioOptions {
  /** 0–1 while mixing (both passes together, when there are two). */
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
  /** Told the sound each media file handed to the mixer, by the file's hash, once the mix is done (the tests' baselines). */
  onMediaSound?: (hash: string, sound: Pcm) => void;
  /** Told the plan of the mix once it is made, before anything is mixed (the tests' baselines). */
  onPlan?: (plan: MixPlan) => void;
  /** Told what normalising did to the mix, when the peak ceiling kept it from the target loudness. */
  onPeakLimited?: (limited: PeakLimitedLoudness) => void;
  /** Told, once the mix is made, of each song or sample file that was left out because it could not be decoded. */
  onWarning?: (message: string) => void;
}

/** What the mix reads of a loaded play. */
export type SoundingPlay = Pick<LoadedPlay, 'play' | 'facts' | 'widgets' | 'told'>;

/**
 * The finished mix of `loaded`'s time line (the range of it the job exports): 48 kHz stereo, as
 * long as the video, handed to `onBlock` a block (one second) at a time, so that no more than a
 * block of it is held however long the video is. When the job normalises and the preview has not
 * measured this very mix (`reusableLoudness`) the mix is made twice (`mixFinished`); the media
 * files' windows are decoded again for the second pass.
 */
export async function exportAudio(
  loaded: Pick<LoadedExport, 'job' | 'offline'> & { readonly plays: PerPlay<SoundingPlay> },
  onBlock: BlockHandler,
  options: ExportAudioOptions = {},
): Promise<void> {
  const { job, plays, offline } = loaded;
  const songUrl = plays.first.play.play.data.audioUrl;
  const sounds = plays.map(({ play }) => playSounds(play.play, play.events));
  // Every skin a game sound clip chose has its samples ready; one that cannot be loaded fails the
  // export, as a skin the picture needs does (a video must not be made with its sound in another skin).
  const failed: ExportFailure[] = [];
  const loads = sounds.map((own, play) =>
    own.ensureSkins(
      gameSoundSkinIds(clipsOfPlay(job.timeline, play), currentStyles()),
      loadSoundSkin,
      (skinId, error) => {
        const { widgets, told } = plays.of(play);
        failed.push(skinFailure(widgets.skinNames, skinId, error, told));
      },
    ),
  );
  await Promise.all(loads.all());
  if (failed[0] !== undefined) throw failed[0];
  const problems: string[] = [];
  const music = songUrl === null ? null : await decodeSong(songUrl, problems);
  options.signal?.throwIfAborted();
  const missing = new Set(offline.names.keys());
  // The media files are open for the length of the mix.
  const opened: MediaDecodeCache = new Map();
  try {
    const mixed = await mixMediaOf(job, missing, opened);
    options.signal?.throwIfAborted();
    // A sound this computer cannot play is not left silent: the video would be made without it.
    if (mixed.problems.length > 0) throw new ExportFailure(mixed.problems[0]!);
    const plan = mixPlanOf({
      timeline: job.timeline,
      facts: plays.map((each) => each.facts),
      frameMs: 1000 / job.video.fps,
      offline: missing,
      sounds,
      media: mixed,
      solo: { preview: false, tracks: new Set() },
      range: job.output.range,
    });
    options.onPlan?.(plan);
    const samples = new Map<string, MixSound>(await decodeSamples(plan, problems));
    for (const problem of problems) options.onWarning?.(problem);
    for (const [key, sound] of mixed.sounds) samples.set(key, sound);
    options.signal?.throwIfAborted();
    // What the test hook asked to see of the sound of each media file: the windows the mix read.
    const seen =
      options.onMediaSound === undefined
        ? null
        : new Map<string, Map<number, readonly Float32Array[]>>();
    const assets: MixAssets = {
      music,
      samples,
      prepare: (from, to) =>
        mixed.ready([{ plan, from, to }], {
          needed: (key, window, channels) => {
            if (seen === null) return;
            const sound = mixed.sounds.get(key);
            if (!(sound instanceof SparsePcm) || sound.frames > MAX_REPORTED_FRAMES) return;
            const windows = seen.get(key) ?? new Map<number, readonly Float32Array[]>();
            seen.set(key, windows);
            windows.set(window, channels);
          },
        }),
    };
    const { master } = job.timeline;
    const known = master.normalize ? await reusableLoudness(job, plan, songUrl) : null;
    try {
      await mixFinished(plan, assets, master, known, onBlock, options);
    } catch (error) {
      // A sound the decoder gave in another shape: the video is not made with it left out.
      if (error instanceof MediaSoundError) throw new ExportFailure(error.message);
      throw error;
    }
    if (seen !== null) reportMediaSounds(mixed, seen, options.onMediaSound!);
  } finally {
    closeMedia(opened);
  }
}
