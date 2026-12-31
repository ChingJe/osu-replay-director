/** A studio on the player's replay: the project, the playback's feed and the keeper. */

import { builtinSceneLooks } from '@ord/core';
import type { KeptWebsite, Replay } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import { until } from '../../../test-support/timing.ts';
import { WebsiteStatus, playsInProject } from '../src/project/website-status.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { keptFor } from '../src/playback/kept-website.ts';
import type { WidgetPlay } from '../src/playback/widget-sources.ts';
import { WebsiteKeep } from '../src/studio/control/website-keep.ts';
import type { WebsiteKeepConfig } from '../src/studio/control/website-keep.ts';
import { loadProject, newState } from './project-fixtures.ts';
import { MD5, openPlay } from './website-play.ts';

/** Another player's play of the difficulty, beside the first in `timeline`. */
export interface SecondOfStudio {
  readonly playerName: string;
  readonly timeline: EditTimeline;
}

export function openStudio(
  toast: WebsiteKeepConfig['toast'],
  website?: KeptWebsite,
  play: Partial<WidgetPlay> = {},
  second?: SecondOfStudio,
) {
  const project = {
    ...loadProject('k', builtinSceneLooks()),
    ...(second === undefined ? {} : { timeline: second.timeline }),
  };
  const state = newState(website === undefined ? project : { ...project, website });
  return studioOn(state, toast, play, second?.playerName);
}

/** The studio on the project of `state` as the playback has just loaded it; `player` is who the second play is of. */
export async function studioOn(
  state: StudioState,
  toast: WebsiteKeepConfig['toast'],
  play: Partial<WidgetPlay> = {},
  player?: string,
) {
  const { feed, setup, result } = openPlay({ kept: () => state.committed.website, ...play });
  const others = (state.committed.timeline.others ?? []).map(({ replay }) => ({
    play: 2 as const,
    replay,
    playerName: player ?? '',
    feed: openPlay({
      kept: () => keptFor(state.committed.website, 2),
      replay: { beatmapMd5: MD5, playerName: player ?? '' } as Replay,
      ...play,
    }).feed,
  }));
  const status = new WebsiteStatus({
    feed: () => feed,
    others: () => playsInProject(others, state.committed.timeline),
    playerName: () => 'someone',
    keeps: () => state.committed.website !== undefined,
    drawsPlace: () => undefined,
    hidesUnset: () => false,
    openApiSettings: () => {},
  });
  status.follow();
  const keeper = new WebsiteKeep({ state, status, toast });
  await Promise.all([feed, ...others.map((other) => other.feed)].map((each) => each.settled));
  await until(() => status.apiState !== null);
  return { state, feed, others, status, keeper, setup, result };
}

export type Studio = Awaited<ReturnType<typeof openStudio>>;

export const idle = ({ keeper }: Pick<Studio, 'keeper'>) => until(() => keeper.busy === null);
