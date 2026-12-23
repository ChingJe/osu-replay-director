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
  boardQueryKey,
  boardRows,
  clockRate,
  NO_CARD_PLACES,
  fixedPlayTokens,
  isMd5Hex,
  lastObjectEnd,
  recordValues,
  modsToken,
  scoreSnapshots,
  sliderBreaksUntilFail,
  widgetFrameAt,
} from '@ord/core';
import type {
  AppliedMod,
  AvatarRef,
  Beatmap,
  BoardQuery,
  BoardRowEntry,
  CardPlaceJudge,
  ExportBoard,
  ExportLocal,
  GameEvent,
  LeaderboardOrder,
  LeaderboardSource,
  LiveValues,
  OrdBridge,
  OsuBeatmap,
  OsuUser,
  PlayIdentity,
  PlayPerformance,
  ProcessedBeatmap,
  Replay,
  RuleSet,
  RulesClient,
  TextValues,
  WidgetSources,
} from '@ord/core';
import { call } from '../ipc.ts';
import { apiCacheGeneration } from './api-cache.ts';
import { askApiUsable } from './api-usable.ts';
import { watchLibraryReplays } from './library-replays.ts';
import { askOnlineParts, askThrough, loadAvatars } from './online-play.ts';
import type { Ask, OnlineParts } from './online-play.ts';
import { BoardPool } from './board-pool.ts';
import type { BoardAsk } from './board-pool.ts';
import { everyBoard } from './project-boards.ts';
import type { ProjectBoards } from './project-boards.ts';
import { skinNames } from '../library/skin-name.ts';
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
   * The library's names of its skins by id (`skinNames`): the `{skin}` of a text is the name of
   * the skin drawn at its moment. A skin it does not list writes nothing.
   */
  skinNames?: ReadonlyMap<string, string>;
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

