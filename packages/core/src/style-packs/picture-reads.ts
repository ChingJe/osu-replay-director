/** Which of the website's profile pictures, and whether the background, a style pack draws. */

import { packMatches } from './pack-matches.ts';
import type { StylePackManifest } from './types.ts';

/** The profile pictures a pack's nodes read. */
export interface PictureReads {
  /** The player's picture (`player.avatar`), or that of each of two (`left.player.avatar`). */
  player: boolean;
  /** The picture of each row of a leaderboard (`item.avatar` of `leaderboard.rows`). */
  rows: boolean;
}

/** A name read as itself: not the tail of a longer one (`other.player.avatar`) or its prefix. */
const PLAYER_PICTURE = /(?<![\w.])(?:(?:left|right)\.)?player\.avatar(?![\w.])/g;
const ROW_PICTURE = /(?<![\w.])item\.avatar(?![\w.])/g;
const BACKGROUND = /(?<![\w.])beatmap\.background(?![\w.])/g;

export function readsBackground(manifest: Readonly<StylePackManifest>): boolean {
  return packMatches(manifest, BACKGROUND).length > 0;
}

/**
 * The profile pictures `manifest` reads anywhere in its variables, nodes and keyframes. A pack
 * whose option switches the picture off still reads it: the options are the caller's to look at.
 */
export function packPictureReads(manifest: Readonly<StylePackManifest>): PictureReads {
  return {
    player: packMatches(manifest, PLAYER_PICTURE).length > 0,
    rows: packMatches(manifest, ROW_PICTURE).length > 0,
  };
}

/**
 * The profile pictures an element of `manifest` draws with its `options`: what the pack reads
 * ({@link packPictureReads}), unless a picture option of the style (`avatar` or `avatars`) is
 * off, which draws none. The one rule for what an export carries and what a preview loads.
 */
export function shownPictureReads(
  manifest: Readonly<StylePackManifest>,
  options: Readonly<Record<string, unknown>>,
): PictureReads {
  if (options.avatar === false || options.avatars === false) return { player: false, rows: false };
  return packPictureReads(manifest);
}
