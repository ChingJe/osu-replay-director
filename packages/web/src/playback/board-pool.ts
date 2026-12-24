/**
 * The website's leaderboards of one play, made once and shared by everything that asks for one
 * (`BoardPool`). Each clip that shows the play's place on a leaderboard has a query of its own
 * (`BoardQuery`: its order, its size and its mods filter); the pool answers each query with the
 * board it names and loads only what the queries need: a request of the website is made once for a
 * difficulty and a mods combination, whatever the number of clips that need it (the order and
 * the size only sort and cut the answers). Boards are kept by what their query decides, so clips with
 * the same settings get the same board object and nothing is ranked again for them.
 *
 * A board that takes its scores from Local or Both lists the library's replays of the difficulty
 * as well (`LocalRow`): they are read once for the play (the replay shown is not among them), asked
 * of no website, and shared by every clip that lists them.
 */

import {
  WEBSITE_SCORES,
  DEFAULT_LEADERBOARD_SIZE,
  LEADERBOARD_SIZE,
  boardQueryKey,
  boardViewKey,
  exportBoardKey,
  fullBoardLimits,
  isUploadedScore,
  leaderboardRequests,
  localRowsFor,
  localRowsOf,
  mergeLeaderboards,
  modsFilterLabel,
  noRows,
  playersByName,
  rankingOrder,
  sourcedQuery,
  uploadedValueFloor,
  usesLocal,
  usesWebsite,
  websiteQueries,
} from '@ord/core';
import type {
  BoardLookup,
  BoardQuery,
  BoardRows,
  ExportBoard,
  ExportLocal,
  LocalRow,
  LeaderboardOrder,
  LeaderboardSize,
  LeaderboardSource,
  OsuBeatmap,
  OsuLeaderboard,
  OsuRankStatus,
  OsuScore,
  PlayIdentity,
  RulesClient,
  SourcedQuery,
  UnsetScoresFrom,
} from '@ord/core';
import type { BoardQuestion } from './kept-collect.ts';
import { libraryReplaysGeneration } from './library-replays.ts';
import type { Ask } from './online-play.ts';
import { isLost, valueIn } from './play-website.ts';
import type { PlayWebsite, WebsiteRead } from './play-website.ts';

/** The website's states whose difficulties have a leaderboard. */
const LISTED: ReadonlySet<OsuRankStatus> = new Set(['ranked', 'approved', 'qualified', 'loved']);

/** Whether a difficulty in the website's state `status` has a leaderboard. */
function hasLeaderboard(status: OsuRankStatus): boolean {
  return LISTED.has(status);
}

/** The most boards kept at once (clips with the same settings share one; each edit of rows makes another). */
const MAX_BOARDS = 64;

/** What the ranking of a leaderboard depends on besides the scores: the play it is drawn for. */
export interface RankedPlay {
  /** The play's client: a stable play is ranked by stable's score. */
  client: RulesClient;
  /**
   * Whether the play's own pp is known (the pp calculation ran and gave it). Without it the play
   * cannot be placed among scores ranked by pp, so the board is ranked by score.
   */
  hasPp: boolean;
  /**
   * Who the play is and its pp and mods, so that the player's own score on the website that is
   * this very play is left off the board: the play takes its place instead of ranking beside
   * itself. Absent: the board keeps every score.
   */
  uploaded?: PlayIdentity;
  /**
   * The play's player on the website and the name the replay gives them: a library replay under
   * that name shows their picture. Absent: no one (Auto, no API, a player the website lacks).
   */
  player?: { userId: number; name: string };
}

/**
 * The leaderboard the widgets draw of `scores`, ranked in `order` for `play`; null without scores.
 * Ranking by score needs every score's total; a leaderboard without them is ranked by pp, with a
 * warning. Ranking by pp needs some score to have pp (a leaderboard that has none, a map that is
 * not ranked, is ranked by score) and the play's own pp to be known (see {@link rankingOrder}).
 * The order is decided here once, from what the sources are made of, so that a preview and an
 * export of the same play rank the same.
 */
