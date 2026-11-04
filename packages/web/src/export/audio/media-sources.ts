/**
 * The files the time line's media sound clips play (a video element's sound, a sound clip's
 * file), as the mix plan takes them, with their sound decoded. A sound file (MP3, Ogg, WAV, FLAC)
 * is fetched and decoded as it is, its length that of the decoded sound. A video file is fetched once for
 * the window (`asset-bytes.ts`, shared with the video element): its container is read for its
 * duration (where a looping video wraps), and its sound decoded by the page's decoder at the
 * export's sample rate, as the song is. A file without sound, or whose sound cannot be decoded,
 * is left out (silent), with a warning in the console; so is a missing file.
 */

import {
  BUILTIN_STYLES,
  EXPORT_SAMPLE_RATE,
  VideoProblem,
  jobElements,
  readVideo,
  resolveOptions,
  resolveStyle,
} from '@ord/core';
import type { AssetRef, VideoLayout } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';

import { volumeGain } from '../../audio/volume.ts';
import { decodeSound, isAudioType } from '../../assets/audio-files.ts';
import { assetBytes } from '../../render/media/asset-bytes.ts';
import type { Pcm } from './mix-types.ts';

/** The URL a video of the library is read from, and its sound's key in the mix. */
const assetUrl = (sha256: string): string => `ord://asset/${sha256}`;

/** A video's duration and decoded sound (null when it has none that decodes). */
interface DecodedVideo {
  durationMs: number;
  sound: Pcm | null;
}

/** Reads the sound file `sha256`: its length and its sound at the export's sample rate. */
async function decodeSoundFile(sha256: string): Promise<DecodedVideo | null> {
  try {
    const bytes = await assetBytes(sha256);
    if (bytes === null) return null;
    const { durationMs, sampleRate, channels } = await decodeSound(bytes, EXPORT_SAMPLE_RATE);
    return { durationMs, sound: { sampleRate, channels } };
  } catch (error) {
    console.warn(`The sound file ${sha256} cannot be decoded:`, error);
    return null;
  }
}

/** Reads the video `sha256`: its duration and its sound at the export's sample rate. */
async function decodeVideo(sha256: string): Promise<DecodedVideo | null> {
  let bytes: Uint8Array | null;
  let durationMs: number;
  try {
    bytes = await assetBytes(sha256);
    if (bytes === null) return null;
    durationMs = readVideo(bytes).durationUs / 1000;
  } catch (error) {
    if (!(error instanceof VideoProblem))
      console.warn(`Could not read the video ${sha256}:`, error);
    return null;
  }
  try {
    const context = new OfflineAudioContext(2, 1, EXPORT_SAMPLE_RATE);
    // The decoder takes the buffer it is given: a copy, so the shared bytes stay.
    const buffer = await context.decodeAudioData(bytes.slice().buffer);
    const channels: Float32Array[] = [];
    for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
    return { durationMs, sound: { sampleRate: buffer.sampleRate, channels } };
  } catch (error) {
    console.warn(`The video ${sha256} has no sound that can be decoded:`, error);
    return { durationMs, sound: null };
  }
}

/** What was decoded of the files already, by hash: kept by a caller that makes the plan again and again. */
export type MediaDecodeCache = Map<string, DecodedVideo>;

/** What the mix plan takes of the media sound clips (`MixSources.files`, `MixSources.mediaGain`), and their decoded sounds. */
export interface MixedMedia {
  /** By the file's hash: the key of its decoded sound in `sounds`, and the file's duration, ms. */
  readonly files: Map<string, { sample: string; durationMs: number }>;
  /** The decoded sounds by key. */
  readonly sounds: Map<string, Pcm>;
  /** The base volume of a media clip, linear: a video element's volume option; 1 for a sound clip. */
  gainOf(clipId: string): number;
}

/**
 * The files of `job`'s enabled media sound clips, decoded, and the clips' base volumes; the files
 * in `offline` (missing) are left out. `cache` keeps what was decoded for the next call.
 */
export async function mixMediaOf(
  job: {
    readonly timeline: Readonly<EditTimeline>;
    readonly look: { readonly layout: Readonly<VideoLayout>; readonly assets: readonly AssetRef[] };
  },
  offline: ReadonlySet<string>,
  cache: MediaDecodeCache = new Map(),
): Promise<MixedMedia> {
  const elements = jobElements(job.look.layout, job.look.assets);
  const volumes = new Map<string, number>();
  const wanted = new Map<string, AssetRef>();
  for (const track of job.timeline.audio) {
    if (track.muted) continue;
    for (const clip of track.clips) {
      if (clip.disabled || clip.kind !== 'media') continue;
      const { source } = clip;
      let asset = null;
      if (source.kind === 'asset') asset = source.asset;
      else {
        asset = elements.get(source.elementId)?.asset ?? null;
        const placed = job.look.layout.elements.find((e) => e.id === source.elementId);
        if (placed !== undefined) {
          const { style, warning } = resolveStyle(BUILTIN_STYLES, placed.type, placed.styleId);
          const options =
            style === null
              ? {}
              : resolveOptions(style.options, warning === null ? placed.options : {}).values;
          volumes.set(clip.id, volumeGain(Number(options.volume ?? 100)));
        }
      }
      if (asset !== null && !offline.has(asset.sha256)) wanted.set(asset.sha256, asset);
    }
  }
  const files = new Map<string, { sample: string; durationMs: number }>();
  const sounds = new Map<string, Pcm>();
  for (const [hash, asset] of wanted) {
    let video = cache.get(hash) ?? null;
    if (video === null) {
      video = isAudioType(asset.type) ? await decodeSoundFile(hash) : await decodeVideo(hash);
      // A file that could not be read is asked for again next time (it may be there by then).
      if (video !== null) cache.set(hash, video);
    }
    if (video?.sound == null) continue;
    sounds.set(assetUrl(hash), video.sound);
    files.set(hash, { sample: assetUrl(hash), durationMs: video.durationMs });
  }
  return { files, sounds, gainOf: (clipId) => volumes.get(clipId) ?? 1 };
}
