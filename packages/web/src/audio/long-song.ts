/** What is said of a beatmap's song that is so long that its decoded sound takes much memory. */

import { MEDIA_LIMITS, soundLength } from '@ord/core';
import { fetchBytes } from '../fetch.ts';
import { formatBytes } from '../text-format.ts';
import type { AudioBufferLike, AudioContextLike, FetchBytes } from './context.ts';
import { loadAudioBuffer } from './music-player.ts';

interface SongLength {
  readonly durationMs: number;
  readonly channels: number;
}

/** `1 h 32 min`, `2 h`. */
function hoursAndMinutes(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest === 0 ? '' : ` ${rest} min`}`;
}

/** The sentence about a song that is decoded whole at `sampleRate`; null for one that is not longer than 60 minutes. */
export function longSongText(
  { durationMs, channels }: SongLength,
  sampleRate: number,
  when: string,
): string | null {
  if (!(durationMs > MEDIA_LIMITS.wholeSoundMs)) return null;
  const bytes = (durationMs / 1000) * sampleRate * channels * Float32Array.BYTES_PER_ELEMENT;
  return `This song is ${hoursAndMinutes(durationMs)} long and takes about ${formatBytes(bytes)} of memory ${when}.`;
}

/** The songs told of since the application started, by URL. */
const told = new Set<string>();

/**
 * Fetches and decodes the song at `url`, and tells `notice` once when it is very long: before it is
 * decoded when the file says how long it is, else after.
 */
export async function loadSong(
  context: AudioContextLike & { readonly sampleRate: number },
  url: string,
  notice?: (message: string) => void,
  fetchData: FetchBytes = fetchBytes,
): Promise<AudioBufferLike> {
  const tell = (length: SongLength | null): void => {
    if (length === null || notice === undefined || told.has(url)) return;
    const text = longSongText(length, context.sampleRate, 'while it is open');
    if (text === null) return;
    told.add(url);
    notice(text);
  };
  const buffer = await loadAudioBuffer(context, url, async (from) => {
    const bytes = await fetchData(from);
    tell(soundLength(new Uint8Array(bytes)));
    return bytes;
  });
  tell({ durationMs: buffer.duration * 1000, channels: buffer.numberOfChannels });
  return buffer;
}