export function leaderboardSource(
  scores: readonly OsuScore[] | null,
  order: LeaderboardOrder,
  play: RankedPlay,
  filter = '',
  limits: readonly OsuScore[] = [],
  size: LeaderboardSize = DEFAULT_LEADERBOARD_SIZE,
  rows?: Readonly<BoardRows>,
  local?: readonly LocalRow[],
  players?: ReadonlyMap<string, number>,
): LeaderboardSource | null {
  if (scores === null) return null;
  const ranked = rankingOrder(scores, order, play.client, play.hasPp);
  // Without pp (a map that is not ranked) the board is by score, which is not a surprise.
  if (ranked !== order && ranked === 'pp')
    console.warn('The leaderboard has scores without a total: it is ranked by pp.');
  const own = play.uploaded;
  const taken = own === undefined ? [] : scores.filter((score) => isUploadedScore(score, own));
  const listed = scores.filter((score) => !taken.includes(score));
  // A score of the play taken off the board that was the lowest one listed (the limit of a full
  // board): the play takes that place, which is known from there up (see `knownFrom`).
  const last = taken.find((score) => limits.some((limit) => limit.scoreId === score.scoreId));
  const floor =
    last === undefined || own === undefined ? null : uploadedValueFloor(last, own, ranked);
  return {
    scores: [...listed],
    limits: [...limits],
    size,
    order: ranked,
    filter,
    ...(floor === null ? {} : { knownFrom: floor }),
    // The score of the play itself stays known, for a leaderboard that lists it again.
    ...(taken.length === 0 ? {} : { taken: [...taken] }),
    ...(rows === undefined || noRows(rows) ? {} : { rows: rows as BoardRows }),
    ...(local === undefined ? {} : { local }),
    ...(players === undefined || players.size === 0 ? {} : { players }),
  };
}

/** The scores of a board as loaded, before they are ranked for a clip. */
export interface LoadedBoard {
  /** Null without a leaderboard, or when none of the requests could be answered. */
  scores: OsuScore[] | null;
  /** Some (or all) requests of a filtered leaderboard failed: it lists less than it should. */
  incomplete: boolean;
  /** The lowest score of every request that came back full; see `LeaderboardSource.limits`. */
  limits: OsuScore[];
}

/**
 * Where the library's replays of the play's difficulty are read from, and which one is the play
 * itself.
 */
export interface LocalReplays {
  /** The MD5 of the difficulty's `.osu`. */
  md5: string;
  /** The library id of the replay being shown (it is not another play); null for Auto. */
  playedId: string | null;
  ask: Ask;
}

/** The most reads of the library's replays one wait makes, when changes keep coming meanwhile. */
const MAX_LOCAL_READS = 4;

/** Whether two lists of local rows hold the same rows with the same values. */
function sameRows(a: readonly LocalRow[], b: readonly LocalRow[]): boolean {
  return a.length === b.length && JSON.stringify(a) === JSON.stringify(b);
}

