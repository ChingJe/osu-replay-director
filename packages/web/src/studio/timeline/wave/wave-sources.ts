/**
 * Where the sound of each audio clip comes from, for its waveform: the beatmap's song (the
 * game sound and the song clips), a sound file of the library, or the video file of a video
 * element. A failure sound has no source of its own (it is the song around the failure), so it
 * has no waveform.
 */

import type { AssetRef, ElementType } from '@ord/core';
import type { AudioClip } from '@ord/core/edit';
import { decodeSound } from '../../../assets/audio-files.ts';
import { assetBytes } from '../../../render/media/asset-bytes.ts';
import { WAVE_BIN_MS } from './peaks.ts';
import type { WavePcm, WaveSource } from './wave-store.ts';

/** The rate the sounds are decoded at for their peaks: bins of 10 ms need far less than a song's own. */
export const WAVE_DECODE_RATE = 16_000;

/** What finding a clip's sound needs of the project (a snapshot: the layout's elements as they are now). */
export interface WaveEnvironment {
  /** The address of the beatmap's song; null when the set has none. */
  readonly songUrl: string | null;
  /** The layout's elements by id (a video element's sound is its video file). */
  readonly elements: ReadonlyMap<string, { type: ElementType; asset: AssetRef | null }>;
}

/** The key of a sound's peaks: the file and what is measured of it. */
const keyOf = (file: string): string => `${file}@${WAVE_BIN_MS}ms@${WAVE_DECODE_RATE}Hz`;

async function decodeBytes(bytes: Uint8Array | null): Promise<WavePcm | null> {
  if (bytes === null) return null;
  const { sampleRate, channels } = await decodeSound(bytes, WAVE_DECODE_RATE);
  return { sampleRate, channels };
}

/** The sound whose waveform `clip` shows; null for a clip without one. */
export function waveSourceOf(clip: Readonly<AudioClip>, env: WaveEnvironment): WaveSource | null {
  switch (clip.kind) {
    case 'gameplayAudio':
    case 'song': {
      if ((clip.kind === 'gameplayAudio' && clip.part === 'fail') || env.songUrl === null) {
        return null;
      }
      const url = env.songUrl;
      return {
        key: keyOf(`song:${url}`),
        async load() {
          const response = await fetch(url);
          if (!response.ok) return null;
          return decodeBytes(new Uint8Array(await response.arrayBuffer()));
        },
      };
    }
    case 'media': {
      const asset =
        clip.source.kind === 'asset'
          ? clip.source.asset
          : (env.elements.get(clip.source.elementId)?.asset ?? null);
      if (asset === null) return null;
      return {
        key: keyOf(`asset:${asset.sha256}`),
        async load() {
          return decodeBytes(await assetBytes(asset.sha256));
        },
      };
    }
  }
}
