/**
 * Which player values a style pack reads, found in the pack itself: what decides the fields the
 * inspector offers for a clip drawn in it (see `PlayerOverrides`). A pack that draws a
 * leaderboard's rows shows the player's own row among them, so reading the rows' names or
 * pictures reads the player's name or picture too.
 */

import { playerFieldsOfNames } from '../styles/player-names.ts';
import type { PlayerField } from '../styles/player-overrides.ts';
import { sidedName } from './sided-names.ts';
import type { StylePackManifest } from './types.ts';

/**
 * The names of the player's values, read as themselves, not the tail of a longer name; a card of
 * two plays reads them with a side (`left.player.name`).
 */
const PLAYER_NAME =
  /(?<![\w.])(?:(?:left|right)\.)?(?:player\.[A-Za-z]+|online\.leaderboardRank|online\.totalPp|leaderboard\.liveRank)(?![\w])/g;
const ROW_NAME = /(?<![\w.])item\.name(?![\w.])/;
const ROW_PICTURE = /(?<![\w.])item\.avatar(?![\w.])/;
const ROWS = /(?<![\w.])leaderboard\.rows(?![\w.])/;

/**
 * The player values `manifest` reads anywhere in its variables, nodes and keyframes, as the
 * fields a clip can override. A pack whose option switches a value off still reads it: the options
 * are the caller's to look at.
 */
export function packPlayerFields(manifest: Readonly<StylePackManifest>): PlayerField[] {
  const text = JSON.stringify({
    vars: manifest.vars,
    root: manifest.root,
    keyframes: manifest.keyframes,
  });
  const names = new Set<string>(
    (text.match(PLAYER_NAME) ?? []).map((name) => sidedName(name)?.name ?? name),
  );
  if (ROWS.test(text)) {
    if (ROW_NAME.test(text)) names.add('player.name');
    if (ROW_PICTURE.test(text)) names.add('player.avatar');
  }
  return playerFieldsOfNames(names);
}