export class BoardPool {
  private beatmap: OsuBeatmap | null;
  private readonly replayMods: readonly string[];
  private readonly client: RulesClient;
  private readonly website: PlayWebsite | null;
  /** The boards made of the answers, by what their query decides; emptied when an answer comes. */
  private readonly boards = new Map<string, LeaderboardSource | null>();
  /** The merged scores of boards seeded from a job, by `exportBoardKey`. */
  private readonly seeded = new Map<string, LoadedBoard>();
  /** Where the library's replays are read from; null: there is nothing to read them from. */
  private readonly localReplays: LocalReplays | null;
  /** The library's replays of the difficulty once read (or seeded from a job); null until then. */
  private localRows: readonly LocalRow[] | null = null;
  /** {@link libraryReplaysGeneration} when the library's replays were last read. */
  private localRead = 0;
  /** Whether the last read of the library's replays failed (the console was told). */
  private localFailed = false;
  /** The read of the library's replays, while it is being made. */
  private localPending: Promise<void> | null = null;
  /** The boards the user was warned of: not again while the same board is made. */
  private readonly warned = new Set<string>();
  private play: RankedPlay | null = null;
  private changes = 0;
  /**
   * The boards among whose players a library replay's player is looked for ({@link setMatched}):
   * the ones the clips ask for in the preview, those an export job keeps.
   */
  private matched: readonly Readonly<BoardQuery>[] = [];
  /**
   * Whether the pool was made of an export job ({@link seed}). It then has no list of shown
   * boards, and takes the players of every board the job kept: those the clips ask for (a job
   * has no thumbnail). Set once and never cleared.
   */
  private seededFromJob = false;
  /** {@link knownPlayers}, until the next change. */
  private players: ReadonlyMap<string, number> | null = null;
  private readonly listeners = new Set<() => void>();
  /** The queries asked for with their source named; made again when what stands in for one changes. */
  private sourced = new WeakMap<Readonly<BoardQuery>, Readonly<SourcedQuery>>();
  private sourcedFor: UnsetScoresFrom = WEBSITE_SCORES;

  /**
   * `beatmap` is the difficulty on the website (null: it has no leaderboard to ask), `replayMods`
   * the acronyms of the play's mods ("same as replay" lists those) and `client` the play's. Without
   * `website` only what is {@link seed}ed is known. `local` says where the library's replays are
   * read from; without it a board that lists them lists none.
   */
  constructor(
    beatmap: OsuBeatmap | null,
    replayMods: readonly string[],
    client: RulesClient,
    website: PlayWebsite | null = null,
    local: LocalReplays | null = null,
  ) {
    this.beatmap = beatmap;
    this.replayMods = replayMods;
    this.client = client;
    this.website = website;
    this.localReplays = local;
    website?.onAnswer((channel) => {
      // A difficulty the website does not know has no board: what waited for it is drawn.
      const waited = channel === 'osuApi.beatmap' && this.beatmap === null;
      if (channel === 'osuApi.leaderboard' || waited) this.changed();
    });
  }

  /** A pool of the same play on `beatmap`, which asks `website` and knows nothing yet. */
  anew(beatmap: OsuBeatmap | null, website: PlayWebsite): BoardPool {
    return new BoardPool(beatmap, this.replayMods, this.client, website);
  }

  /** What the board `query` names asks of the website of the difficulty `beatmap`. */
  questionsOf(query: Readonly<BoardQuery>, beatmap = this.beatmap): BoardQuestion[] {
    return this.requestsOf(query, beatmap).map((mods) => this.question(mods, beatmap));
  }

  /** The boards as the sources use them: asked with a query, answered with the board it names. */
  readonly lookup: BoardLookup = (query) => this.boardFor(query);

  /** Changes whenever what a board is made of changes (an answer came, the play was set). */
  get version(): number {
    return this.changes;
  }

  /** What a leaderboard nobody chose a source for lists. */
  get unsetScoresFrom(): UnsetScoresFrom {
    return this.website?.unsetScoresFrom ?? WEBSITE_SCORES;
  }

  private withSource(query: Readonly<BoardQuery>): Readonly<SourcedQuery> {
    const unset = this.unsetScoresFrom;
    if (unset !== this.sourcedFor) this.sourced = new WeakMap();
    this.sourcedFor = unset;
    let made = this.sourced.get(query);
    if (made === undefined) {
      made = sourcedQuery(query, unset);
      this.sourced.set(query, made);
    }
    return made;
  }

  private listsLocal(query: Readonly<BoardQuery>): boolean {
    return usesLocal(this.withSource(query));
  }

  setBeatmap(beatmap: OsuBeatmap | null): void {
    this.beatmap = beatmap;
    this.changed();
  }

