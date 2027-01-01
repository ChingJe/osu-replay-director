/**
 * Builds a play's `SceneData` (see `@ord/core`): from the replay header (player, date, mods,
 * counts, score, combo), the beatmap (metadata, difficulty under the mods and what it means at
 * the play's rate, BPM range, length, background), the engine's run (the counts at the end or
 * the fail, the grade by the play's rules), the pp and, with the API, what the website gave.
 *
 * Nothing is fetched here: the widgets' sources carry the pp and the player's profile, and the
 * caller passes the card's leaderboard (`board`), the website's beatmap and the player's best
 * scores. Online parts the caller does not have stay null, and what depends on them is not shown.
 */

import { boardQueryKey, hasFailedBy, sceneOnline, scenePlace, sliderBreaksAt } from '@ord/core';
import type {
  BoardQuery,
  LeaderboardSource,
  OsuBeatmap,
  OsuScore,
  PictureRef,
  RulesClient,
  SceneData,
  WidgetSources,
} from '@ord/core';
import type { HudState } from '../render/types.ts';
import { pictureMap } from '../playback/online-pictures.ts';

export interface SceneDataInput {
  /** The widgets' sources of the same play (the pp, the player's profile). */
  widgets: WidgetSources;
  /**
   * The leaderboard the scene ranks the play among, which is the card's own: the place the data
   * gives is the one the leaderboard element with the same settings shows. Null without one.
   */
  board: LeaderboardSource | null;
  /** What the rest of the play contributes; filled in by the player or the export. */
  play: Omit<SceneData['play'], 'pp' | 'fcPp' | 'ssPp' | 'calculator' | 'failed' | 'sliderBreaks'>;
  beatmap: Omit<SceneData['beatmap'], 'stars' | 'maxCombo' | 'strains' | 'online'>;
  playedAt: number | null;
  /** The zone the play's date is written in (an export job's `utcOffset`); local time when null. */
  utcOffset?: number | null;
  /**
   * The website's beatmap (`osuApi.beatmap`): its favourites, plays and ranked date, and the id
   * the player's best scores are matched by. Null without the API or when the website does not
   * know the beatmap.
   */
  onlineBeatmap: OsuBeatmap | null;
  /**
   * The player's best scores, best first (`osuApi.userBest`). Null when not known (no API, Auto,
   * or not fetched): the top plays and the change of total pp are then not shown. An empty list
   * means the player has no best scores.
   */
  topPlays: readonly OsuScore[] | null;
  /**
   * The website's pictures the scenes show (`scenePictureUrls`), downloaded: the player's cover
   * and badges and the covers of the best scores in view. A picture not listed is not shown.
   */
  pictures: readonly PictureRef[];
}

/**
 * The scene data for the card that ranks the play among the board a query names, made once for
 * each board (cards with the same settings share one): the same for every card but the place on
 * the leaderboard.
 */
export function sceneDataFor(
  input: Omit<SceneDataInput, 'board'>,
): (query: Readonly<BoardQuery>) => SceneData {
  const made = new Map<string, SceneData>();
  return (query) => {
    const key = boardQueryKey(query);
    let data = made.get(key);
    if (data === undefined) {
      data = buildSceneData({ ...input, board: input.widgets.boards(query) });
      made.set(key, data);
    }
    return data;
  };
}

/** What the place of a play among the player's best scores depends on: its pp and whether it failed. */
export interface ScenePlay {
  pp: number | null;
  failed: boolean;
  /** The mods the play has, as acronyms. */
  mods: string[];
  client: RulesClient;
}

/**
 * The play's pp and whether it failed, by the widgets' sources. The website gives a failed play
 * no pp (its grade, F, is the engine's: `play.grade`). A failure here is a play marked failed:
 * where it stopped, or where health ran out in a play that went on.
 */
export function scenePlayOf(widgets: WidgetSources): ScenePlay {
  const failed = widgets.markedFailTime !== null;
  return {
    failed,
    pp: failed ? null : (widgets.performance?.finalPp ?? null),
    mods: widgets.mods.map((mod) => mod.acronym),
    client: widgets.client,
  };
}