export async function loadWidgetSources(input: WidgetSourceInput): Promise<WidgetSources> {
  const { beatmap } = input;
  const ask = askThrough(input.bridge);
  const mods = [...input.mods];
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
  input.boards.setPlay({
    client: input.client,
    hasPp: performance !== null,
    ...(online.player === null
      ? {}
      : { player: { userId: online.player.userId, name: input.playerName } }),
    uploaded: uploadedPlay(
      online.player,
      performance,
      markedFailTime(input.events),
      mods,
      input.client,
      finalScore(input.events),
    ),
  });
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

/** The boards `queries` name as one text, whatever their order. */
function queryKeys(queries: readonly Readonly<BoardQuery>[]): string {
  return queries.map(boardQueryKey).sort().join('|');
}

/** What the feed shows when the website could not answer every request of a leaderboard. */
export const INCOMPLETE_LEADERBOARD_MESSAGE =
  'The leaderboard is incomplete: some of its requests to the osu! website failed.';

/** What the feed needs of the play to rank the boards again and to show them. */
interface FeedPlay {
  readonly pool: BoardPool;
  /**
   * Works out whether a card draws the play's place from the play's data (once; the same answer
   * after); absent when it cannot be worked out (the boards of every card are then asked for).
   */
  readonly judgeCards?: (() => Promise<CardPlaceJudge | undefined>) | undefined;
}

/**
 * Where a playback's session finds the widget sources (null until `loadWidgetSources` has
 * answered: the widgets show nothing until then) and what the website told of the play, which
 * an export job keeps. The pictures come last: the sources are given again with them.
 */
export class WidgetFeed {
  sources: WidgetSources | null = null;
  /** What the website told of the play; null until it has answered. */
  online: OnlineParts | null = null;
  /** The play's leaderboards: one answer for every clip that asks for the same board. */
  pool: BoardPool | null = null;
  private cardJudge: CardPlaceJudge | undefined;
  /**
   * Whether a card draws the play's place, from the play's data as it was when `judgeCards` last
   * worked it out; undefined while that is not known. The boards asked for follow it until the
   * studio has the play's scene data of its own.
   */
  get cardPlaces(): CardPlaceJudge | undefined {
    return this.cardJudge;
  }

  /**
   * The boards `wanted` names, those of the cards that draw no place left out: what the cards
   * draw is worked out from the play's data, and only when the cards ask for a board that no
   * other clip does (otherwise there is nothing to leave out).
   */
  private async cardsOf(wanted: BoardsFor): Promise<ProjectBoards> {
    const asked = wanted();
    if (sameBoards(asked, wanted(NO_CARD_PLACES))) return asked;
    return wanted(await this.judgeCards());
  }

  /**
   * Works out (once) whether a card draws the play's place from the play's data, once the
   * playback has settled; undefined when it cannot be worked out.
   */
  async judgeCards(): Promise<CardPlaceJudge | undefined> {
    await this.settled;
    if (this.cardJudge === undefined) this.cardJudge = await this.play?.judgeCards?.();
    return this.cardJudge;
  }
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
   * The download of the pictures of the boards shown, while one is under way (a board loaded
   * later shows before its pictures); null when none is. Exports wait for it (`current`).
   */
  private pictures: Promise<void> | null = null;
  private play: FeedPlay | null = null;
  /** The boards the pictures were last asked for: the clips' and the thumbnail's. */
  private pictured: readonly Readonly<BoardQuery>[] = [];
  /** Of those, the clips' (`BoardPool.setMatched`). */
  private matched: readonly Readonly<BoardQuery>[] = [];

  private readonly notice: ((message: string) => void) | undefined;
  /** The boards the user was told are incomplete last; empty once none is. */
  private noticed = '';
  private readonly boardListeners = new Set<() => void>();
  private stopWatchingPool = () => {};

  /** `notice` is told what the user should know of the leaderboards (one lists less than it should). */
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

  /** The difficulty the playback plays, and its MD5 as the library lists it (`difficultyMd5`). */
  private difficulty: {
    readonly setId: string;
    readonly filename: string;
    readonly md5: Promise<string | null>;
  } | null = null;

  /**
   * The MD5 the playback found for the difficulty `target` (null: the library does not list it),
   * looked up once for the playback; undefined when the playback did not look up that difficulty.
   */
  md5Of(target: Pick<PlayTarget, 'setId' | 'filename'>): Promise<string | null> | undefined {
    const known = this.difficulty;
    return known !== null && known.setId === target.setId && known.filename === target.filename
      ? known.md5
      : undefined;
  }

  /** Keeps `md5`, the lookup of the MD5 of the difficulty `target` the playback plays (`md5Of`). */
  lookedUp(target: Pick<PlayTarget, 'setId' | 'filename'>, md5: Promise<string | null>): void {
    this.difficulty = { setId: target.setId, filename: target.filename, md5 };
  }

  /** Changes whenever the boards the sources give are made of other answers. */
  get boardsVersion(): number {
    return this.pool?.version ?? 0;
  }

  /**
   * Calls `listener` whenever the boards the sources give are made of other answers, whether or
   * not a picture comes with them: what is drawn from them is to be drawn again. Returns the
   * function that stops it.
   */
  onBoardsChange(listener: () => void): () => void {
    this.boardListeners.add(listener);
    return () => this.boardListeners.delete(listener);
  }

  /**
   * What the website told of the play, once settled, with the pictures as they are kept at present:
   * downloaded again when the API cache was cleared since (which deleted them), so that a job
   * made of it names pictures that are there. With `queries` (the boards the clips currently ask
   * for) the clips' boards are the ones those queries name: it waits for a load that is running
   * and loads what is missing. The pictures of boards loaded later come after their scores on the screen,
   * but are waited for here: a job names every picture.
   */
  async current(
    queries?: readonly Readonly<BoardQuery>[],
    ask?: BoardAsk,
  ): Promise<OnlineParts | null> {
    await this.settled;
    // The thumbnail's boards stay in view with the clips', so their players' pictures are not let go.
    if (queries !== undefined) await this.ensure({ clips: queries, thumbnail: this.pictured }, ask);
    // A board shown meanwhile has pictures of its own to wait for.
    while (this.pictures !== null) await this.pictures;
    const generation = apiCacheGeneration();
    if (this.online !== null && this.ask !== null && generation !== this.generation) {
      // One download for every caller meanwhile: each gets the pictures as downloaded again.
      if (this.refresh?.generation !== generation) {
        const ask = this.ask;
        const online = this.online;
        const pending = loadAvatars(ask, this.avatarParts(online)).then(
          (avatars) => {
            if (this.refresh !== refresh) return;
            this.generation = generation;
            this.refresh = null;
            this.showAvatars(avatars);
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
   * Every row of the board `query` names, the listed ones and those left off, best first (the
   * rows of an inspector's list); null while the board is not known.
   */
  rowsOf(query: Readonly<BoardQuery>): readonly BoardRowEntry[] | null {
    const sources = this.sources;
    const board = this.listedBoard(query);
    return sources === null || board === null ? null : boardRows(board, sources);
  }

  /**
   * The order the board `query` names is in fact ranked by: the one asked for, or the score
   * where the scores have no pp to rank by; null while the board is not known.
   */
  orderOf(query: Readonly<BoardQuery>): LeaderboardOrder | null {
    return this.listedBoard(query)?.order ?? null;
  }

  private listedBoard(query: Readonly<BoardQuery>): LeaderboardSource | null {
    return this.sources === null ? null : (this.pool?.listedFor(query) ?? null);
  }

  /** The boards of `queries` as an export job keeps them (see {@link BoardPool.exported}). */
  exportedBoards(queries: readonly Readonly<BoardQuery>[]): ExportBoard[] {
    return this.pool?.exported(queries) ?? [];
  }

  /**
   * The library's replays the boards of `queries` list, as an export job keeps them; null when
   * none lists them.
   */
  exportedLocal(queries: readonly Readonly<BoardQuery>[]): ExportLocal | null {
    return this.pool?.exportedLocal(queries) ?? null;
  }

  /**
   * The website's answers are in: the widgets show them (with initials until the pictures).
   * `play` is what they were loaded for: boards asked for later are loaded from it.
   */
  show(
    sources: WidgetSources,
    online: OnlineParts,
    ask: Ask,
    play: FeedPlay & {
      queries: readonly Readonly<BoardQuery>[];
      /** Of `queries`, the clips' boards: see `BoardPool.setMatched`. */
      matched: readonly Readonly<BoardQuery>[];
    },
  ): void {
    this.sources = sources;
    this.online = online;
    this.ask = ask;
    this.play = play;
    this.pool = play.pool;
    this.stopWatchingPool();
    this.stopWatchingPool = play.pool.onChange(() => {
      for (const listener of [...this.boardListeners]) listener();
    });
    this.pictured = play.queries;
    this.matched = play.matched;
    play.pool.setMatched(this.matched);
    this.tellIfIncomplete(play.queries);
  }

  /** Tells the user of an incomplete board once: not again while the same boards are loaded again. */
  private tellIfIncomplete(queries: readonly Readonly<BoardQuery>[]): void {
    const pool = this.pool;
    const bad =
      pool === null
        ? []
        : queries.filter((query) => pool.incomplete(query)).map((query) => boardQueryKey(query));
    const key = bad.sort().join('|');
    if (key === this.noticed) return;
    this.noticed = key;
    if (key !== '') this.notice?.(INCOMPLETE_LEADERBOARD_MESSAGE);
  }

  /**
   * Whether every board of `wanted` is, or is being loaded to be, known, and its clips' boards are
   * the matched ones (`BoardPool.setMatched`). True when nothing was loaded for the play
   * (there is nothing to bring up to date); false until the sources are in.
   */
  leaderboardAsked(wanted: ProjectBoards): boolean {
    if (this.play === null) return this.done;
    const { pool } = this.play;
    return (
      everyBoard(wanted).every((query) => pool.isAsked(query)) &&
      queryKeys(wanted.clips) === queryKeys(this.matched)
    );
  }

  /**
   * Whether {@link current} with `queries` has something to wait for: sources not in, a board to
   * load, or the pictures of the boards shown still coming.
   */
  waitsFor(queries: readonly Readonly<BoardQuery>[], ask?: BoardAsk): boolean {
    if (!this.done) return true;
    if (this.pictures !== null) return true;
    return this.play !== null && !this.play.pool.isLoaded(queries, ask);
  }

  /**
   * Brings the boards to `wanted`: loads the requests none of the boards shown or being loaded
   * has made (the same request is made once however many clips ask for it), and shows the boards
   * when they are in. What the API client kept answers at once. Resolves when every board is in.
   * `wanted` may be a function that gives the boards for the cards that draw the play's place
   * (what it is given says which, or nothing when that cannot be told): the play's data is
   * needed to judge them, and only asked for when the cards ask for boards of their own.
   */
  async ensure(wanted: ProjectBoards | BoardsFor, ask?: BoardAsk): Promise<void> {
    await this.settled;
    const apart = typeof wanted === 'function' ? await this.cardsOf(wanted) : wanted;
    const queries = everyBoard(apart);
    // Nothing was loaded (no API, no window): nothing to bring up to date.
    if (this.online === null || this.play === null) return;
    const { pool } = this.play;
    // The boards asked for decide whose pictures are in view: a set of boards that is not the one
    // shown shows (and brings) its own players' pictures even when no request was needed.
    const other =
      queryKeys(queries) !== queryKeys(this.pictured) ||
      queryKeys(apart.clips) !== queryKeys(this.matched);
    this.pictured = queries;
    this.matched = apart.clips;
    pool.setMatched(apart.clips);
    const before = pool.version;
    await pool.ensure(queries, ask);
    if (pool.version !== before || other) this.showBoards();
    this.tellIfIncomplete(queries);
  }

  /**
   * The answers of the boards changed: the widgets draw from the sources again, with the pictures
   * of the players of the boards now asked for only (the others' are let go of), and the pictures
   * that are missing come.
   */
  private showBoards(): void {
    if (this.sources === null || this.online === null) return;
    const players = new Set(this.play?.pool.knownScores(this.pictured).map((s) => s.user.userId));
    if (this.online.player !== null) players.add(this.online.player.userId);
    const avatars = this.online.avatars.filter((avatar) => players.has(avatar.userId));
    this.online = { ...this.online, avatars };
    // New sources of the same boards: what is made from them (places, rows) is made again.
    this.sources = { ...this.sources, avatars: avatars.map((avatar) => ({ ...avatar })) };
    void this.loadPictures();
  }

  /** The pictures of the player and of the players of the boards shown now. */
  private avatarParts(online: OnlineParts): Parameters<typeof loadAvatars>[1] {
    return { player: online.player, scores: this.play?.pool.knownScores(this.pictured) ?? [] };
  }

  /**
   * Downloads the pictures of what is shown now and shows them (the initials stand in until
   * then). Resolves once they are in, or could not be had.
   */
  loadPictures(): Promise<void> {
    const { ask, online } = this;
    if (ask === null || online === null) return Promise.resolve();
    const loading: Promise<void> = loadAvatars(ask, this.avatarParts(online))
      // Only the newest download shows: an older, slower one is for boards that are no longer asked.
      .then((avatars) => {
        if (this.pictures === loading) this.showAvatars(avatars);
      })
      // Not had: the initials stay (an export names the pictures it has).
      .catch(() => {})
      .finally(() => {
        if (this.pictures === loading) this.pictures = null;
      });
    this.pictures = loading;
    return loading;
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
  /**
   * The library id of the replay being played; null for Auto (no other play is left out of a
   * board).
   */
  readonly replayId?: string | null;
  /**
   * The boards the video asks of the website (`projectBoards`); a function gives them without
   * those of the cards its argument says draw no place. With `cardPlaces`, the boards of
   * the cards come after the play's data is there to judge them.
   */
  readonly boards: ProjectBoards | BoardsFor;
  /**
   * Works out whether a card draws the play's place from the play's data; undefined when it
   * cannot be.
   */
  readonly cardPlaces?: ((data: CardPlacesData) => CardPlaceJudge | undefined) | undefined;
}

/**
 * The boards the clips (and the thumbnail) ask for, without those of the cards `drawsPlace` says
 * draw no place.
 */
export type BoardsFor = (drawsPlace?: CardPlaceJudge) => ProjectBoards;

/** What a playback has of the play before any board is loaded, to judge the cards by. */
export interface CardPlacesData {
  readonly sources: WidgetSources;
  /** What the website told of the play. */
  readonly online: OnlineParts;
}

/** Whether `a` and `b` name the same boards, the clips' and the thumbnail's alike. */
function sameBoards(a: ProjectBoards, b: ProjectBoards): boolean {
  return (
    queryKeys(a.clips) === queryKeys(b.clips) && queryKeys(a.thumbnail) === queryKeys(b.thumbnail)
  );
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
  // The boards that list the library's replays read them again when the library's change.
  watchLibraryReplays(window.ord);
  const { data, rules, replay } = play;
  void (async () => {
    // The library's listing is asked for once for the playback: the scenes take the MD5 from here.
    const lookup = replay?.beatmapMd5 == null ? difficultyMd5(play.target) : null;
    if (lookup !== null) feed.lookedUp(play.target, lookup);
    const [md5, online, names] = await Promise.all([
      replay?.beatmapMd5 ?? lookup,
      askApiUsable(),
      skinNames(),
    ]);
    const playerName = replay === null ? 'Auto' : (replay.playerName ?? '');
    const replayMods = rules.mods.map((mod) => mod.acronym);
    const parts = await askOnlineParts(ask, {
      md5: md5 ?? '',
      playerName,
      online,
      replayMods,
      client: rules.client,
    });
    const pool = new BoardPool(
      parts.beatmap,
      replayMods,
      rules.client,
      ask,
      isMd5Hex(md5) ? { md5, playedId: play.replayId ?? null } : null,
    );
    const sourcesOf = () =>
      loadWidgetSources({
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
        skinName: names.get(play.target.skinId) ?? '',
        skinNames: names,
        online: parts,
        boards: pool,
      });
    // The boards of the clips that need one whatever the cards draw; the cards add more only when
    // there is something to judge them by.
    const boardsFor: BoardsFor =
      typeof play.boards === 'function' ? play.boards : () => play.boards as ProjectBoards;
    const all = boardsFor();
    const fixed = boardsFor(NO_CARD_PLACES);
    const judged = play.cardPlaces !== undefined && !sameBoards(all, fixed);
    let sources: WidgetSources | undefined;
    let queries = all;
    let judging: Promise<CardPlaceJudge | undefined> | undefined;
    // What the judgement is made from, which is there once the play's data is.
    const judgeCards = (): Promise<CardPlaceJudge | undefined> =>
      (judging ??= (async () => {
        try {
          return play.cardPlaces!({ sources: sources!, online: parts });
        } catch (error) {
          // What cannot be judged is asked for.
          console.error('The cards cannot be judged:', error);
          return undefined;
        }
      })());
    if (!judged) {
      // The boards the layout asks for are in before the widgets show.
      await pool.ensure(everyBoard(all));
      sources = await sourcesOf();
    } else {
      // A card that draws no place has no use for its board: the boards the other clips need are
      // asked for while the play's data is made, and the cards' only when they draw their place.
      [, sources] = await Promise.all([pool.ensure(everyBoard(fixed)), sourcesOf()]);
      const cardPlaces = await judgeCards();
      if (cardPlaces !== undefined) queries = boardsFor(cardPlaces);
      // The boards the layout asks for are in before the widgets show.
      await pool.ensure(everyBoard(queries));
    }
    feed.show(sources!, parts, ask, {
      pool,
      queries: everyBoard(queries),
      matched: queries.clips,
      judgeCards: play.cardPlaces === undefined ? undefined : judgeCards,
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