  /** Sets who the play is, which the ranking of a board needs (see {@link RankedPlay}). */
  setPlay(play: RankedPlay | null): void {
    this.play = play;
    this.changed();
  }

  private changed(): void {
    this.boards.clear();
    this.players = null;
    this.changes++;
    for (const listener of [...this.listeners]) listener();
  }

  /**
   * Calls `listener` whenever {@link version} changes, after the boards are made again (so a
   * board asked for in it is the new one). Returns the function that stops it.
   */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The requests (lists of mods) the website is asked for to make the board `query` names. */
  requestsOf(query: Readonly<BoardQuery>, beatmap = this.beatmap): string[][] {
    // The library's replays are not asked of the website.
    if (!usesWebsite(this.withSource(query))) return [];
    if (beatmap === null || !hasLeaderboard(beatmap.status)) return [];
    return query.mods.mode === 'global' ? [[]] : leaderboardRequests(query.mods, this.replayMods);
  }

  /** How many requests of the website the board `query` names takes (the same ones are made once). */
  requestCount(query: Readonly<BoardQuery>): number {
    return this.requestsOf(query).length;
  }

  /**
   * Whether every request the board `query` names is settled (`PlayWebsite.isSettled`) or being
   * asked, and the library's replays it lists are read or being read.
   */
  isAsked(query: Readonly<BoardQuery>): boolean {
    if (this.listsLocal(query) && !this.localCurrent() && this.localPending === null) return false;
    return this.requestsOf(query).every(
      (mods) =>
        this.isSettled(mods) ||
        this.website?.isPending('osuApi.leaderboard', this.question(mods)) === true,
    );
  }

  /**
   * Whether every request of every board of `queries` is settled, and its replays are read (none is
   * on its way).
   */
  isLoaded(queries: readonly Readonly<BoardQuery>[]): boolean {
    return queries.every(
      (query) =>
        (!this.listsLocal(query) || this.localCurrent()) &&
        this.requestsOf(query).every((mods) => this.isSettled(mods)),
    );
  }

  /** Whether an answer of a board of `queries` is to be asked for again and is not yet. */
  isDue(queries: readonly Readonly<BoardQuery>[]): boolean {
    return this.questionsIn(queries).some((question) =>
      this.website?.isDue('osuApi.leaderboard', question),
    );
  }

  isPending(queries: readonly Readonly<BoardQuery>[]): boolean {
    return this.questionsIn(queries).some((question) =>
      this.website?.isPending('osuApi.leaderboard', question),
    );
  }

  /** `PlayWebsite.renew` for each request of the boards of `queries`. */
  async renew(queries: readonly Readonly<BoardQuery>[]): Promise<void> {
    await Promise.all(
      this.questionsIn(queries).map((question) =>
        this.website?.renew('osuApi.leaderboard', question),
      ),
    );
  }

  private questionsIn(queries: readonly Readonly<BoardQuery>[]): BoardQuestion[] {
    return queries.flatMap((query) => this.questionsOf(query));
  }

  private isSettled(mods: readonly string[]): boolean {
    return this.website?.isSettled('osuApi.leaderboard', this.question(mods)) ?? true;
  }

  private question(mods: readonly string[], beatmap = this.beatmap): BoardQuestion {
    return { beatmapId: beatmap?.beatmapId ?? 0, mods: [...mods], limit: LEADERBOARD_SIZE };
  }

  /** What became of each request of the board `query` names; null for one not asked for yet. */
  readsOf(query: Readonly<BoardQuery>): (WebsiteRead<OsuLeaderboard> | null)[] {
    return this.requestsOf(query).map(
      (mods) => this.website?.known('osuApi.leaderboard', this.question(mods)) ?? null,
    );
  }

  /**
   * Whether the library's replays are known and as the library has them: read since its replays
   * last changed (a read that is made again is not current until it is in), or seeded, or there is
   * nowhere to read them from.
   */
  private localCurrent(): boolean {
    if (!this.localKnown()) return false;
    const reads = this.localReplays !== null && this.localRows !== null;
    return !reads || this.localRead === libraryReplaysGeneration();
  }

