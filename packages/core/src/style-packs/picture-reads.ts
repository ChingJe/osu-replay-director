/**
 * Which of the osu! website's profile pictures a style pack draws, read from the pack itself:
 * what an export job has to carry for a video to show them.
 */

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

/**
 * The profile pictures `manifest` reads anywhere in its variables, nodes and keyframes. A pack
 * whose option switches the picture off still reads it: the options are the caller's to look at.
 */
export function packPictureReads(manifest: Readonly<StylePackManifest>): PictureReads {
  const text = JSON.stringify({
    vars: manifest.vars,
    root: manifest.root,
    keyframes: manifest.keyframes,
  });
  return { player: PLAYER_PICTURE.test(text), rows: ROW_PICTURE.test(text) };
}
