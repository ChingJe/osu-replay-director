import { UNKNOWN_PLAYER, playerNameKey } from './local-rows.ts';
import type { LeaderboardRow } from './widget-data.ts';

/** The player of the play: the website's id (null when it is not known) and the name in the replay file. */
export interface PlayPlayer {
  readonly userId: number | null;
  readonly name: string;
}

/**
 * Whether `row` is a score of the player of the play. A name typed for the row or the clip counts
 * for nothing, and a replay that names no player is nobody's.
 */
export function isRowOfPlayer(
  row: Pick<LeaderboardRow, 'live' | 'userId' | 'playerName'>,
  player: PlayPlayer,
): boolean {
  if (row.live) return true;
  if (row.userId !== null && player.userId !== null) return row.userId === player.userId;
  const name = playerNameKey(row.playerName ?? '');
  return (
    name !== '' && name !== playerNameKey(UNKNOWN_PLAYER) && name === playerNameKey(player.name)
  );
}
