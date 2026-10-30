/**
 * Loads what the information widgets need about a play (`WidgetSources`): the pp of the play
 * (`pp.difficulty` and `pp.play` with `scoreSnapshots` of one run of the whole play), the
 * beatmap's tempo, and with the osu! API the beatmap's leaderboard (`osuApi.beatmap` then
 * `osuApi.leaderboard`, top 50) and the player's profile (`osuApi.user` by name). Every part is
 * optional: one that fails or is unavailable (no helper, no API, offline) stays null and the
 * playback goes on. The player calls it when a playback is loaded; the export calls it once per
 * job, so both show the same.
 */

import {
  beatmapBpm,
  clockRate,
  fixedPlayTokens,
  isMd5Hex,
  lastObjectEnd,
  modsToken,
  scoreSnapshots,
  widgetFrameAt,
} from '@ord/core';
import type {
  AppliedMod,
  Beatmap,
  GameEvent,
  IpcChannel,
  IpcRequest,
  IpcResponse,
  LeaderboardOrder,
  LeaderboardSource,
  LiveValues,
  OrdBridge,
  OsuBeatmap,
  OsuRankStatus,
  OsuUser,
  ProcessedBeatmap,
  Replay,
  RuleSet,
  RulesClient,
  TextValues,
  VideoLayout,
  WidgetSources,
} from '@ord/core';
import { call } from '../ipc.ts';
import { skinName } from '../library/skin-name.ts';
import type { HudState } from '../render/types.ts';
import type { PlayData, PlayTarget } from './load.ts';
import { failTime } from './timeline-markers.ts';

/** Most snapshots `pp.play` takes in one request. */
const MAX_SNAPSHOTS = 100_000;

/** Scores asked of the website's leaderboard. */
const LEADERBOARD_LIMIT = 50;

/** The website's states whose difficulties have a leaderboard. */
const LISTED: ReadonlySet<OsuRankStatus> = new Set(['ranked', 'approved', 'qualified', 'loved']);

/** A channel's answer; null when the call fails, whatever the reason. */
type Ask = <C extends IpcChannel>(
  channel: C,
  request: IpcRequest<C>,
) => Promise<IpcResponse<C> | null>;

/** The name `WidgetSourceInput.playerName` gives Auto. */
const AUTO_NAME = 'Auto';

export interface WidgetSourceInput {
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
  failTime: number | null;
  /** Whether the osu! API is connected (`osuApi.status`); without it no online request is made. */
  online: boolean;
  /**
   * Whether to ask the pp calculator (`pp.difficulty`, `pp.play`); when false the pp, stars and
   * strains stay null. True when absent.
   */
  performance?: boolean;
  /** How the leaderboard ranks the play (`leaderboardOrder`); by pp when absent. */
  leaderboardOrder?: LeaderboardOrder;
}

/**
 * How the layout's leaderboard ranks the play: the `order` option of the first leaderboard that
 * shows in the gameplay, else of the first that shows in another scene (the results); by pp
 * without one. The widgets share one leaderboard, so leaderboards that disagree are drawn in the
 * first one's order, with a warning.
 */
export function leaderboardOrder(layout: Readonly<VideoLayout>): LeaderboardOrder {
  const shown = layout.elements.filter(
    (element) => element.type === 'leaderboard' && element.visible,
  );
  const inGameplay = (element: (typeof shown)[number]): boolean =>
    element.scenes.includes('gameplay');
  const orders = [
    ...shown.filter(inGameplay),
    ...shown.filter((element) => !inGameplay(element)),
  ].map((element) => (element.options.order === 'score' ? 'score' : 'pp'));
  const [order = 'pp'] = orders;
  if (orders.some((other) => other !== order)) {
    console.warn(`The leaderboards are sorted differently; all are sorted by ${order}.`);
  }
  return order;
}

export async function loadWidgetSources(input: WidgetSourceInput): Promise<WidgetSources> {
  const { beatmap, bridge } = input;
  const ask: Ask = async (channel, request) => {
    try {
      const result = await bridge.invoke(channel, request);
      return result.ok ? result.value : null;
    } catch {
      return null;
    }
  };
  const mods = [...input.mods];
  const key = { setId: input.beatmapKey.setId, md5: input.beatmapKey.md5 };
  // Without the difficulty's MD5 nothing can be asked about it.
  const known = isMd5Hex(key.md5);
  const calculate = known && input.performance !== false;
  const snapshots = calculate ? scoreSnapshots(input.events, beatmap, input.client, mods) : [];
  // The website's beatmap: for its leaderboard, and its page when the `.osu` does not say.
  const website = known && input.online ? ask('osuApi.beatmap', { md5: key.md5 }) : null;
  const [difficulty, performance, leaderboard, player, online] = await Promise.all([
    calculate ? ask('pp.difficulty', { beatmap: key, mods }) : Promise.resolve(null),
    calculate && snapshots.length <= MAX_SNAPSHOTS
      ? ask('pp.play', { beatmap: key, mods, snapshots })
      : Promise.resolve(null),
    website?.then((beatmap) => loadLeaderboard(ask, beatmap, input.leaderboardOrder ?? 'pp')) ??
      Promise.resolve(null),
    // Auto has no account, and a replay without a player name names nobody to look up.
    input.online && input.playerName !== AUTO_NAME && input.playerName.trim() !== ''
      ? ask('osuApi.user', { username: input.playerName })
      : Promise.resolve<OsuUser | null>(null),
    website,
  ]);
  const objects = beatmap.hitObjects;
  return {
    client: input.client,
    mods,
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
    leaderboard,
    player,
    playerName: input.playerName,
    playText: playText(input, online ?? null),
    failTime: input.failTime,
  };
}

