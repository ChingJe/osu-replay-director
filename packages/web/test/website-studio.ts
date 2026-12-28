/** A studio on the player's replay: the project, the playback's feed and the keeper. */

import { builtinSceneLooks } from '@ord/core';
import type { KeptWebsite } from '@ord/core';
import { until } from '../../../test-support/timing.ts';
import { WebsiteStatus } from '../src/project/website-status.ts';
import type { WidgetPlay } from '../src/playback/widget-sources.ts';
import { WebsiteKeep } from '../src/studio/control/website-keep.ts';
import type { WebsiteKeepConfig } from '../src/studio/control/website-keep.ts';
import { loadProject, newState } from './project-fixtures.ts';
import { openPlay } from './website-play.ts';

export async function openStudio(
  toast: WebsiteKeepConfig['toast'],
  website?: KeptWebsite,
  play: Partial<WidgetPlay> = {},
) {
  const project = loadProject('k', builtinSceneLooks());
  const state = newState(website === undefined ? project : { ...project, website });
  const { feed, setup, result } = openPlay({ kept: () => state.committed.website, ...play });
  const status = new WebsiteStatus({
    feed: () => feed,
    others: () => [],
    playerName: () => 'someone',
    keeps: () => state.committed.website !== undefined,
    drawsPlace: () => undefined,
    hidesUnset: () => false,
    openApiSettings: () => {},
  });
  status.follow();
  const keeper = new WebsiteKeep({ state, feed: () => feed, status, toast });
  await feed.settled;
  await until(() => status.play().state !== null);
  return { state, feed, status, keeper, setup, result };
}

export type Studio = Awaited<ReturnType<typeof openStudio>>;

export const idle = ({ keeper }: Pick<Studio, 'keeper'>) => until(() => keeper.busy === null);