  /**
   * Whether the library's replays are known: read, seeded, or there is nowhere to read them from.
   */
  private localKnown(): boolean {
    return this.localRows !== null || this.localReplays === null;
  }

  /** The library's replays of the difficulty (none while they are not read). */
  private localRowsNow(): readonly LocalRow[] {
    return this.localRows ?? [];
  }

  /**
   * Reads the library's replays the first time a board needs them, and again when the library
   * announced that its replays changed since (a replay came or went, a pp was worked out). A
   * read that fails keeps what was known (nothing, at first) and is made again the next time.
   */
  private loadLocal(): Promise<void> {
    const { localReplays } = this;
    if (localReplays === null) return Promise.resolve();
    const stale = this.localRows !== null && this.localRead !== libraryReplaysGeneration();
    if (this.localRows !== null && !stale) return Promise.resolve();
    this.localPending ??= (async () => {
      try {
        // A change announced while a read is under way is read once more, so that the board is not
        // left on rows older than the library's: one more read per change, none without one.
        for (let reads = 0; reads < MAX_LOCAL_READS; reads++) {
          const generation = libraryReplaysGeneration();
          // A call that throws is a read that failed.
          const replays = await localReplays
            .ask('library.listReplays', { beatmapMd5: localReplays.md5 })
            .catch(() => null);
          if (replays === null) {
            // Once for a run of failures: every ask reads again, and each need not say it again.
            if (!this.localFailed) console.warn('The library’s replays could not be listed.');
            this.localFailed = true;
            return;
          }
          this.localFailed = false;
          const rows = localRowsOf(replays, localReplays.md5, localReplays.playedId);
          this.localRead = generation;
          // The same replays as before change nothing the boards are made of.
          if (this.localRows === null || !sameRows(this.localRows, rows)) {
            this.localRows = rows;
            this.changed();
          }
          if (generation === libraryReplaysGeneration()) return;
        }
      } finally {
        this.localPending = null;
      }
    })();
    return this.localPending;
  }

  /** The library's replays as a job keeps them; null when none of `queries` lists them. */
  exportedLocal(queries: readonly Readonly<BoardQuery>[]): ExportLocal | null {
    return queries.some((query) => this.listsLocal(query))
      ? { rows: [...this.localRowsNow()] }
      : null;
  }

  /**
   * Loads what the boards `queries` name that is not known yet: the requests the others already
   * made, or are making, are not made again, nor one that is settled. Resolves when every one is
   * (a board lists less than it should while a request has no answer).
   */
  ensure(queries: readonly Readonly<BoardQuery>[]): Promise<void> {
    const waits: Promise<unknown>[] = [];
    if (queries.some((query) => this.listsLocal(query))) waits.push(this.loadLocal());
    if (this.website !== null) {
      for (const mods of queries.flatMap((query) => this.requestsOf(query))) {
        waits.push(this.website.have('osuApi.leaderboard', this.question(mods)));
      }
    }
    return Promise.all(waits).then(() => this.warnOfFailures(queries));
  }

  /** The boards of `queries` that list less than they should are told on the console, once each. */
  private warnOfFailures(queries: readonly Readonly<BoardQuery>[]): void {
    for (const query of queries) {
      const key = boardQueryKey(this.withSource(query));
      if (this.warned.has(key) || !this.incomplete(query)) continue;
      this.warned.add(key);
      const reads = this.readsOf(query);
      const failed = reads.filter(isLost).length;
      console.warn(`The leaderboard is incomplete: ${failed} of ${reads.length} requests failed.`);
    }
  }

