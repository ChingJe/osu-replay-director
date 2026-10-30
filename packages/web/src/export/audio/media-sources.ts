/**
 * The video elements of an export job whose sound is mixed in (`video.plain` with its sound set
 * to "Mix in", shown in the gameplay), as the mix plan takes them, with their sound decoded. The
 * video file is read once: its container for its duration (where a looping video wraps), and its
 * sound by the page's decoder at the export's sample rate, as the song is. A video without sound,
 * or whose sound cannot be decoded, is left out (silent), with a warning in the console.
 */

import {
  BUILTIN_STYLES,
  EXPORT_SAMPLE_RATE,
  VideoProblem,
  readVideo,
  resolveOptions,
  resolveStyle,
} from '@ord/core';
import type { ExportJob } from '@ord/core';
import { volumeGain } from '../../audio/volume.ts';
import { fetchBytes } from '../../fetch.ts';
import { gameplaySpans } from '../../render/hud/gameplay-spans.ts';
import { gameplayClipIds } from '../hud-clip.ts';
import type { MixMedia } from './media-cues.ts';
import type { Pcm } from './mix-plan.ts';

/** The URL a video of the library is read from, and its sound's key in the mix. */
const assetUrl = (sha256: string): string => `ord://asset/${sha256}`;

/** A video's duration and decoded sound (null when it has none that decodes). */
interface DecodedVideo {
  durationMs: number;
  sound: Pcm | null;
}

/** Reads the video at `url`: its duration and its sound at the export's sample rate. */
async function decodeVideo(url: string): Promise<DecodedVideo | null> {
  let bytes: ArrayBuffer;
  let durationMs: number;
  try {
    bytes = await fetchBytes(url);
    durationMs = readVideo(new Uint8Array(bytes)).durationUs / 1000;
  } catch (error) {
    if (!(error instanceof VideoProblem)) console.warn(`Could not read ${url}:`, error);
    return null;
  }
  try {
    const context = new OfflineAudioContext(2, 1, EXPORT_SAMPLE_RATE);
    const buffer = await context.decodeAudioData(bytes);
    const channels: Float32Array[] = [];
    for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
    return { durationMs, sound: { sampleRate: buffer.sampleRate, channels } };
  } catch (error) {
    console.warn(`The video ${url} has no sound that can be decoded:`, error);
    return { durationMs, sound: null };
  }
}

/**
 * The video elements of `job` to mix in, and their decoded sound by key (`MixMedia.sample`).
 */
export async function mixMediaOf(
  job: ExportJob,
): Promise<{ media: MixMedia[]; sounds: Map<string, Pcm> }> {
  const showing = gameplaySpans(job.timeline);
  const ids = gameplayClipIds(job.timeline);
  const wanted: { file: string; gain: number; loop: boolean; id: string }[] = [];
  for (const element of job.look.layout.elements) {
    if (!element.visible || !element.scenes.includes('gameplay')) continue;
    const { style, warning } = resolveStyle(BUILTIN_STYLES, element.type, element.styleId);
    if (style?.id !== 'builtin:video.plain') continue;
    const options = resolveOptions(style.options, warning === null ? element.options : {}).values;
    if (options.audio !== 'mix' || typeof options.file !== 'string' || options.file === '')
      continue;
    wanted.push({
      file: options.file,
      gain: volumeGain(Number(options.volume)),
      loop: options.loop === true,
      id: element.id,
    });
  }
  const decoded = new Map<string, DecodedVideo | null>();
  for (const { file } of wanted) {
    if (!decoded.has(file)) decoded.set(file, await decodeVideo(assetUrl(file)));
  }
  const sounds = new Map<string, Pcm>();
  const media: MixMedia[] = [];
  for (const { file, gain, loop, id } of wanted) {
    const video = decoded.get(file);
    if (video?.sound == null) continue;
    sounds.set(assetUrl(file), video.sound);
    const spans = showing.get(id);
    media.push({
      sample: assetUrl(file),
      gain,
      loop,
      durationMs: video.durationMs,
      windows: (segment) =>
        spans === undefined ? null : (spans.byClip.get(ids[segment] ?? '') ?? []),
    });
  }
  return { media, sounds };
}
