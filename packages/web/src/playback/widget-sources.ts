/**
 * Loads what the information widgets need about a play (`WidgetSources`): the pp of the play
 * (`pp.difficulty` and `pp.play` with `scoreSnapshots` of one run of the whole play), the
 * beatmap's tempo, and what the osu! website tells of the play (`online-play.ts`: the beatmap's
 * page and leaderboard, the player's profile, their pictures). Every part is optional: one that
 * fails or is unavailable (no helper, no API, offline) stays null (no pictures: empty) and the
 * playback goes on.
 *
 * The player asks the website when a playback is loaded (`feedWidgets`): the widgets show as
 * soon as the website's answers are in, with the players' initials, and the pictures replace
 * the initials as they arrive. The export draws from what its job kept of the website's answers
 * (`ExportJob.online`), so that both show the same and the export asks the website nothing.
 */

import {
  beatmapBpm,
  clockRate,
  effectiveModsFilter,
  fixedPlayTokens,
  isMd5Hex,
  lastObjectEnd,
  recordValues,
  modsFilterFromOptions,
  modsFilterLabel,
  modsToken,
  scoreSnapshots,
  sliderBreaksUntilFail,
  widgetFrameAt,
  leaderboardOrderOf,
  leaderboardSizeOf,
} from '@ord/core';
import type {
  AppliedMod,
  AvatarRef,
  Beatmap,
  GameEvent,
  LiveValues,
  OrdBridge,
  OsuBeatmap,
  OsuScore,
  OsuUser,
  PlayIdentity,
  PlayPerformance,
  ProcessedBeatmap,
  Replay,
  RuleSet,
  RulesClient,
  StyleRegistry,
  TextValues,
  WidgetSources,
} from '@ord/core';
import type { EditTimeline, ElementClip } from '@ord/core/edit';
import { call } from '../ipc.ts';
import { apiCacheGeneration } from './api-cache.ts';
import {
  DEFAULT_LEADERBOARD_QUERY,
  askOnlineParts,
  askThrough,
  leaderboardSource,
  loadAvatars,
  loadLeaderboard,
} from './online-play.ts';
import type { Ask, LeaderboardAsk, LeaderboardQuery, OnlineParts } from './online-play.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { LeaderboardLoads, leaderboardQueryKey } from './leaderboard-reload.ts';
import { skinName } from '../library/skin-name.ts';
import type { HudState } from '../render/types.ts';
import type { PlayData, PlayTarget } from './load.ts';
import { markedFailTime } from './timeline-markers.ts';

/** Most snapshots `pp.play` takes in one request. */
const MAX_SNAPSHOTS = 100_000;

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
  /**
   * What the website tells of the play (`askOnlineParts`, or an export job's `online`), which
   * may still be coming: the pp are asked for meanwhile.
   */
  online: OnlineParts | Promise<OnlineParts>;
  /**
   * Whether to ask the pp calculator (`pp.difficulty`, `pp.play`); when false the pp, stars and
   * strains stay null. True when absent.
   */
  performance?: boolean;
  /** Which scores the leaderboard lists and how it ranks them (`leaderboardQuery`); global, by pp when absent. */
  leaderboard?: Readonly<LeaderboardQuery>;
}

/** What {@link readLeaderboardQuery} found: the query and what is wrong with the time line's leaderboards. */
interface ReadQuery {
  query: LeaderboardQuery;
  problems: string[];
}

/**
 * What the time line's leaderboard lists and how it ranks the play: the `order`, the size and the mods
 * filter of the first leaderboard clip that is on (enabled, on a track that is on), by start time
 * and, at the same start, the lower track; the global leaderboard by score without one. The
 * widgets share one leaderboard, so leaderboards that disagree are drawn as the first one says
 * (`problems` says so). Quiet: it can be asked on every change of the time line.
 */
