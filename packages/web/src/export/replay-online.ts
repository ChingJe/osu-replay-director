import type { CardPlaceJudge, ExportLocal, ExportOnline } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import { bridge, call } from '../ipc.ts';
import { askThrough, loadPlayOnline } from '../playback/online-play.ts';
import { projectBoardQueries } from '../playback/project-boards.ts';
import type { ExportPlay } from './export-play.ts';
import { judgeCardsOfExportPlay } from './job-card-places.ts';
import { timelineNeedsScenes } from './job-online.ts';

/**
 * What the website tells of the replay `replayId` on the difficulty `md5`, asked once as a
 * playback of it would (with the best scores when `timeline` shows scenes), for a job made
 * without one; nothing without the API.
 */
export async function replayOnline(
  replayId: string,
  beatmap: { setId: string; md5: string },
  timeline: Readonly<EditTimeline>,
  played: ExportPlay,
): Promise<{
  online: ExportOnline;
  local: ExportLocal | null;
  drawsPlace: CardPlaceJudge | undefined;
}> {
  const { md5 } = beatmap;
  const [replays, status] = await Promise.all([
    call('library.listReplays', {}),
    call('osuApi.status', {}).catch(() => null),
  ]);
  const replay = replays.find((candidate) => candidate.id === replayId);
  const playerName = replay?.playerName ?? '';
  let drawsPlace: CardPlaceJudge | undefined;
  const loaded = await loadPlayOnline(askThrough(bridge()), {
    md5,
    playerName,
    replayMods: (replay?.mods ?? []).map((mod) => mod.acronym),
    client: replay?.client ?? 'lazer',
    // The boards of the cards that draw no place are not asked for: the cards are judged from
    // the play's data, as the playback does when it starts.
    queries: async (parts) => {
      drawsPlace = await judgeCardsOfExportPlay(timeline, {
        bridge: bridge(),
        played,
        beatmapKey: beatmap,
        online: parts,
        playerName,
      });
      return projectBoardQueries(timeline, null, undefined, drawsPlace);
    },
    online: status?.state === 'connected',
    topPlays: timelineNeedsScenes(timeline),
    avatars: true,
    replayId,
  });
  return { ...loaded, drawsPlace };
}
