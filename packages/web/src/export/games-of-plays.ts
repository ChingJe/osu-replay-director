/** The renderers of every play of a video, in the WebGL context of the first play's. */

import { PerPlay, skinEnvironmentOf } from '@ord/core/edit';
import type { OtherPlay, PlayNumber } from '@ord/core/edit';
import type { GameRenderer } from '../render/renderer.ts';
import type { SkinLoans } from '../render/skin-loans.ts';
import { createEnvironmentGame, createPlanGame } from './plan-renderer.ts';
import type { PlanGameInput } from './plan-renderer.ts';
import { PlayGames } from './play-games.ts';
import type { PlayGamesInput } from './play-games.ts';

interface GamesInput extends Pick<PlanGameInput, 'container' | 'size'> {
  /** Each play, with the look it was loaded with. */
  readonly plays: PerPlay<Pick<PlanGameInput, 'play' | 'look'>>;
  /** See `PlayGamesInput.onProblem`. */
  onProblem(play: PlayNumber, ...told: Parameters<NonNullable<PlayGamesInput['onProblem']>>): void;
}

export async function createGamesOfPlays(
  { container, size, plays, onProblem }: GamesInput,
  skins: SkinLoans,
): Promise<PerPlay<PlayGames>> {
  const gamesOf = (host: GameRenderer, number: PlayNumber): PlayGames => {
    const { play, look } = plays.of(number);
    return new PlayGames(host, skinEnvironmentOf(look), {
      container,
      play,
      size,
      skins,
      onProblem: (...told) => onProblem(number, ...told),
    });
  };
  const { play, look } = plays.first;
  const host = await createPlanGame({ container, size, skins, play, look });
  const first = gamesOf(host, 1);
  const others: [OtherPlay, PlayGames][] = [];
  try {
    for (const [number, other] of plays.entries()) {
      if (number === 1) continue;
      const { skin } = other.play.data;
      const game = await createEnvironmentGame(host, { container, size, skins, skin, ...other });
      others.push([number, gamesOf(game, number)]);
    }
  } catch (error) {
    disposeGames(new PerPlay(first, others));
    throw error;
  }
  return new PerPlay(first, others);
}

/** Lets go of `games` and their hosts, the first play's last: the others draw with its WebGL context. */
export function disposeGames(games: PerPlay<PlayGames>): void {
  for (const each of games.all().reverse()) {
    each.dispose();
    each.host.destroy();
  }
}
