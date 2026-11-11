/**
 * The audio of an export: the offline mix of its time line (`audioSchedule`, `planMix`, `mix`), normalised to the
 * job's loudness target when asked (`measureLoudness`, `normalizationGain`). The song, the
 * samples and the sound of video elements mixed in (`media-sources.ts`) are decoded at the
 * export's sample rate by the page's decoder (an `OfflineAudioContext` of 48 kHz decodes and
 * resamples them); everything after that is our own, deterministic, code.
 */

import { EXPORT_SAMPLE_RATE } from '@ord/core';
import type { ExportJob } from '@ord/core';
import { fetchBytes } from '../fetch.ts';
import { mixPlanOf, playSounds } from './audio/audio-plan.ts';
import { mixMediaOf } from './audio/media-sources.ts';
import { finishMix } from './audio/loudness.ts';
import type { LoudnessMeasurement } from './audio/loudness.ts';
import { mixKey, mixSources } from './audio/mix-key.ts';
import type { MixPlan, Pcm } from './audio/mix-types.ts';
import { mix } from './audio/mixer.ts';
import type { LoadedExport } from './export-load.ts';

/** Decodes an audio file at the export's sample rate; null when it cannot be read. */
export async function decode(url: string): Promise<Pcm | null> {
  try {
    const bytes = await fetchBytes(url);
    const context = new OfflineAudioContext(2, 1, EXPORT_SAMPLE_RATE);
    const buffer = await context.decodeAudioData(bytes);
    const channels: Float32Array[] = [];
    for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
    return { sampleRate: buffer.sampleRate, channels };
  } catch (error) {
    console.warn(`Could not decode ${url}:`, error);
    return null;
  }
}

/** The sample files `plans` play, each once. */
export function sampleUrls(plans: readonly MixPlan[]): string[] {
  return [...new Set(plans.flatMap((plan) => plan.sounds.map((sound) => sound.sample)))];
}

/** Every sample file the plan plays, decoded, by URL (a file that cannot be read is left out). */
export async function decodeSamples(plan: MixPlan): Promise<Map<string, Pcm>> {
  const urls = sampleUrls([plan]);
  const decoded = await Promise.all(urls.map(async (url) => [url, await decode(url)] as const));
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

export interface ExportAudioOptions {
  /** 0–1 while mixing. */
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
  /** Told the sound each media file hands to the mixer, by the file's hash (the tests' baselines). */
  onMediaSound?: (hash: string, sound: Pcm) => void;
}

/** The finished mix of `loaded`'s time line (the range of it the job exports): 48 kHz stereo, as long as the video. */
export async function exportAudio(
  loaded: Pick<LoadedExport, 'job' | 'play' | 'facts' | 'offline'>,
  options: ExportAudioOptions = {},
): Promise<Pcm> {
  const { job, play, facts, offline } = loaded;
  const { data } = play.play;
  const sounds = playSounds(play.play, play.events, job.look.gameplay);
  const music = data.audioUrl === null ? null : await decode(data.audioUrl);
  options.signal?.throwIfAborted();
  const missing = new Set(offline.names.keys());
  const mixed = await mixMediaOf(job, missing);
  options.signal?.throwIfAborted();
  const plan = mixPlanOf({
    timeline: job.timeline,
    facts,
    layout: job.look.layout,
    assets: job.look.assets,
    frameMs: 1000 / job.video.fps,
    offline: missing,
    sounds,
    media: mixed,
    solo: { preview: false, tracks: new Set() },
    range: job.output.range,
  });
  const samples = await decodeSamples(plan);
  for (const [key, sound] of mixed.sounds) samples.set(key, sound);
  for (const [hash, file] of mixed.files) {
    const sound = mixed.sounds.get(file.sample);
    if (sound !== undefined) options.onMediaSound?.(hash, sound);
  }
  options.signal?.throwIfAborted();
  const pcm = await mix(plan, { music, samples }, options);
  const known = job.timeline.master.normalize
    ? await reusableLoudness(job, plan, data.audioUrl)
    : null;
  finishMix(pcm, job.timeline.master, known);
  return pcm;
}
