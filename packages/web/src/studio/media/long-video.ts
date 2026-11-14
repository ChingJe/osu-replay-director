/**
 * A long video put on the time line whole: when a video is longer than a number of minutes and
 * would make the project a number of times as long or more (both are settings, 15 minutes and 3
 * times by default), the user is asked what to do: cut the clip where the video ends, or place
 * all of it. "Don't ask again" remembers the answer in the settings. The rule and the answer are
 * decided here; the dialog is in `long-video-dialog.ts`.
 */

import { MIN_CLIP_MS } from '@ord/core/edit';
import type { LongVideoPrefs } from '../../prefs/media-prefs.ts';

/** What the user answered, and whether to remember it (never for Cancel). */
export type LongAnswer =
  { readonly choice: 'trim' | 'all'; readonly remember: boolean } | { readonly choice: 'cancel' };

/** What the question tells. */
export interface LongQuestion {
  readonly name: string;
  /** How long the file plays, ms. */
  readonly length: number;
  /** The video time it would start at, ms. */
  readonly at: number;
  /** The length of the project now, ms. */
  readonly end: number;
  /** How long the clip is if cut where the video ends; null when there is no room for one. */
  readonly trimmed: number | null;
}

/** How the question reaches the user and the settings. */
export interface LongVideoHost {
  /** The settings now. */
  prefs(): LongVideoPrefs;
  /** Asks the user. */
  ask(question: LongQuestion): Promise<LongAnswer>;
  /** Keeps `choice` as the answer to give without asking from now on. */
  remember(choice: 'trim' | 'all'): void;
}

/**
 * Whether placing `length` ms from `at` into a project that is `end` ms long is a long placing:
 * the file is longer than `minMinutes` and the project would be `ratio` times as long or more.
 */
export function isLongPlacing(
  prefs: LongVideoPrefs,
  length: number,
  at: number,
  end: number,
): boolean {
  return length > prefs.minMinutes * 60_000 && Math.max(end, at + length) >= prefs.ratio * end;
}

/**
 * How long the clip is when it is cut where the video ends: from `at` to `end`, on whole frames;
 * null when that is shorter than the shortest clip (the playhead is at the end or past it).
 */
export function trimmedLength(at: number, end: number, frameMs: number): number | null {
  const room = Math.floor((end - at) / frameMs + 1e-9) * frameMs;
  return room >= MIN_CLIP_MS ? room : null;
}

/**
 * What to do with a file of `length` ms put at `at` (a time on a frame): `whole`, `trim` (to the
 * length `trimmedLength` gives), or `cancel`. Asks unless the placing is not a long one, or the
 * user asked not to be asked and what they chose can be done.
 */
export async function settleLength(
  host: LongVideoHost,
  file: { name: string; length: number; at: number; end: number; frameMs: number },
): Promise<'whole' | 'trim' | 'cancel'> {
  const prefs = host.prefs();
  if (!isLongPlacing(prefs, file.length, file.at, file.end)) return 'whole';
  const trimmed = trimmedLength(file.at, file.end, file.frameMs);
  if (!prefs.ask) {
    if (prefs.remembered === 'all') return 'whole';
    // A remembered cut needs room for a clip: with none, the question is asked again.
    if (trimmed !== null) return 'trim';
  }
  const answer = await host.ask({
    name: file.name,
    length: file.length,
    at: file.at,
    end: file.end,
    trimmed,
  });
  if (answer.choice === 'cancel') return 'cancel';
  if (answer.remember) host.remember(answer.choice);
  return answer.choice === 'trim' ? 'trim' : 'whole';
}

/** A length in words: `28 s`, `45 min`, `2 h`, `2 h 1 min`. */
export function longLength(ms: number): string {
  if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1000))} s`;
  const minutes = Math.max(1, Math.round(ms / 60_000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