  /** The scores the board `query` names is made of: merged from its requests; null when none answered. */
  merged(query: Readonly<BoardQuery>): LoadedBoard | null {
    // A board of the library's replays alone has none of the website's.
    if (!usesWebsite(this.withSource(query))) return { scores: [], incomplete: false, limits: [] };
    const stored = this.seeded.get(boardId(query));
    if (stored !== undefined) return stored;
    const reads = this.readsOf(query);
    if (reads.length === 0) {
      // A custom filter without a combination lists nothing; a difficulty without a leaderboard has none.
      const listsNothing = this.beatmap !== null && hasLeaderboard(this.beatmap.status);
      return listsNothing ? { scores: [], incomplete: false, limits: [] } : null;
    }
    const answered = reads.flatMap((read) => {
      const answer = valueIn(read);
      return answer === null ? [] : [answer.scores];
    });
    const incomplete = reads.some(isLost);
    if (query.mods.mode === 'global') {
      const scores = answered[0] ?? null;
      return scores === null
        ? null
        : { scores: [...scores], incomplete: false, limits: fullBoardLimits([scores]) };
    }
    // Every request of a filtered board failed: it has no scores, and it lists less than it should.
    if (answered.length === 0) return incomplete ? { scores: null, incomplete, limits: [] } : null;
    const merged = mergeLeaderboards(answered, query.order, this.client, query.mods);
    return { scores: merged.scores, incomplete, limits: merged.limits };
  }

  /** Whether some requests of the board `query` names failed, so that it lists less than it should. */
  incomplete(query: Readonly<BoardQuery>): boolean {
    return this.merged(query)?.incomplete ?? false;
  }

  /**
   * The board the query names as it is drawn, ranked for the play: the same object for the same
   * settings while the answers are the same; null without a leaderboard.
   */
  boardFor(query: Readonly<BoardQuery>): LeaderboardSource | null {
    return this.sourcedBoard(this.withSource(query));
  }

  private websiteHasNone(query: Readonly<SourcedQuery>, loaded: LoadedBoard | null): boolean {
    if (loaded !== null && loaded.scores !== null) return false;
    if (this.seededFromJob || this.website === null) return true;
    const { website, localReplays } = this;
    // The website may still name the difficulty, whose board is then asked for.
    if (this.beatmap === null && localReplays !== null) {
      const difficulty = { md5: localReplays.md5 };
      if (website.isUnheard('osuApi.beatmap', difficulty)) return false;
      if (valueIn(website.known('osuApi.beatmap', difficulty)) !== null) return false;
    }
    return this.requestsOf(query).every(
      (mods) => !website.isUnheard('osuApi.leaderboard', this.question(mods)),
    );
  }

  private sourcedBoard(query: Readonly<SourcedQuery>): LeaderboardSource | null {
    // Boards of the same scores with other rows are other boards.
    const key = boardViewKey(query);
    const known = this.boards.get(key);
    if (known !== undefined) return known;
    let loaded = this.play === null ? null : this.merged(query);
    const noBoard =
      query.leaderboard === true && !usesLocal(query) && this.websiteHasNone(query, loaded);
    // A board that lists the library's replays too lists them where the website has no scores.
    if ((usesLocal(query) || noBoard) && this.play !== null) {
      loaded = {
        scores: loaded?.scores ?? [],
        incomplete: loaded?.incomplete ?? false,
        limits: loaded?.limits ?? [],
      };
    }
    const made =
      loaded === null || loaded.scores === null || this.play === null
        ? null
        : leaderboardSource(
            loaded.scores,
            query.order,
            this.play,
            modsFilterLabel(query.mods, this.replayMods),
            loaded.limits,
            query.size,
            query.rows,
            usesLocal(query)
              ? localRowsFor(this.localRowsNow(), query.mods, this.replayMods)
              : undefined,
            usesLocal(query) ? this.knownPlayers() : undefined,
          );
    // Every edit of a clip's rows makes another board of the same scores: the oldest are let go.
    if (this.boards.size >= MAX_BOARDS) this.boards.clear();
    const board = made !== null && noBoard ? { ...made, noBoard } : made;
    this.boards.set(key, board);
    return board;
  }