export function readLeaderboardQuery(
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
  styles: StyleRegistry = currentStyles(),
): ReadQuery {
  const queries = leaderboardClips(timeline).map(({ clip }): LeaderboardQuery => ({
    order: leaderboardOrderOf(styles, clip),
    size: leaderboardSizeOf(styles, clip),
    mods: modsFilterFromOptions(clip.options),
  }));
  const [query = { ...DEFAULT_LEADERBOARD_QUERY }] = queries;
  const problems: string[] = [];
  if (queries.some((other) => other.order !== query.order)) {
    problems.push(`The leaderboards are sorted differently; all are sorted by ${query.order}.`);
  }
  if (queries.some((other) => other.size !== query.size)) {
    problems.push(`The leaderboards have different sizes; all list ${query.size}.`);
  }
  // Only what decides the scores listed counts: a global filter has no use for its switches.
  const listed = JSON.stringify(effectiveModsFilter(query.mods));
  if (queries.some((other) => JSON.stringify(effectiveModsFilter(other.mods)) !== listed)) {
    problems.push('The leaderboards filter mods differently; all follow the first one.');
  }
  return { query, problems };
}

/**
 * The leaderboard clips that are on (enabled, on a track that is on), by start and, at the same
 * start, the lower track: the first is the one the leaderboard's data follows.
 */
function leaderboardClips(
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
): { clip: ElementClip; index: number }[] {
  return timeline.video
    .flatMap((track, index) =>
      track.disabled
        ? []
        : track.clips.flatMap((clip) =>
            clip.kind === 'element' && clip.type === 'leaderboard' && !clip.disabled
              ? [{ clip, index }]
              : [],
          ),
    )
    .sort((a, b) => a.clip.start - b.clip.start || a.index - b.index);
}

/**
 * Whether the leaderboard data (its order and mods filter) follows clip `clipId`: it is the first
 * leaderboard clip that is on, or none is on (then any clip's data is as good as another's).
 */
export function leaderboardDataFollows(
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
  clipId: string,
): boolean {
  const lead = leaderboardClips(timeline)[0]?.clip.id;
  return lead === undefined || lead === clipId;
}