export function buildSceneData(input: SceneDataInput): SceneData {
  const { widgets } = input;
  const failedAt = failedPlay(widgets);
  const { pp, failed, mods, client } = scenePlayOf(widgets);
  const difficulty = widgets.difficulty;
  const performance = widgets.performance;
  return {
    player: {
      name: widgets.playerName,
      playedAt: input.playedAt,
      ...(input.utcOffset === undefined ? {} : { utcOffset: input.utcOffset }),
      online: widgets.player,
    },
    beatmap: {
      ...input.beatmap,
      stars: difficulty?.starRating ?? null,
      maxCombo: difficulty?.maxCombo ?? null,
      strains: difficulty?.strains ?? null,
      online: input.onlineBeatmap,
    },
    play: {
      ...input.play,
      failed: failedAt,
      sliderBreaks: input.play.auto ? 0 : widgets.sliderBreakTimes.length,
      pp,
      fcPp: failed ? null : (performance?.fcPp ?? null),
      ssPp: performance?.ssPp ?? difficulty?.ssPp ?? null,
      calculator: performance?.calculatorVersion ?? difficulty?.calculatorVersion ?? null,
    },
    online: sceneOnline({
      player: widgets.player,
      board: input.board,
      topPlays: input.topPlays,
      beatmap: input.onlineBeatmap,
      pp,
      score: input.play.score,
      failed,
      mods,
      client,
    }),
    pictures: pictureMap(input.pictures),
  };
}

/**
 * The moment of the play the HUD state `state` is at, as the scene data `data` of the same play
 * tells its result: the values are the HUD's own, and the place is among the board `query` names.
 * What comes from information that is not loaded yet (the pp, the grade, the place) is not known,
 * as in the HUD.
 */
export function sceneDataAt(
  data: SceneData,
  state: Readonly<HudState>,
  query: Readonly<BoardQuery>,
): SceneData {
  const loaded = loadedPlayOf(data, state, query);
  return {
    ...data,
    unfinished: true,
    play: {
      ...data.play,
      score: state.score,
      accuracy: state.accuracy,
      maxCombo: state.maxCombo ?? state.combo,
      counts: state.judgements,
      unstableRate: state.hitError.unstableRate,
      ...loaded.play,
    },
    online: data.online === null ? null : { ...data.online, ...loaded.place },
  };
}

type LoadedPlay = Pick<SceneData['play'], 'grade' | 'sliderBreaks' | 'pp' | 'fcPp' | 'failed'>;

/** What a moment of the play has from the information that loads after it. */
function loadedPlayOf(
  data: SceneData,
  { widgets, widgetSources: sources, score }: Readonly<HudState>,
  query: Readonly<BoardQuery>,
): { play: LoadedPlay; place: ReturnType<typeof scenePlace> } {
  if (widgets == null || sources == null) {
    return {
      play: { grade: null, sliderBreaks: 0, pp: null, fcPp: null, failed: null },
      place: { leaderboardRank: null, leaderboardFilter: null },
    };
  }
  const failed = hasFailedBy(sources, widgets.time);
  return {
    play: {
      grade: widgets.grade,
      sliderBreaks: data.play.auto ? 0 : sliderBreaksAt(sources, widgets.time),
      pp: failed ? null : widgets.pp.current,
      fcPp: failed ? null : widgets.pp.fcNow,
      failed: failed ? failedPlay(sources) : null,
    },
    place: scenePlace({
      player: sources.player,
      board: sources.boards(query),
      pp: widgets.pp.current,
      score,
      failed,
      client: sources.client,
    }),
  };
}

type FailSources = Pick<
  WidgetSources,
  'markedFailTime' | 'firstObjectTime' | 'lastObjectEnd' | 'clockRate'
>;

/**
 * When a play marked failed failed (real ms into the play) and how much of it was played
 * (0–1), by the widgets' sources; null for a play that is not marked failed.
 */
function failedPlay(widgets: FailSources): SceneData['play']['failed'] {
  const at = widgets.markedFailTime;
  if (at === null) return null;
  const { firstObjectTime: first, lastObjectEnd: last, clockRate } = widgets;
  const rate = clockRate > 0 ? clockRate : 1;
  return {
    atMs: Math.max(0, at - first) / rate,
    fraction: last > first ? Math.min(1, Math.max(0, (at - first) / (last - first))) : 0,
  };
}
