/**
 * Makes what the information widgets draw of a play (`WidgetSources`) from the play itself, its pp
 * and what the website told of it. A part that cannot be had stays null, and the playback goes on.
 */

import {
  beatmapBpm,
  fixedPlayTokens,
  isMd5Hex,
  lastObjectEnd,
  modsToken,
  recordValues,
  scoreSnapshots,
  sliderBreaksUntilFail,
} from '@ord/core';
import type {
  AppliedMod,
  Beatmap,
  DifficultyPerformance,
  GameEvent,
  OrdBridge,
  OsuBeatmap,
  OsuUser,
  PlayIdentity,
  PlayPerformance,
  ProcessedBeatmap,
  RulesClient,
  TextValues,
  WidgetSources,
} from '@ord/core';
import type { BoardPool, RankedPlay } from './board-pool.ts';
import { askThrough } from './online-play.ts';
import type { OnlineParts } from './online-play.ts';
import { markedFailTime } from './timeline-markers.ts';

/** Most snapshots `pp.play` takes in one request. */
const MAX_SNAPSHOTS = 100_000;

/** The play as the program has it by itself. */
export interface WidgetPlayInput {
  bridge: Pick<OrdBridge, 'invoke'>;
  /** The difficulty in the library (for the pp channels). */
  beatmapKey: { setId: string; md5: string };
  parsed: Beatmap;
  beatmap: ProcessedBeatmap;
  client: RulesClient;
  mods: readonly AppliedMod[];
  clockRate: number;
  introStart: number;
  /** Every event of one run of the whole play (`recordPlay(...).events`). */
  events: readonly GameEvent[];
  /** The replay's player name; "Auto" for Auto (no online lookup then). */
  playerName: string;
  /**
   * When the play was played, ms since 1970 (a replay's own date; Auto's, when its playback was
   * loaded: `PlaybackSetup.playedAt`): the `{date}` of the text the user adds. Null when not
   * known.
   */
  playedAt: number | null;
  /**
   * The zone that date is written in, minutes ahead of UTC (an export job's `utcOffset`); null:
   * this computer's.
   */
  utcOffset: number | null;
  /** The name of the skin the video is drawn with (the `{skin}` token). */
  skinName: string;
  /**
   * The library's names of its skins by id (`skinNames`): the `{skin}` of a text is the name of
   * the skin drawn at its moment. A skin it does not list writes nothing.
   */
  skinNames?: ReadonlyMap<string, string>;
  /**
   * Whether to ask the pp calculator (`pp.difficulty`, `pp.play`); when false the pp, stars and
   * strains stay null. True when absent.
   */
  performance?: boolean;
}

export interface WidgetSourceInput extends WidgetPlayInput {
  /** What the website tells of the play (`askOnlineParts`, or an export job's `online`). */
  online: OnlineParts;
  /** The website's leaderboards of the play: loaded (or kept by a job) by the caller, ranked here for the play. */
  boards: BoardPool;
}

/** The play's total score at the end of the events, in its client's own units (the HUD's score). */
function finalScore(events: readonly GameEvent[]): number | null {
  return recordValues(events).scores.at(-1)?.value ?? null;
}

/**
 * Who the play is, for taking its own uploaded score off the leaderboard (see `RankedPlay`): its
 * player, its final pp (none for a play that failed, which the website gives none) and its mods.
 */
function uploadedPlay(
  player: Pick<OsuUser, 'userId'> | null,
  performance: Pick<PlayPerformance, 'finalPp'> | null,
  failedAt: number | null,
  mods: readonly AppliedMod[],
  client: RulesClient,
  score: number | null,
): PlayIdentity {
  return {
    userId: player?.userId ?? null,
    pp: failedAt === null ? (performance?.finalPp ?? null) : null,
    score: failedAt === null ? score : null,
    mods: mods.map((mod) => mod.acronym),
    client,
  };
}

/** The play as its boards rank it, played by the website's `player` (null: not known there). */
export function rankedPlay(
  input: Pick<WidgetPlayInput, 'client' | 'mods' | 'events' | 'playerName'>,
  performance: Pick<PlayPerformance, 'finalPp'> | null,
  player: OsuUser | null,
): RankedPlay {
  return {
    client: input.client,
    hasPp: performance !== null,
    ...(player === null ? {} : { player: { userId: player.userId, name: input.playerName } }),
    uploaded: uploadedPlay(
      player,
      performance,
      markedFailTime(input.events),
      input.mods,
      input.client,
      finalScore(input.events),
    ),
  };
}