  /**
   * Names the boards among whose players a library replay's player is looked for (see
   * {@link knownPlayers}): the clips' boards. A job keeps those alone, so a board only the
   * thumbnail asks for is not among them in the preview either, and the video matches as the
   * preview does. Throws for a pool made of a job, whose players come from the boards it kept.
   */
  setMatched(matched: readonly Readonly<BoardQuery>[]): void {
    if (this.seededFromJob)
      throw new Error('The boards matched cannot be named for a pool made of a job.');
    const keys = (list: readonly Readonly<BoardQuery>[]) =>
      list.map(boardQueryKey).sort().join('|');
    if (keys(matched) === keys(this.matched)) return;
    this.matched = matched;
    this.changed();
  }

  /**
   * The players the play knows on the website, by name: its own player and the players of the
   * clips' boards ({@link setMatched}), whose pictures are downloaded, so that a library replay
   * of one of them can show it without a request.
   */
  private knownPlayers(): ReadonlyMap<string, number> {
    if (this.players !== null) return this.players;
    // A job keeps the scores of the boards the clips ask for, so a pool made of one has them all.
    const shown = this.seededFromJob
      ? [...this.seeded.values()].flatMap((board) => board.scores ?? [])
      : this.knownScores(this.matched);
    // The play's player first, then the others by user id, so that where two share a name the
    // same one is taken whatever the order the answers came in.
    const others = shown
      .map((score) => ({ name: score.user.username, userId: score.user.userId }))
      .sort((a, b) => a.userId - b.userId);
    this.players = playersByName([
      ...(this.play?.player === undefined ? [] : [this.play.player]),
      ...others,
    ]);
    return this.players;
  }

  /** Every score of every board made so far, for the pictures of their players. */
  knownScores(queries: readonly Readonly<BoardQuery>[]): OsuScore[] {
    return queries.flatMap((query) => this.merged(query)?.scores ?? []);
  }

  /**
   * The boards of `queries` as an export job keeps them: each filter once (and, for a filtered
   * one, each order), with the scores merged from the answers; a board of the library's replays
   * alone has none of the website's to keep. Without the `beatmap` no board could be asked for: one
   * that is lost leaves them incomplete.
   */
  exported(
    queries: readonly Readonly<BoardQuery>[],
    beatmap: WebsiteRead<unknown> | null = null,
  ): ExportBoard[] {
    const boards = new Map<string, ExportBoard>();
    for (const query of websiteQueries(queries.map((asked) => this.withSource(asked)))) {
      const { filter, order } = exportBoardKey(query);
      const key = `${filter}|${String(order)}`;
      if (boards.has(key)) continue;
      const loaded = this.merged(query) ?? {
        scores: null,
        incomplete: [beatmap, ...this.readsOf(query)].some(isLost),
        limits: [],
      };
      boards.set(key, {
        filter,
        order: order as ExportBoard['order'],
        scores: loaded.scores,
        incomplete: loaded.incomplete,
        limits: loaded.limits,
      });
    }
    return [...boards.values()];
  }

  /**
   * Makes the boards and the library's replays a job kept the ones this pool answers with (the
   * export asks the website nothing and reads no library).
   */
  seed(boards: readonly ExportBoard[], local: Readonly<ExportLocal> | null = null): void {
    this.seeded.clear();
    this.seededFromJob = true;
    this.localRows = local === null ? null : [...local.rows];
    for (const board of boards) {
      this.seeded.set(`${board.filter}|${String(board.order)}`, {
        scores: board.scores,
        incomplete: board.incomplete,
        limits: board.limits,
      });
    }
    this.changed();
  }
}

/** The id of the board `query` names in a job (`ExportBoard`'s filter and order). */
function boardId(query: Readonly<BoardQuery>): string {
  const { filter, order } = exportBoardKey(query);
  return `${filter}|${String(order)}`;
}
