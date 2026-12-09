/**
 * Which cards of a project draw the play's place, worked out when a job is made on the command
 * line (the app has this from its preview): from the play's data as it is before any board is
 * loaded, as the playback judges its cards when it starts. The boards of the cards that draw none
 * are then not asked of the website, and the job records which cards do (`ExportJob.placeCards`).
 */

import { clockRate } from '@ord/core';
import type { CardPlaceJudge, OrdBridge } from '@ord/core';
import { cardClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { BoardPool } from '../playback/board-pool.ts';
import type { OnlineParts } from '../playback/online-play.ts';
import { cardPlacesOfPlay } from './play-card-places.ts';
import { loadWidgetSources } from '../playback/widget-sources.ts';
import type { ExportPlay } from './export-play.ts';

/** What the judgement is made from. */
export interface JudgeCardsInput {
  readonly bridge: Pick<OrdBridge, 'invoke'>;
  readonly played: ExportPlay;
  readonly beatmapKey: { setId: string; md5: string };
  /** What the website told of the play (without its leaderboards). */
  readonly online: OnlineParts;
  readonly playerName: string;
}

/**
 * Whether each card of `timeline` draws the play's place; undefined when the time line has no
 * card (nothing to judge) or when it cannot be worked out (every card then counts as drawing it,
 * and asks for its board).
 */
export async function judgeCardsOfExportPlay(
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
  input: JudgeCardsInput,
): Promise<CardPlaceJudge | undefined> {
  if (cardClipsOf(timeline).length === 0) return undefined;
  try {
    const { played, online } = input;
    const { data, rules, replay, startTime } = played.play;
    const sources = await loadWidgetSources({
      bridge: input.bridge,
      beatmapKey: input.beatmapKey,
      parsed: data.parsed,
      beatmap: data.beatmap,
      client: rules.client,
      mods: rules.mods,
      clockRate: clockRate(rules.mods),
      introStart: startTime,
      events: played.events,
      playerName: input.playerName,
      playedAt: replay?.timestamp ?? null,
      utcOffset: null,
      skinName: '',
      online,
      // The place is what the judgement replaces: it needs no pp.
      performance: false,
      boards: new BoardPool(
        online.beatmap,
        rules.mods.map((mod) => mod.acronym),
        rules.client,
      ),
    });
    return cardPlacesOfPlay({ sources, online, play: played.play, result: played.result });
  } catch {
    return undefined;
  }
}
