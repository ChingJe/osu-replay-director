import type { CardPlaceJudge } from '@ord/core';
import { clipsOfPlay, shapeOf } from '@ord/core/edit';
import type { PlayNumber } from '@ord/core/edit';
import { projectBoards } from '../../playback/project-boards.ts';
import type { WidgetFeed } from '../../playback/widget-sources.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import type { StudioConfig } from './config.ts';
import { LeaderboardFollow } from './leaderboard-follow.ts';

/**
 * Loads the boards a clip or the thumbnail asks for when the project changes them, in the feed of
 * the clip's play (the thumbnail's is the first's): a card whose look draws no place on the play
 * (`cardPlaces`) asks for none.
 */
export function projectLeaderboards(
  config: Pick<StudioConfig, 'state' | 'controller' | 'others' | 'toast'>,
  cardPlaces: () => CardPlaceJudge | undefined,
): Pick<LeaderboardFollow, 'changed' | 'dispose'> {
  const { state } = config;
  const followOf = (play: PlayNumber, feed: () => Readonly<WidgetFeed> | null) =>
    new LeaderboardFollow({
      boards: (drawsPlace) =>
        projectBoards(
          clipsOfPlay(state.timeline, play),
          shapeOf(state.timeline),
          play === 1 ? state.project.thumbnail : null,
          currentStyles(),
          drawsPlace ?? cardPlaces(),
        ),
      feed,
      failed: (error) => {
        console.error(error);
        const reason = error instanceof Error ? error.message : String(error);
        config.toast(`The leaderboard could not be loaded for its filter: ${reason}`, 'warning');
      },
    });
  const follows = [
    followOf(1, () => config.controller.current?.session.widgetFeed ?? null),
    ...config.others.map(({ play, session }) => followOf(play, () => session.widgetFeed)),
  ];
  return {
    changed: () => {
      for (const follow of follows) follow.changed();
    },
    dispose: () => {
      for (const follow of follows) follow.dispose();
    },
  };
}
