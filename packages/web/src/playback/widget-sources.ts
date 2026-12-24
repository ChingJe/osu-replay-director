/**
 * What the information widgets of a playback draw (`WidgetFeed`), loaded in the background and kept
 * up to date with the boards the project asks for; an export draws from what its job kept of it.
 */

import { boardQueryKey, boardRows, NO_CARD_PLACES, sameData, widgetFrameAt } from '@ord/core';
import type {
  AvatarRef,
  BoardQuery,
  BoardRowEntry,
  CardPlaceJudge,
  ExportBoard,
  IpcRequest,
  IpcResponse,
  KeptWebsite,
  LeaderboardOrder,
  LeaderboardSource,
  LiveValues,
  OsuApiState,
  OsuBeatmap,
  OsuLeaderboard,
  OsuScore,
  Replay,
  RuleSet,
  WidgetSources,
} from '@ord/core';
import { apiCacheGeneration } from './api-cache.ts';
import { askingKept } from './kept-website.ts';
import {
  askOnlineParts,
  isPartDue,
  isPartPending,
  loadAvatars,
  loadTopPlays,
  notingLost,
  onlineReads,
  renewParts,
} from './online-play.ts';
import type { Ask, OnlineParts, OnlinePlay, OnlineReads } from './online-play.ts';
import type { BoardPool } from './board-pool.ts';
import type { LocalReplays } from './board-pool.ts';
import { type PlayWebsite, isWanting, valueIn } from './play-website.ts';
import type { WebsiteRead } from './play-website.ts';
import { everyBoard } from './project-boards.ts';
import type { ProjectBoards } from './project-boards.ts';
import type { HudState } from '../render/types.ts';
import type { PlayData, PlayTarget } from './load.ts';
import { rankedPlay, withWebsite } from './widget-load.ts';
import type { PlayValues, WidgetPlayInput } from './widget-load.ts';

/** The boards `queries` name as one text, whatever their order. */
function queryKeys(queries: readonly Readonly<BoardQuery>[]): string {
  return queries.map(boardQueryKey).sort().join('|');
}

/** What the feed shows when the website could not answer every request of a leaderboard. */
export const INCOMPLETE_LEADERBOARD_MESSAGE =
  'The leaderboard is incomplete: some of its requests to the osu! website failed.';

export interface FeedReads extends OnlineReads {
  /** Of each request of the boards asked for; null for one that is not answered yet. */
  readonly boards: readonly (WebsiteRead<OsuLeaderboard> | null)[];
}

/** What a playback has of its play whatever the website tells: what a job of it is made of. */
export interface OwnPlay {
  readonly asked: OnlinePlay;
  readonly input: WidgetPlayInput;
  readonly values: PlayValues;
  readonly local: LocalReplays | null;
  readonly judgeCards?: ((data: CardPlacesData) => CardPlaceJudge | undefined) | undefined;
}

