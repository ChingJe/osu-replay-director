/** What is said of a beatmap's song that is so long that its decoded sound takes much memory. */

import { EXPORT_SAMPLE_RATE, MEDIA_LIMITS, longSoundOf } from '@ord/core';
import { fetchBytes } from '../fetch.ts';
import { nextTask } from '../next-task.ts';
import { formatBytes } from '../text-format.ts';
import type { AudioBufferLike, AudioContextLike, FetchBytes } from './context.ts';
import { loadAudioBuffer } from './music-player.ts';

interface SongSound {
  readonly durationMs: number;
  readonly channels: number;
}

/** `1 h 32 min`, `2 h`. */
function hoursAndMinutes(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest === 0 ? '' : ` ${rest} min`}`;
}

/** The sentence about a song that is held decoded once at each of `rates`; null for one that is not longer than 60 minutes. */
export function longSongText(
  { durationMs, channels }: SongSound,
  rates: readonly number[],
  when: string,
): string | null {
  if (!(durationMs > MEDIA_LIMITS.wholeSoundMs)) return null;
  const samples = rates.reduce((sum, rate) => sum + (durationMs / 1000) * rate * channels, 0);
  const memory = formatBytes(samples * Float32Array.BYTES_PER_ELEMENT);
  return `This song is ${hoursAndMinutes(durationMs)} long and takes about ${memory} of memory ${when}.`;
}

/** The songs decoded since the application started, by URL, with the rate the player holds them at. */
const decoded = new Map<string, SongSound & { readonly sampleRate: number }>();
/** The length each song was told to have, by where it was told and its URL, ms. */
const told = new Map<string, number>();

/** Lengths that differ by less are the same one: a file's own and that of its decoded sound do by a little. */
const SAME_LENGTH_MS = 60_000;

/** Tells `notice` of the song, once for the player and once for the studio, and again when its length turns out to be another. */
function tell(
  url: string,
  song: SongSound & { readonly sampleRate: number },
  inStudio: boolean,
  notice: (message: string) => void,
): void {
  const key = `${inStudio ? 'studio' : 'player'} ${url}`;
  const before = told.get(key);
  if (before !== undefined && Math.abs(before - song.durationMs) < SAME_LENGTH_MS) return;
  // The studio's mixer has a copy of its own beside the player's (`WorkerAssets`).
  const text = inStudio
    ? longSongText(song, [song.sampleRate, EXPORT_SAMPLE_RATE], 'while the studio is open')
    : longSongText(song, [song.sampleRate], 'while it is open');
  if (text === null) return;
  told.set(key, song.durationMs);
  notice(text);
}

/** Tells `notice` of the loaded song at `url` when it is very long and the studio opens. */
export function tellOfStudioSong(url: string, notice: (message: string) => void): void {
  const song = decoded.get(url);
  if (song !== undefined) tell(url, song, true, notice);
}

/**
 * Fetches and decodes the song at `url`, for the player or for the studio opened with it, and tells
 * `notice` when it is very long: before it is decoded when the file says so, else after.
 */
export async function loadSong(
  context: AudioContextLike & { readonly sampleRate: number },
  url: string,
  inStudio: boolean,
  notice: (message: string) => void = () => {},
  fetchData: FetchBytes = fetchBytes,
): Promise<AudioBufferLike> {
  const buffer = await loadAudioBuffer(context, url, async (from) => {
    const bytes = await fetchData(from);
    const known = decoded.get(url);
    const long = known ?? (await longSoundOf(new Uint8Array(bytes), nextTask));
    if (long !== null) tell(url, { ...long, sampleRate: context.sampleRate }, inStudio, notice);
    return bytes;
  });
  const { duration, numberOfChannels: channels, sampleRate } = buffer;
  const song = { durationMs: duration * 1000, channels, sampleRate };
  decoded.set(url, song);
  tell(url, song, inStudio, notice);
  return buffer;
}