/** {@link readLeaderboardQuery}, with what is wrong with the time line's leaderboards on the console. */
export function leaderboardQuery(
  timeline: Readonly<Pick<EditTimeline, 'video'>>,
): LeaderboardQuery {
  const { query, problems } = readLeaderboardQuery(timeline);
  for (const problem of problems) console.warn(problem);
  return query;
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

export async function loadWidgetSources(input: WidgetSourceInput): Promise<WidgetSources> {
  const { beatmap } = input;
  const ask = askThrough(input.bridge);
  const mods = [...input.mods];
  const query = input.leaderboard ?? DEFAULT_LEADERBOARD_QUERY;
  const key = { setId: input.beatmapKey.setId, md5: input.beatmapKey.md5 };
  // Without the difficulty's MD5 nothing can be asked about it.
  const known = isMd5Hex(key.md5);
  const calculate = known && input.performance !== false;
  const snapshots = calculate ? scoreSnapshots(input.events, beatmap, input.client, mods) : [];
  const [difficulty, performance, online] = await Promise.all([
    calculate ? ask('pp.difficulty', { beatmap: key, mods }) : Promise.resolve(null),
    calculate && snapshots.length <= MAX_SNAPSHOTS
      ? ask('pp.play', { beatmap: key, mods, snapshots })
      : Promise.resolve(null),
    input.online,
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
    leaderboard: leaderboardSource(
      online.leaderboard,
      query.order,
      {
        client: input.client,
        hasPp: performance !== null,
        uploaded: uploadedPlay(
          online.player,
          performance,
          markedFailTime(input.events),
          mods,
          input.client,
          finalScore(input.events),
        ),
      },
      modsFilterLabel(
        query.mods,
        mods.map((mod) => mod.acronym),
      ),
      online.leaderboardLimits,
      query.size,
    ),
    player: online.player,
    playerName: input.playerName,
    avatars: online.avatars.map((avatar) => ({ ...avatar })),
    // The page of the beatmap when the `.osu` does not say: the website's.
    playText: playText(input, online.beatmap),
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

/** What a reloaded leaderboard is made of: its scores (the pictures of its players come after). */
interface LoadedBoard {
  scores: OsuScore[] | null;
  incomplete: boolean;
  limits: OsuScore[];
}

/** What the feed shows when the website could not answer every request of a leaderboard. */
export const INCOMPLETE_LEADERBOARD_MESSAGE =
  'The leaderboard is incomplete: some of its requests to the osu! website failed.';

/**
 * Where a playback's session finds the widget sources (null until `loadWidgetSources` has
 * answered: the widgets show nothing until then) and what the website told of the play, which
 * an export job keeps. The pictures come last: the sources are given again with them.
 */
export class WidgetFeed {
  sources: WidgetSources | null = null;
  /** What the website told of the play; null until it has answered. */
  online: OnlineParts | null = null;
  /** Resolves once the website's answers and the pictures are in, or could not be had. */
  readonly settled: Promise<void>;
  private done = false;
  private finish = () => {};
  private ask: Ask | null = null;
  /** The API cache the pictures were downloaded into (`apiCacheGeneration`). */
  private generation = apiCacheGeneration();
  /** The pictures being downloaded again for `generation`, which callers meanwhile wait for. */
  private refresh: { generation: number; pending: Promise<void> } | null = null;
  /**
   * The download of the pictures of the board shown, while one is under way (a reloaded board
   * shows before its pictures); null when none is. Exports wait for it (`current`).
   */
  private pictures: Promise<void> | null = null;
  /** What a leaderboard is loaded for besides its query; known once the sources show. */
  private play: (Pick<LeaderboardAsk, 'replayMods' | 'client'> & { score?: number | null }) | null =
    null;
  private readonly boards = new LeaderboardLoads<LoadedBoard>(
    (query) => this.loadBoard(query),
    (query, board) => this.showBoard(query, board),
  );

  private readonly notice: ((message: string) => void) | undefined;
  /** The query of the incomplete board the user was told of last; null once a complete one shows. */
  private noticed: string | null = null;

  /** `notice` is told what the user should know of the leaderboard (it lists less than it should). */
  constructor(notice?: (message: string) => void) {
    this.notice = notice;
    this.settled = new Promise((resolve) => {
      this.finish = resolve;
    });
  }

  /** Whether {@link settled} has resolved. */
  get isSettled(): boolean {
    return this.done;
  }

  /**
   * What the website told of the play, once settled, with the pictures as they are kept now:
   * downloaded again when the API cache was cleared since (which deleted them), so that a job
   * made of it names pictures that are there. With `query` (what the layout asks of the
   * leaderboard now) the leaderboard is the one that query names: it waits for a load that is
   * running and loads it if the one shown is another. The pictures of a leaderboard loaded again
   * come after its scores on the screen, but are waited for here: a job names every picture.
   */
  async current(query?: Readonly<LeaderboardQuery>): Promise<OnlineParts | null> {
    await this.settled;
    if (query !== undefined) await this.reloadLeaderboard(query);
    // A board shown meanwhile has pictures of its own to wait for.
    while (this.pictures !== null) await this.pictures;
    const generation = apiCacheGeneration();
    if (this.online !== null && this.ask !== null && generation !== this.generation) {
      // One download for every caller meanwhile: each gets the pictures as downloaded again.
      if (this.refresh?.generation !== generation) {
        const ask = this.ask;
        const online = this.online;
        const pending = loadAvatars(ask, online).then(
          (avatars) => {
            if (this.refresh !== refresh) return;
            this.generation = generation;
            this.refresh = null;
            this.showAvatarsOf(online, avatars);
          },
          // Not had: the next caller asks again (an export draws the initials of what is lost).
          () => {
            if (this.refresh === refresh) this.refresh = null;
          },
        );
        const refresh = { generation, pending };
        this.refresh = refresh;
      }
      await this.refresh!.pending;
    }
    return this.online;
  }

  /**
   * The website's answers are in: the widgets show them (with initials until the pictures).
   * `play` is what they were loaded for: the leaderboard of the same play is loaded again from it.
   */
  show(
    sources: WidgetSources,
    online: OnlineParts,
    ask: Ask,
    play: Pick<LeaderboardAsk, 'replayMods' | 'client'> & {
      query: Readonly<LeaderboardQuery>;
      /** The play's total score (`finalScore`), for finding its own uploaded score on the board. */
      score?: number | null;
    },
  ): void {
    this.sources = sources;
    this.online = online;
    this.ask = ask;
    this.play = play;
    this.boards.loadedFor(play.query);
    this.tellIfIncomplete(play.query, online.leaderboardIncomplete === true);
  }

  /** Tells the user of an incomplete board once: not again while the same board is loaded again. */
  private tellIfIncomplete(query: Readonly<LeaderboardQuery>, incomplete: boolean): void {
    if (!incomplete) {
      this.noticed = null;
      return;
    }
    const key = leaderboardQueryKey(query);
    if (this.noticed === key) return;
    this.noticed = key;
    this.notice?.(INCOMPLETE_LEADERBOARD_MESSAGE);
  }

  /**
   * Whether the leaderboard is, or is being loaded to be, the one `query` names. True when nothing
   * was loaded for the play (there is nothing to bring up to date); false until the sources are in.
   */
  leaderboardAsked(query: Readonly<LeaderboardQuery>): boolean {
    if (this.play === null) return this.done;
    return this.boards.isAsked(query);
  }

  /**
   * Whether {@link current} with `query` has something to wait for: sources not in, a leaderboard
   * to load, or the pictures of the leaderboard shown still coming.
   */
  waitsFor(query: Readonly<LeaderboardQuery>): boolean {
    if (!this.done) return true;
    if (this.pictures !== null) return true;
    return this.play !== null && !this.boards.isShown(query);
  }

  /**
   * Shows the leaderboard that `query` names, loading it again when it is not the one shown (the
   * layout's order or mods filter changed); what the API client kept answers at once. Resolves
   * when the newest ask is shown, so that an older, slower load never overwrites a newer one.
   */
  async reloadLeaderboard(query: Readonly<LeaderboardQuery>): Promise<void> {
    await this.settled;
    // Nothing was loaded (no API, no window): nothing to bring up to date.
    if (this.online === null || this.play === null) return;
    await this.boards.request(query);
  }

  private async loadBoard(query: Readonly<LeaderboardQuery>): Promise<LoadedBoard> {
    const { ask, online, play } = this;
    if (ask === null || online === null || play === null) {
      return { scores: null, incomplete: false, limits: [] };
    }
    return loadLeaderboard(ask, online.beatmap, { ...play, query });
  }

  private showBoard(query: Readonly<LeaderboardQuery>, board: LoadedBoard): void {
    if (this.online === null || this.sources === null || this.play === null) return;
    const label = modsFilterLabel(query.mods, this.play.replayMods);
    // The pictures already here stay for the players that are on this board too; the others'
    // initials stand in until theirs are downloaded.
    const players = new Set((board.scores ?? []).map((score) => score.user.userId));
    if (this.online.player !== null) players.add(this.online.player.userId);
    const avatars = this.online.avatars.filter((avatar) => players.has(avatar.userId));
    this.online = {
      ...this.online,
      leaderboard: board.scores,
      leaderboardIncomplete: board.incomplete,
      leaderboardLimits: board.limits,
      avatars,
    };
    this.sources = {
      ...this.sources,
      leaderboard: leaderboardSource(
        board.scores,
        query.order,
        {
          client: this.sources.client,
          hasPp: this.sources.performance !== null,
          uploaded: uploadedPlay(
            this.online.player,
            this.sources.performance,
            this.sources.markedFailTime,
            this.sources.mods,
            this.sources.client,
            this.play.score ?? null,
          ),
        },
        label,
        board.limits,
        query.size,
      ),
      avatars: avatars.map((avatar) => ({ ...avatar })),
    };
    this.tellIfIncomplete(query, board.incomplete);
    void this.loadPictures();
  }

  /**
   * Downloads the pictures of what is shown now and shows them (the initials stand in until
   * then). Resolves once they are in, or could not be had.
   */
  loadPictures(): Promise<void> {
    const { ask, online } = this;
    if (ask === null || online === null) return Promise.resolve();
    const loading: Promise<void> = loadAvatars(ask, online)
      .then((avatars) => this.showAvatarsOf(online, avatars))
      // Not had: the initials stay (an export names the pictures it has).
      .catch(() => {})
      .finally(() => {
        if (this.pictures === loading) this.pictures = null;
      });
    this.pictures = loading;
    return loading;
  }

  /**
   * The pictures of the players of `online` are in. A leaderboard loaded meanwhile (the layout
   * changed its filter) came with the pictures of its own players: these are not for it.
   */
  private showAvatarsOf(online: OnlineParts, avatars: AvatarRef[]): void {
    if (this.online?.leaderboard === online.leaderboard) this.showAvatars(avatars);
  }

  /** The pictures are in: the widgets draw them. */
  private showAvatars(avatars: AvatarRef[]): void {
    // None before and none now: nothing to draw again.
    if (avatars.length === 0 && (this.online?.avatars.length ?? 0) === 0) return;
    if (this.online !== null) this.online = { ...this.online, avatars };
    if (this.sources !== null) this.sources = { ...this.sources, avatars };
  }

  settle(): void {
    this.done = true;
    this.finish();
  }
}

/**
 * Sets the information widgets' part of `hud` to the values at beatmap time `time` (`live` is
 * the engine's), or to null while the sources are not loaded.
 */
export function applyWidgetFrame(
  feed: Readonly<Pick<WidgetFeed, 'sources'>> | undefined,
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
  /** Which scores the leaderboard lists and how it ranks them (`leaderboardQuery`). */
  readonly leaderboard?: Readonly<LeaderboardQuery>;
}

/**
 * Loads the information widgets' sources of the player's play (`events`: one run of the whole
 * play) into `feed`, in the background: the widgets show nothing until the pp and the website's
 * answers are there, then what could be loaded, and the players' pictures once downloaded. A
 * difficulty the library does not list (no MD5) gets no pp and no online data.
 */
export function feedWidgets(
  feed: WidgetFeed,
  events: readonly GameEvent[],
  play: WidgetPlay,
): void {
  if (!window.ord) {
    feed.settle();
    return;
  }
  const ask = askThrough(window.ord);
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
    const playerName = replay === null ? 'Auto' : (replay.playerName ?? '');
    const parts = askOnlineParts(ask, {
      md5: md5 ?? '',
      playerName,
      online,
      replayMods: rules.mods.map((mod) => mod.acronym),
      client: rules.client,
      query: play.leaderboard ?? DEFAULT_LEADERBOARD_QUERY,
    });
    const sources = await loadWidgetSources({
      bridge: window.ord!,
      beatmapKey: { setId: play.target.setId, md5: md5 ?? '' },
      parsed: data.parsed,
      beatmap: data.beatmap,
      client: rules.client,
      mods: rules.mods,
      clockRate: clockRate(rules.mods),
      introStart: play.startTime,
      events,
      playerName,
      playedAt: play.playedAt,
      utcOffset: null,
      skinName: skin,
      online: parts,
      leaderboard: play.leaderboard ?? DEFAULT_LEADERBOARD_QUERY,
    });
    const known = await parts;
    feed.show(sources, known, ask, {
      replayMods: rules.mods.map((mod) => mod.acronym),
      client: rules.client,
      query: play.leaderboard ?? DEFAULT_LEADERBOARD_QUERY,
      score: finalScore(events),
    });
    // The pictures after: the widgets draw the players' initials until then.
    await feed.loadPictures();
  })()
    .catch((error: unknown) => {
      console.error('The widgets cannot be loaded:', error);
    })
    .finally(() => feed.settle());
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