/** What the feed needs of the play to rank the boards again and to show them. */
interface FeedPlay {
  readonly pool: BoardPool;
  readonly asked: OnlinePlay;
  readonly input: WidgetPlayInput;
  /**
   * Works out whether a card draws the play's place from the play's data; absent when it cannot
   * be worked out (the boards of every card are then asked for).
   */
  readonly judgeCards?: ((data: CardPlacesData) => CardPlaceJudge | undefined) | undefined;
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
    this.cardJudge ??= this.judged();
    return this.cardJudge;
  }

  private judged(): CardPlaceJudge | undefined {
    const { sources, online } = this;
    return sources === null || online === null
      ? undefined
      : this.play?.judgeCards?.({ sources, online });
  }
  /** The play as the program has it, whatever the website tells; null when it could not be made. */
  readonly own: Promise<OwnPlay | null>;
  private takeOwn: (own: OwnPlay | null) => void = () => {};
  /** Resolves once the website's answers and the pictures are in, or could not be had. */
  readonly settled: Promise<void>;
  private done = false;
  private finish = () => {};
  private ask: Ask | null = null;
  readonly lostPictures = new Set<string>();
  /** The addresses of the pictures the play has had. */
  readonly hadPictures = new Set<string>();
  /** What the scenes were given last; undefined while they asked for none. */
  private givenTopPlays: readonly OsuScore[] | null | undefined;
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
  private asker: PlayWebsite | null = null;
  private wanted: ProjectBoards | BoardsFor = { clips: [], thumbnail: [] };
  /** Changes of what the scenes draw that are not the boards'. */
  private otherChanges = 0;
  /** The boards the pictures were last asked for: the clips' and the thumbnail's. */
  private pictured: readonly Readonly<BoardQuery>[] = [];
  /** Of those, the clips' (`BoardPool.setMatched`). */
  private matched: readonly Readonly<BoardQuery>[] = [];

  private readonly notice: ((message: string) => void) | undefined;
  /** The boards the user was told are incomplete last; empty once none is. */
  private noticed = '';
  private readonly boardListeners = new Set<() => void>();
  private readonly readListeners = new Set<() => void>();
  private readonly askingListeners = new Set<() => void>();
  private readonly pictureListeners = new Set<() => void>();
  private stopWatchingPool = () => {};

  /** `notice` is told what the user should know of the leaderboards (one lists less than it should). */
  constructor(notice?: (message: string) => void) {
    this.notice = notice;
    this.settled = new Promise((resolve) => {
      this.finish = resolve;
    });
    this.own = new Promise((resolve) => {
      this.takeOwn = resolve;
    });
  }

  get website(): PlayWebsite | null {
    return this.asker;
  }

  askOf(website: PlayWebsite): void {
    this.asker = website;
  }

  hasOwn(own: OwnPlay | null): void {
    this.takeOwn(own);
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

  /** Changes whenever the boards the sources give, or the scenes, are made of other answers. */
  get boardsVersion(): number {
    return (this.pool?.version ?? 0) + this.otherChanges;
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
   * Calls `listener` whenever {@link reads} says something else, be it only the date of a part or
   * the reason it is missing. Returns the function that stops it.
   */
  onReadsChange(listener: () => void): () => void {
    this.readListeners.add(listener);
    return () => this.readListeners.delete(listener);
  }

  /** Calls `listener` whenever something starts or ends being asked (see {@link isAsking}). */
  onAskingChange(listener: () => void): () => void {
    this.askingListeners.add(listener);
    return () => this.askingListeners.delete(listener);
  }

  /** Calls `listener` whenever the play has had a picture it had not before. */
  onPicturesHad(listener: () => void): () => void {
    this.pictureListeners.add(listener);
    return () => this.pictureListeners.delete(listener);
  }

  private tellReads(): void {
    for (const listener of [...this.readListeners]) listener();
  }

  /**
   * What the website told of the play, once settled, with the pictures as they are kept at present:
   * downloaded again when the API cache was cleared since (which deleted them), so that a job
   * made of it names pictures that are there. With `queries` (the boards the clips currently ask
   * for) the clips' boards are the ones those queries name: it waits for a load that is running
   * and loads what is missing. The pictures of boards loaded later come after their scores on the screen,
   * but are waited for here.
   */
  async current(queries?: readonly Readonly<BoardQuery>[]): Promise<OnlineParts | null> {
    await this.settled;
    // The thumbnail's boards stay in view with the clips', so their players' pictures are not let go.
    if (queries !== undefined) await this.ensure({ clips: queries, thumbnail: this.pictured });
    // A board shown meanwhile has pictures of its own to wait for.
    for (let last = null; this.pictures !== last && this.pictures !== null;) {
      last = this.pictures;
      await last;
    }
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
    return this.sources === null ? null : (this.pool?.boardFor(query) ?? null);
  }

  /** The boards of `queries` as an export job keeps them (see {@link BoardPool.exported}). */
  exportedBoards(queries: readonly Readonly<BoardQuery>[]): ExportBoard[] {
    return this.pool?.exported(queries, this.reads?.beatmap) ?? [];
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
      wanted: ProjectBoards | BoardsFor;
      cardPlaces: CardPlaceJudge | undefined;
    },
  ): void {
    this.sources = sources;
    this.online = online;
    this.ask = this.noting(ask);
    this.play = play;
    this.pool = play.pool;
    this.wanted = play.wanted;
    this.cardJudge = play.cardPlaces;
    this.stopWatchingPool();
    this.stopWatchingPool = play.pool.onChange(() => this.tellListeners());
    this.pictured = play.queries;
    this.matched = play.matched;
    play.pool.setMatched(this.matched);
    this.tellIfIncomplete(play.queries);
    this.website?.onAnswer(() => this.tellReads());
    this.website?.onAsking(() => {
      for (const listener of [...this.askingListeners]) listener();
    });
    this.tellReads();
  }

  /**
   * `ask`, which answers for the project's kept pictures itself; the scenes are made again when a
   * picture that was lost before is had, and the pictures had are noted.
   */
  noting(ask: Ask): Ask {
    const kept = askingKept(() => this.website?.kept, ask);
    const lost = notingLost(kept, this.lostPictures, () => this.scenesChanged());
    return async (channel, request) => {
      const answer = await lost(channel, request);
      if (channel === 'osuApi.pictures') {
        const { urls } = request as IpcRequest<'osuApi.pictures'>;
        this.noteHad(urls, answer as IpcResponse<'osuApi.pictures'> | null);
      }
      return answer;
    };
  }

  private noteHad(urls: readonly string[], hashes: IpcResponse<'osuApi.pictures'> | null): void {
    const before = this.hadPictures.size;
    urls.forEach((url, index) => {
      if (typeof hashes?.[index] === 'string') this.hadPictures.add(url);
    });
    if (this.hadPictures.size === before) return;
    for (const listener of [...this.pictureListeners]) listener();
  }

  private giveTopPlays(topPlays: readonly OsuScore[] | null): void {
    const given = this.givenTopPlays;
    this.givenTopPlays = topPlays;
    if (given !== undefined && !sameData(given, topPlays)) this.scenesChanged();
  }

  private scenesChanged(): void {
    this.otherChanges++;
    this.tellListeners();
  }

  private tellListeners(): void {
    for (const listener of [...this.boardListeners]) listener();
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
      !this.partsDue &&
      everyBoard(wanted).every((query) => pool.isAsked(query)) &&
      queryKeys(wanted.clips) === queryKeys(this.matched)
    );
  }

  /**
   * Whether {@link current} with `queries` has something to wait for: sources not in, a board to
   * load, or the pictures of the boards shown still coming.
   */
  waitsFor(queries: readonly Readonly<BoardQuery>[]): boolean {
    if (!this.done) return true;
    if (this.pictures !== null || this.partsDue) return true;
    return this.play !== null && !this.play.pool.isLoaded(queries);
  }

  /**
   * Brings the boards to `wanted`: loads the requests none of the boards shown or being loaded
   * has made (the same request is made once however many clips ask for it), and shows the boards
   * when they are in. What the API client kept answers at once. Resolves when every board is in.
   * `wanted` may be a function that gives the boards for the cards that draw the play's place
   * (what it is given says which, or nothing when that cannot be told): the play's data is
   * needed to judge them, and only asked for when the cards ask for boards of their own.
   */
  async ensure(wanted: ProjectBoards | BoardsFor): Promise<void> {
    await this.settled;
    if (typeof wanted === 'function') this.wanted = wanted;
    const apart = typeof wanted === 'function' ? await this.cardsOf(wanted) : wanted;
    const queries = everyBoard(apart);
    // Nothing was loaded (no API, no window): nothing to bring up to date.
    if (this.online === null || this.play === null) return;
    const { pool } = this.play;
    const { beatmap } = this.online;
    // Beside the boards: none of them waits for a part that is slow to come.
    const parts = this.partsDue ? this.renew([]) : null;
    // The boards asked for decide whose pictures are in view: a set of boards that is not the one
    // shown shows (and brings) its own players' pictures even when no request was needed.
    const other =
      queryKeys(queries) !== queryKeys(this.pictured) ||
      queryKeys(apart.clips) !== queryKeys(this.matched);
    this.pictured = queries;
    this.matched = apart.clips;
    pool.setMatched(apart.clips);
    if (other) this.tellReads();
    await this.loadBoards(pool, queries, other);
    await parts;
    // Another difficulty has boards of its own.
    if (!sameData(beatmap, this.online.beatmap)) await this.loadBoards(pool, this.pictured, false);
  }

  /** Loads what is not known of the boards `queries`; shows them when something came, or `other`. */
  private async loadBoards(
    pool: BoardPool,
    queries: readonly Readonly<BoardQuery>[],
    other: boolean,
  ): Promise<void> {
    const before = pool.version;
    await pool.ensure(queries);
    if (pool.version !== before || other) this.showBoards();
    this.tellIfIncomplete(queries);
  }

  /** The website's difficulty of the MD5 `md5`: the playback's, unless it did not know its own. */
  async beatmapOf(md5: string): Promise<OsuBeatmap | null> {
    if (this.play === null || md5 === this.play.asked.md5) return this.online?.beatmap ?? null;
    return this.website === null
      ? null
      : valueIn(await this.website.have('osuApi.beatmap', { md5 }));
  }

  /** The player's best scores, asked for by the scenes alone; null when not had. */
  async topPlays(): Promise<OsuScore[] | null> {
    if (this.website === null || this.play === null) return null;
    const topPlays = await loadTopPlays(this.website, this.online?.player ?? null);
    this.giveTopPlays(topPlays);
    return topPlays;
  }

  /** What became of what was asked of the website for the play; null while nothing was. */
  get reads(): FeedReads | null {
    if (this.website === null || this.play === null) return null;
    const { asked, pool } = this.play;
    return {
      ...onlineReads(this.website, asked),
      boards: this.pictured.flatMap((query) => pool.readsOf(query)),
    };
  }

  get isWanting(): boolean {
    if (this.reads === null) return false;
    const { boards, ...parts } = this.reads;
    return [...Object.values(parts), ...boards].some(isWanting);
  }

  /**
   * What the website is asked about: the play, and the boards now in view, of `pool`. Null while
   * nothing is asked.
   */
  get questions(): {
    play: OnlinePlay;
    pool: BoardPool;
    queries: readonly Readonly<BoardQuery>[];
  } | null {
    if (this.play === null) return null;
    const { asked, pool } = this.play;
    return { play: asked, pool, queries: this.pictured };
  }

  /** The project keeps or gives up website data: the play is drawn from what answers it now. */
  async keptChanged(): Promise<void> {
    await this.settled;
    await this.showNewer(async (website, { asked, pool }) => {
      if (website.kept === undefined) website.lookAgain();
      website.keptChanged();
      await Promise.all([
        askOnlineParts(website, asked),
        pool.ensure(this.pictured),
        this.givenTopPlays === undefined ? null : this.topPlays(),
      ]);
    });
    this.tellReads();
  }

  /**
   * The osu! API is at `state` now: a leaderboard nobody chose a source for lists what that gives.
   * Returns whether the website can be asked and could not before ({@link askAgain} asks).
   */
  apiIs(state: OsuApiState): boolean {
    const { website } = this;
    if (website === null) return false;
    const before = website.unsetScoresFrom;
    const opened = website.setState(state);
    if (website.unsetScoresFrom !== before) {
      // A play that is loading says which boards it wants once it is in.
      this.settled
        .then(() => this.ensure(this.wanted))
        .catch((error: unknown) => {
          console.warn('The leaderboards could not be loaded:', error);
        });
    }
    return opened;
  }

  /**
   * Asks the website again for what it did not give, or gave only an expired answer of, at once
   * and however short ago that was, and shows what came. Nothing is asked for what is fresh.
   */
  async askAgain(): Promise<void> {
    await this.settled;
    await this.showNewer(async (website, { asked, pool }) => {
      const { topPlays } = onlineReads(website, asked);
      website.forgetTries();
      await Promise.all([
        askOnlineParts(website, asked),
        pool.ensure(this.pictured),
        topPlays === null ? null : this.topPlays(),
      ]);
    });
  }

  private get partsDue(): boolean {
    const { website, play } = this;
    return website !== null && play !== null && isPartDue(website, play.asked);
  }

  /** Whether something the play is drawn from is being asked for. */
  get isAsking(): boolean {
    const { website, play } = this;
    if (website === null || play === null) return false;
    return isPartPending(website, play.asked) || play.pool.isPending(this.pictured);
  }

  /**
   * Asks again for what the play holds of the website and is no longer current, its parts and the
   * boards `queries`, waits for what is being asked, and shows what came.
   */
  async renew(queries = this.pictured): Promise<void> {
    await this.settled;
    const { website, play } = this;
    if (website === null || play === null) return;
    const { asked, pool } = play;
    if (!this.partsDue && !pool.isDue(queries) && !this.isAsking) return;
    const { version } = pool;
    await Promise.all([renewParts(website, asked), pool.renew(queries)]);
    this.adopt();
    const { topPlays } = onlineReads(website, asked);
    if (topPlays !== null) this.giveTopPlays(valueIn(topPlays));
    if (pool.version !== version) this.showBoards();
  }

  /** Shows what a job of the play was told (`PlayWebsite.forJob`), so that nothing of it is asked again. */
  async take(job: PlayWebsite): Promise<void> {
    await this.settled;
    await this.showNewer((website) => website.take(job));
  }

  shows(told: Pick<OnlineParts, 'beatmap' | 'player'>): boolean {
    const { online } = this;
    return (
      online !== null &&
      sameData(online.beatmap, told.beatmap) &&
      sameData(online.player, told.player)
    );
  }

  private async showNewer(
    ask: (website: PlayWebsite, play: FeedPlay) => void | Promise<void>,
  ): Promise<void> {
    const { website } = this;
    if (website === null || this.play === null) return;
    const { asked, pool } = this.play;
    const { version } = pool;
    await ask(website, this.play);
    this.adopt();
    this.giveTopPlays(valueIn(onlineReads(website, asked).topPlays));
    if (pool.version !== version) this.showBoards();
    // A difficulty known only now has boards to ask for, and the cards may draw their place now.
    await this.ensure(this.wanted);
  }

  /** Draws from what the website tells of the difficulty and the player now. */
  private adopt(): void {
    if (this.website === null || this.play === null) return;
    if (this.sources === null || this.online === null) return;
    const { pool, input, asked } = this.play;
    const reads = onlineReads(this.website, asked);
    const beatmap = valueIn(reads.beatmap);
    const player = valueIn(reads.player);
    const other = !sameData(beatmap, this.online.beatmap);
    if (!other && sameData(player, this.online.player)) return;
    this.online = { ...this.online, beatmap, player };
    this.sources = withWebsite(this.sources, input, this.online);
    if (this.cardJudge !== undefined) this.cardJudge = this.judged();
    if (other) {
      pool.setBeatmap(beatmap);
      this.tellReads();
    }
    pool.setPlay(rankedPlay(input, this.sources.performance, player));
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
    this.takeOwn(null);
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
  /** The website's data the project keeps, as it is at each ask. */
  readonly kept?: (() => KeptWebsite | undefined) | undefined;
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
export function sameBoards(a: ProjectBoards, b: ProjectBoards): boolean {
  return (
    queryKeys(a.clips) === queryKeys(b.clips) && queryKeys(a.thumbnail) === queryKeys(b.thumbnail)
  );
}
