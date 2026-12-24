/** A replay of the made-up website's player, as the player opens it and as an export loads it. */

import { vi } from 'vitest';
import { DEFAULT_BOARD_QUERY, createGame, createRules, parseBeatmap } from '@ord/core';
import { processBeatmap, recordPlay } from '@ord/core';
import type { Replay } from '@ord/core';
import { osuFile } from '../../../test-support/osu-file.ts';
import { fixture } from '../../../test-support/website-application.ts';
import type { ClientSetup } from '../../../test-support/website-application.ts';
import type { ExportPlay } from '../src/export/export-play.ts';
import { cardPlacesOfPlay } from '../src/export/play-card-places.ts';
import type { PlayData } from '../src/playback/load.ts';
import { feedWidgets } from '../src/playback/feed-widgets.ts';
import { WidgetFeed } from '../src/playback/widget-sources.ts';
import type { WidgetPlay } from '../src/playback/widget-sources.ts';
import { clipBoards } from './clip-boards.ts';

export const MD5 = '0123456789abcdef0123456789abcdef';
export const TARGET = { setId: 'imported:set', filename: 'a.osu', skinId: 'builtin:clean' };

const USER = fixture('user') as { username: string; id: number };
export const PLAYER = USER.username;
export const ROUTES = {
  beatmap: 'GET /beatmaps/lookup',
  board: 'GET /beatmaps/9000001/scores',
  player: `GET /users/${encodeURIComponent(PLAYER)}/osu`,
  best: `GET /users/${USER.id}/scores/best`,
};

/** The website has everything of the play. */
export function serve({ website }: ClientSetup): void {
  website.on(ROUTES.beatmap, () => ({ json: fixture('beatmap-lookup') }));
  website.on(ROUTES.board, () => ({ json: fixture('leaderboard') }));
  website.on(ROUTES.player, () => ({ json: fixture('user') }));
  website.on(ROUTES.best, () => ({ json: fixture('user-best') }));
}

function playedReplay() {
  const parsed = parseBeatmap(osuFile({ hitObjects: ['100,100,1000,1,0'] }), 'stable');
  const rules = createRules({ client: 'stable', mods: [] });
  const beatmap = processBeatmap(parsed, { mods: [] });
  const result = createGame(beatmap, { rules });
  const { events } = recordPlay(result, []);
  const data = { parsed, beatmap, backgroundUrl: null } as unknown as PlayData;
  const replay = { beatmapMd5: MD5, playerName: PLAYER, score: 0, timestamp: 0 };
  return { setup: { data, rules, replay: replay as unknown as Replay }, events, result };
}

/** A playback of the replay, its website's data on its way. */
export function openPlay(more: Partial<WidgetPlay> = {}) {
  const { setup, events, result } = playedReplay();
  const feed = new WidgetFeed();
  feedWidgets(feed, events, {
    ...setup,
    target: TARGET,
    startTime: 0,
    playedAt: 0,
    boards: clipBoards([DEFAULT_BOARD_QUERY]),
    cardPlaces: (told) => cardPlacesOfPlay({ ...told, play: setup, result }),
    ...more,
  });
  return { feed, setup, result };
}

/** The replay as an export loads it. */
export function exportPlay(): ExportPlay {
  const { setup, events, result } = playedReplay();
  return {
    play: { ...setup, startTime: 0 },
    replayInfo: { playerName: PLAYER },
    events,
    result,
  } as unknown as ExportPlay;
}

const turn = () =>
  new Promise<void>((resolve) =>
    (globalThis as unknown as { setImmediate(done: () => void): void }).setImmediate(resolve),
  );

/** The longest any way in may wait, by the test's timers. */
const LONGEST_MS = 400_000;

/** What `asked` gives, and how many seconds it takes by the test's timers, which it moves. */
export async function timed<T>(asked: Promise<T>): Promise<{ value: T; seconds: number }> {
  let ended = false;
  const over = asked.finally(() => (ended = true));
  over.catch(() => {});
  const began = performance.now();
  while (!ended && performance.now() - began < LONGEST_MS) {
    // What is worked out in between takes some turns and a millisecond or two.
    for (let turns = 0; turns < 10; turns++) {
      await turn();
      await vi.advanceTimersByTimeAsync(1);
    }
    if (!ended) await vi.advanceTimersByTimeAsync(200);
  }
  if (!ended) throw new Error('It takes longer than any way in may wait.');
  return { value: await over, seconds: Math.round((performance.now() - began) / 1000) };
}
