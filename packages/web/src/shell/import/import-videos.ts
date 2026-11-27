/**
 * Whether an import keeps the videos of the beatmap sets in it: the setting decides, unless it
 * says to ask and some of the files have a video. A ticked "Don't ask again" in the question
 * becomes the setting.
 */

import type { ImportVideoOffer } from '@ord/core';
import type { LibraryPrefs } from '../../prefs/library-prefs.ts';
import type { ImportVideosAnswer } from './import-videos-dialog.ts';

/** The settings an import follows. */
export type ImportVideoSettings = Pick<LibraryPrefs, 'importBeatmapVideos' | 'askBeatmapVideos'>;

export interface ImportVideosIo {
  /** The files among `tokens` that have a video (`library.listImportVideos`). */
  list(tokens: readonly string[]): Promise<ImportVideoOffer[]>;
  /** Asks the question; null when it is dismissed. */
  ask(offers: readonly ImportVideoOffer[], preferred: boolean): Promise<ImportVideosAnswer | null>;
  /** Saves the settings the user's answer made. */
  save(settings: ImportVideoSettings): void;
}

/**
 * Whether the import of the files `tokens` name keeps the videos; null when the user cancels
 * the import.
 */
export async function chooseImportVideos(
  settings: ImportVideoSettings,
  tokens: readonly string[],
  io: ImportVideosIo,
): Promise<boolean | null> {
  if (!settings.askBeatmapVideos) return settings.importBeatmapVideos;
  // A listing that fails is no reason to stop: `library.import` reports what is wrong itself.
  const offers = await io.list(tokens).catch((): ImportVideoOffer[] => []);
  if (offers.length === 0) return settings.importBeatmapVideos;
  const answer = await io.ask(offers, settings.importBeatmapVideos);
  if (answer === null) return null;
  if (answer.dontAskAgain) {
    io.save({ importBeatmapVideos: answer.videos, askBeatmapVideos: false });
  }
  return answer.videos;
}