/** `sources`, of the play `input` names, with what the website tells of it now. */
export function withWebsite(
  sources: WidgetSources,
  input: WidgetPlayInput,
  online: Pick<OnlineParts, 'beatmap' | 'player'>,
): WidgetSources {
  return { ...sources, player: online.player, playText: playText(input, online.beatmap) };
}

/** What the pp calculator gives of a play; null for what it could not. */
export interface PlayValues {
  readonly difficulty: DifficultyPerformance | null;
  readonly performance: PlayPerformance | null;
}

export async function loadPlayValues(input: WidgetPlayInput): Promise<PlayValues> {
  const { beatmap } = input;
  const ask = askThrough(input.bridge);
  const mods = [...input.mods];
  const key = { setId: input.beatmapKey.setId, md5: input.beatmapKey.md5 };
  // Without the difficulty's MD5 nothing can be asked about it.
  const known = isMd5Hex(key.md5);
  const calculate = known && input.performance !== false;
  const snapshots = calculate ? scoreSnapshots(input.events, beatmap, input.client, mods) : [];
  const [difficulty, performance] = await Promise.all([
    calculate ? ask('pp.difficulty', { beatmap: key, mods }) : Promise.resolve(null),
    calculate && snapshots.length <= MAX_SNAPSHOTS
      ? ask('pp.play', { beatmap: key, mods, snapshots })
      : Promise.resolve(null),
  ]);
  return { difficulty, performance };
}

export async function loadWidgetSources(input: WidgetSourceInput): Promise<WidgetSources> {
  return widgetSources(input, await loadPlayValues(input));
}

/** The sources made of the play's own `values` and what the website told; ranks the boards for the play. */
export function widgetSources(input: WidgetSourceInput, values: PlayValues): WidgetSources {
  const { beatmap, online } = input;
  const { difficulty, performance } = values;
  const objects = beatmap.hitObjects;
  input.boards.setPlay(rankedPlay(input, performance, online.player));
  return {
    client: input.client,
    mods: [...input.mods],
    clockRate: input.clockRate,
    firstObjectTime: objects[0]?.time ?? 0,
    lastObjectEnd: lastObjectEnd(objects),
    introStart: input.introStart,
    // The file's times, moved as the beatmap's objects are (old formats are 24 ms late).
    bpm: beatmapBpm(input.parsed.timingPoints).map(({ time, value }) => ({
      time: time + beatmap.timeOffset,
      value,
    })),
    difficulty,
    performance,
    boards: input.boards.lookup,
    player: online.player,
    playerName: input.playerName,
    avatars: online.avatars.map((avatar) => ({ ...avatar })),
    // The page of the beatmap when the `.osu` does not say: the website's.
    playText: playText(input, online.beatmap),
    ...(input.skinNames === undefined ? {} : { skinNames: input.skinNames }),
    markedFailTime: markedFailTime(input.events),
    sliderBreakTimes: sliderBreaksUntilFail(input.events)
      .map((info) => info.time)
      .sort((a, b) => a - b),
  };
}

/**
 * The text tokens fixed for the play: the beatmap's metadata, the player, the mods, the date, the
 * skin and the beatmap's page (by its `.osu`'s ids, else by `online`, the website's beatmap).
 */
function playText(
  input: Pick<
    WidgetPlayInput,
    'parsed' | 'playerName' | 'mods' | 'playedAt' | 'utcOffset' | 'skinName'
  >,
  online: OsuBeatmap | null,
): TextValues {
  const { metadata } = input.parsed;
  return {
    player: input.playerName,
    artist: metadata.artist,
    title: metadata.title,
    diff: metadata.version,
    mapper: metadata.creator,
    mods: modsToken(input.mods),
    ...fixedPlayTokens({
      playedAt: input.playedAt,
      utcOffset: input.utcOffset,
      skin: input.skinName,
      ids: metadata,
      online,
    }),
  };
}
