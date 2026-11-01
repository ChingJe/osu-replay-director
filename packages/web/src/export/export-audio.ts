/**
 * The audio of an export: the offline mix of its time line (`audioSchedule`, `planMix`, `mix`), normalised to the
 * job's loudness target when asked (`measureLoudness`, `normalizationGain`). The song, the
 * samples and the sound of video elements mixed in (`media-sources.ts`) are decoded at the
 * export's sample rate by the page's decoder (an `OfflineAudioContext` of 48 kHz decodes and
 * resamples them); everything after that is our own, deterministic, code.
 */

import {
  EXPORT_SAMPLE_RATE,
  clockRate,
  framesWithUpdates,
  jobElements,
  musicPitch,
} from '@ord/core';
import { audioSchedule } from '@ord/core/edit';
import { createSampleSources, skinSoundUrl } from '../audio/hitsounds.ts';
import { fetchBytes } from '../fetch.ts';
import { playedSampleFolder } from '../playback/beatmap-overrides.ts';
import { createPlayGame } from '../playback/playback-setup.ts';
import { soundTimeline } from '../playback/sounds.ts';
import { loopSpans } from './audio/loops.ts';
import { mixMediaOf } from './audio/media-sources.ts';
import { normalizationGain, measureLoudness } from './audio/loudness.ts';
import { planMix } from './audio/mix-plan.ts';
import type { MixPlan, Pcm } from './audio/mix-types.ts';
import { mix } from './audio/mixer.ts';
import { mixSampleLookup } from './audio/samples.ts';
import type { LoadedExport } from './export-load.ts';

/** Decodes an audio file at the export's sample rate; null when it cannot be read. */
async function decode(url: string): Promise<Pcm | null> {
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

/** Every sample file the plan plays, decoded, by URL (a file that cannot be read is left out). */
async function decodeSamples(plan: MixPlan): Promise<Map<string, Pcm>> {
  const urls = [...new Set(plan.sounds.map((sound) => sound.sample))];
  const decoded = await Promise.all(urls.map(async (url) => [url, await decode(url)] as const));
  const samples = new Map<string, Pcm>();
  for (const [url, pcm] of decoded) if (pcm !== null) samples.set(url, pcm);
  return samples;
}

/** Multiplies every sample by `gain`, in place. */
function scale(pcm: Pcm, gain: number): void {
  if (gain === 1) return;
  for (const channel of pcm.channels) {
    for (let i = 0; i < channel.length; i++) channel[i]! *= gain;
  }
}

export interface ExportAudioOptions {
  /** 0–1 while mixing. */
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

/** The finished mix of `loaded`'s time line (the range of it the job exports): 48 kHz stereo, as long as the video. */
export async function exportAudio(
  loaded: Pick<LoadedExport, 'job' | 'play' | 'facts' | 'offline'>,
  options: ExportAudioOptions = {},
): Promise<Pcm> {
  const { job, play, facts, offline } = loaded;
  const { data, rules, frames } = play.play;
  const beatmap = data.beatmap;
  const sources = createSampleSources(
    playedSampleFolder(data.manifest, job.look.gameplay),
    data.skin,
  );
  // The loops are worked out by a fresh engine, as a session's frame loop would decide them.
  const game = createPlayGame(play.play);
  const loops = loopSpans(game, framesWithUpdates(frames, game.rules.updates), beatmap, {
    spinnerFrequencyModulate: data.skin.ini.general.spinnerFrequencyModulate,
  });
  const music = data.audioUrl === null ? null : await decode(data.audioUrl);
  options.signal?.throwIfAborted();
  const missing = new Set(offline.names.keys());
  const mixed = await mixMediaOf(job, missing);
  options.signal?.throwIfAborted();
  const schedule = audioSchedule(job.timeline, facts, {
    preview: false,
    solo: new Set(),
    range: job.output.range,
    offline: missing,
    elements: jobElements(job.look.layout, job.look.assets),
    frameMs: 1000 / job.video.fps,
    fadeInMs: job.audio.fadeInMs,
    fadeOutMs: job.audio.fadeOutMs,
  });
  const plan = planMix({
    schedule,
    sounds: soundTimeline(play.events, beatmap),
    loops,
    samplesOf: mixSampleLookup(sources),
    speed: { rate: clockRate(rules.mods), pitch: musicPitch(rules.mods) },
    failSound: skinSoundUrl('failsound', sources),
    musicVolume: job.audio.music,
    effectsVolume: job.audio.effects,
    files: mixed.files,
    mediaGain: mixed.gainOf,
  });
  const samples = await decodeSamples(plan);
  for (const [key, sound] of mixed.sounds) samples.set(key, sound);
  options.signal?.throwIfAborted();
  const pcm = await mix(plan, { music, samples }, options);
  if (job.audio.normalize) {
    scale(pcm, normalizationGain(measureLoudness(pcm), job.audio.targetLufs));
  }
  return pcm;
}
