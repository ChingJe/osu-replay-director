/** Which of the website's profile pictures, and whether the background, a style pack draws. */

import type { StylePackManifest } from './types.ts';

/** The profile pictures a pack's nodes read. */
export interface PictureReads {
  /** The player's picture (`player.avatar`). */
  player: boolean;
  /** The picture of each row of a leaderboard (`item.avatar` of `leaderboard.rows`). */
  rows: boolean;
}

/** A name read as itself: not the tail of a longer one (`other.player.avatar`) or its prefix. */
const PLAYER_PICTURE = /(?<![\w.])player\.avatar(?![\w.])/;
const ROW_PICTURE = /(?<![\w.])item\.avatar(?![\w.])/;
const BACKGROUND = /(?<![\w.])beatmap\.background(?![\w.])/;

function drawnText({ vars, root, keyframes }: Readonly<StylePackManifest>): string {
  return JSON.stringify({ vars, root, keyframes });
}

export function readsBackground(manifest: Readonly<StylePackManifest>): boolean {
  return BACKGROUND.test(drawnText(manifest));
}

/**
 * The profile pictures `manifest` reads anywhere in its variables, nodes and keyframes. A pack
 * whose option switches the picture off still reads it: the options are the caller's to look at.
 */
export function packPictureReads(manifest: Readonly<StylePackManifest>): PictureReads {
  const text = drawnText(manifest);
  return { player: PLAYER_PICTURE.test(text), rows: ROW_PICTURE.test(text) };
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
