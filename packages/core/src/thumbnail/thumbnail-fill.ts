/** The thumbnail's own values when a player looked up before is filled in. */

import type { PlayerOverrides } from '../styles/player-overrides.ts';
import type { ThumbnailDesign } from './design.ts';

/**
 * `design` with the name, the picture and the country of `player`. `{rank}` stays: it is the play's
 * place on the beatmap's leaderboard, not a rank of the player.
 */
export function filledThumbnail(
  design: Readonly<ThumbnailDesign>,
  player: Readonly<PlayerOverrides>,
): ThumbnailDesign {
  const { name, avatar, country } = player;
  return {
    ...design,
    fields:
      name === undefined
        ? design.fields
        : { ...design.fields, player: { kind: 'manual', value: name } },
    player: {
      ...design.player,
      ...(avatar === undefined ? {} : { avatar }),
      ...(country === undefined ? {} : { country }),
    },
  };
}