/**
 * The text tokens fixed for the play: the beatmap's metadata, the player, the mods, the date, the
 * skin and the beatmap's page (by its `.osu`'s ids, else by `online`, the website's beatmap).
 */
function playText(
  input: Pick<
    WidgetSourceInput,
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

/**
 * The leaderboard of `online` (the difficulty on the website), to be ranked in `order`; null when it has none.
 * Ranking by score needs every score's total; a leaderboard without them is ranked by pp, with
 * a warning.
 */
async function loadLeaderboard(
  ask: Ask,
  online: OsuBeatmap | null,
  order: LeaderboardOrder,
): Promise<LeaderboardSource | null> {
  if (online === null || !LISTED.has(online.status)) return null;
  const board = await ask('osuApi.leaderboard', {
    beatmapId: online.beatmapId,
    mods: [],
    limit: LEADERBOARD_LIMIT,
  });
  if (board === null) return null;
  if (order === 'score' && !board.scores.every((score) => Number.isFinite(score.totalScore))) {
    console.warn('The leaderboard has scores without a total: it is ranked by pp.');
    return { scores: board.scores, order: 'pp' };
  }
  return { scores: board.scores, order };
}

/**
 * Where a playback's session finds the widget sources: null until `loadWidgetSources` has
 * answered (the widgets show nothing until then).
 */
export interface WidgetFeed {
  sources: WidgetSources | null;
}

/**
 * Sets the information widgets' part of `hud` to the values at beatmap time `time` (`live` is
 * the engine's), or to null while the sources are not loaded.
 */
export function applyWidgetFrame(
  feed: Readonly<WidgetFeed> | undefined,
  live: LiveValues,
  time: number,
  hud: Pick<HudState, 'widgets' | 'widgetSources'>,
): void {
  const sources = feed?.sources ?? null;
  hud.widgetSources = sources;
  hud.widgets = sources === null ? null : widgetFrameAt(sources, live, time);
}

/** What `feedWidgets` needs to know about the playback. */
export interface WidgetPlay {
  readonly data: PlayData;
  readonly rules: RuleSet;
  readonly target: PlayTarget;
  readonly replay: Replay | null;
  readonly startTime: number;
  /** When the play was played (`PlaybackSetup.playedAt`). */
  readonly playedAt: number;
  /** How the leaderboard ranks the play (`leaderboardOrder`); by pp when absent. */
  readonly leaderboardOrder?: LeaderboardOrder;
}

/**
 * Loads the information widgets' sources of the player's play (`events`: one run of the whole
 * play) into `feed`, in the background: the widgets show nothing until they are there, and then
 * what could be loaded. A difficulty the library does not list (no MD5) gets no pp and no
 * online data.
 */
export function feedWidgets(
  feed: WidgetFeed,
  events: readonly GameEvent[],
  play: WidgetPlay,
): void {
  if (!window.ord) return;
  const bridge = window.ord;
  const { data, rules, replay } = play;
  void (async () => {
    const [md5, online, skin] = await Promise.all([
      replay?.beatmapMd5 ?? difficultyMd5(play.target),
      call('osuApi.status', {}).then(
        (status) => status.state === 'connected',
        () => false,
      ),
      skinName(play.target.skinId),
    ]);
    feed.sources = await loadWidgetSources({
      bridge,
      beatmapKey: { setId: play.target.setId, md5: md5 ?? '' },
      parsed: data.parsed,
      beatmap: data.beatmap,
      client: rules.client,
      mods: rules.mods,
      clockRate: clockRate(rules.mods),
      introStart: play.startTime,
      events,
      playerName: replay === null ? 'Auto' : (replay.playerName ?? ''),
      playedAt: play.playedAt,
      utcOffset: null,
      skinName: skin,
      failTime: failTime(events),
      online,
      leaderboardOrder: play.leaderboardOrder ?? 'pp',
    });
  })().catch((error: unknown) => {
    console.error('The widgets cannot be loaded:', error);
  });
}

/** The MD5 of the difficulty `target` plays, from the library; null when it is not listed. */
export async function difficultyMd5(target: PlayTarget): Promise<string | null> {
  try {
    const sets = await call('library.listBeatmapSets', {});
    const set = sets.find((candidate) => candidate.id === target.setId);
    const name = target.filename.toLowerCase();
    return set?.difficulties.find((d) => d.filename.toLowerCase() === name)?.md5 ?? null;
  } catch {
    return null;
  }
}
