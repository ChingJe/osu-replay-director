/**
 * The website's leaderboards of one play, made once and shared by everything that asks for one
 * (`BoardPool`). Each clip that shows the play's place on a leaderboard has a query of its own
 * (`BoardQuery`: its order, its size and its mods filter); the pool answers each query with the
 * board it names and loads only what the queries need: a request of the website is made once for a
 * difficulty and a mods combination, whatever the number of clips that need it (the order and
 * the size only sort and cut the answers). Boards are kept by what their query decides, so clips with
 * the same settings get the same board object and nothing is ranked again for them.
 */

import {
  DEFAULT_LEADERBOARD_SIZE,
  LEADERBOARD_SIZE,
  boardQueryKey,
  boardViewKey,
  exportBoardKey,
  fullBoardLimits,
  isUploadedScore,
  leaderboardRequests,
  mergeLeaderboards,
  modsFilterLabel,
  noRows,
  rankingOrder,
  uploadedValueFloor,
} from '@ord/core';
import type {
  BoardLookup,
  BoardQuery,
  BoardRows,
  ExportBoard,
  LeaderboardOrder,
  LeaderboardSize,
  LeaderboardSource,
  OsuBeatmap,
  OsuRankStatus,
  OsuScore,
  PlayIdentity,
  RulesClient,
} from '@ord/core';
import type { Ask } from './online-play.ts';

/** The website's states whose difficulties have a leaderboard. */
const LISTED: ReadonlySet<OsuRankStatus> = new Set(['ranked', 'approved', 'qualified', 'loved']);

/** Whether a difficulty in the website's state `status` has a leaderboard. */
function hasLeaderboard(status: OsuRankStatus): boolean {
  return LISTED.has(status);
}

/** The most boards kept at once (clips with the same settings share one; each edit of rows makes another). */
const MAX_BOARDS = 64;

/** How many scores a request for a leaderboard asks the website for. */
const LEADERBOARD_REQUEST_SIZE = LEADERBOARD_SIZE;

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

/** What names one request of the website: the difficulty and the mods asked for. */
function requestKey(mods: readonly string[]): string {
  return mods.join(',');
}

export class BoardPool {
  private readonly beatmap: OsuBeatmap | null;
  private readonly replayMods: readonly string[];
  private readonly client: RulesClient;
  private readonly ask: Ask | null;
  /** The answer of each request that came back, by {@link requestKey}; a failed request has none. */
  private readonly answers = new Map<string, readonly OsuScore[] | null>();
  /** The requests being made, by key. */
  private readonly pending = new Map<string, Promise<void>>();
  /** The boards made of the answers, by what their query decides; emptied when an answer comes. */
  private readonly boards = new Map<string, LeaderboardSource | null>();
  /** The merged scores of boards seeded from a job, by `exportBoardKey`. */
  private readonly seeded = new Map<string, LoadedBoard>();
  /** The boards the user was warned of: not again while the same board is made. */
  private readonly warned = new Set<string>();
  private play: RankedPlay | null = null;
  private changes = 0;

  /**
   * `beatmap` is the difficulty on the website (null: it has no leaderboard to ask), `replayMods`
   * the acronyms of the play's mods ("same as replay" lists those) and `client` the play's. `ask`
   * makes the requests; without it only what is {@link seed}ed or {@link record}ed is known.
   */
  constructor(
    beatmap: OsuBeatmap | null,
    replayMods: readonly string[],
    client: RulesClient,
    ask: Ask | null = null,
  ) {
    this.beatmap = beatmap;
    this.replayMods = replayMods;
    this.client = client;
    this.ask = ask;
  }

  /** The boards as the sources use them: asked with a query, answered with the board it names. */
  readonly lookup: BoardLookup = (query) => this.boardFor(query);

  /** Changes whenever what a board is made of changes (an answer came, the play was set). */
  get version(): number {
    return this.changes;
  }

  /** Sets who the play is, which the ranking of a board needs (see {@link RankedPlay}). */
  setPlay(play: RankedPlay | null): void {
    this.play = play;
    this.changed();
  }

  private changed(): void {
    this.boards.clear();
    this.changes++;
  }

  /** The requests (lists of mods) the website is asked for to make the board `query` names. */
  requestsOf(query: Readonly<BoardQuery>): string[][] {
    if (this.beatmap === null || !hasLeaderboard(this.beatmap.status)) return [];
    return query.mods.mode === 'global' ? [[]] : leaderboardRequests(query.mods, this.replayMods);
  }

  /** How many requests of the website the board `query` names takes (the same ones are made once). */
  requestCount(query: Readonly<BoardQuery>): number {
    return this.requestsOf(query).length;
  }

  /** Whether every request the board `query` names has an answer or is being asked. */
  isAsked(query: Readonly<BoardQuery>): boolean {
    return this.requestsOf(query).every((mods) => {
      const key = requestKey(mods);
      return this.answers.has(key) || this.pending.has(key);
    });
  }

  /** Whether every request of every board of `queries` has its answer (none is on its way). */
  isLoaded(queries: readonly Readonly<BoardQuery>[]): boolean {
    return queries.every((query) =>
      this.requestsOf(query).every((mods) => this.answers.has(requestKey(mods))),
    );
  }

  /** The answer of a request of the website arrived (null: it failed). */
  record(mods: readonly string[], scores: readonly OsuScore[] | null): void {
    this.answers.set(requestKey(mods), scores);
    this.changed();
  }

  /**
   * Loads what the boards `queries` name that is not known yet: the requests the others already
   * made, or are making, are not made again. Resolves when every one has an answer (a request
   * that fails is a failed answer, which a board then lists as incomplete).
   */
  ensure(queries: readonly Readonly<BoardQuery>[]): Promise<void> {
    const wanted = new Map<string, string[]>();
    for (const query of queries) {
      for (const mods of this.requestsOf(query)) wanted.set(requestKey(mods), mods);
    }
    const waits: Promise<void>[] = [];
    for (const [key, mods] of wanted) {
      if (this.answers.has(key)) continue;
      let loading = this.pending.get(key);
      if (loading === undefined) {
        loading = this.load(key, mods);
        this.pending.set(key, loading);
      }
      waits.push(loading);
    }
    return Promise.all(waits).then(() => this.warnOfFailures(queries));
  }

  /** The boards of `queries` that list less than they should are told on the console, once each. */
  private warnOfFailures(queries: readonly Readonly<BoardQuery>[]): void {
    for (const query of queries) {
      const key = boardQueryKey(query);
      if (this.warned.has(key) || !this.incomplete(query)) continue;
      this.warned.add(key);
      const requests = this.requestsOf(query);
      const failed = requests.filter((mods) => !this.answers.has(requestKey(mods))).length;
      console.warn(
        `The leaderboard is incomplete: ${failed} of ${requests.length} requests failed.`,
      );
    }
  }

  private async load(key: string, mods: string[]): Promise<void> {
    const { ask, beatmap } = this;
    let scores: readonly OsuScore[] | null = null;
    if (ask !== null && beatmap !== null) {
      const request = { beatmapId: beatmap.beatmapId, mods, limit: LEADERBOARD_REQUEST_SIZE };
      // What the API client kept first: it answers at once, whatever the limit has left.
      scores = (await ask('osuApi.cachedLeaderboard', request))?.scores ?? null;
      scores ??= (await ask('osuApi.leaderboard', request))?.scores ?? null;
    }
    this.pending.delete(key);
    // A failed request is not kept as an answer: the next ask for the board tries it again (the
    // API client limits how fast), and until then the board lists less than it should.
    if (scores === null) this.changed();
    else this.record(mods, scores);
  }

  /** The scores the board `query` names is made of: merged from its requests; null when none answered. */
  merged(query: Readonly<BoardQuery>): LoadedBoard | null {
    const stored = this.seeded.get(boardId(query));
    if (stored !== undefined) return stored;
    const requests = this.requestsOf(query);
    if (requests.length === 0) {
      // A custom filter without a combination lists nothing; a difficulty without a leaderboard has none.
      const listsNothing = this.beatmap !== null && hasLeaderboard(this.beatmap.status);
      return listsNothing ? { scores: [], incomplete: false, limits: [] } : null;
    }
    const answered = requests.flatMap((mods) => {
      const answer = this.answers.get(requestKey(mods));
      return answer === null || answer === undefined ? [] : [answer];
    });
    const incomplete = answered.length < requests.length;
    if (query.mods.mode === 'global') {
      const scores = answered[0] ?? null;
      return scores === null
        ? null
        : { scores: [...scores], incomplete: false, limits: fullBoardLimits([scores]) };
    }
    // Every request of a filtered board failed: it has no scores, and it lists less than it should.
    if (answered.length === 0) return { scores: null, incomplete: true, limits: [] };
    const merged = mergeLeaderboards(answered, query.order, this.client, query.mods);
    return { scores: merged.scores, incomplete, limits: merged.limits };
  }

  /** Whether some requests of the board `query` names failed, so that it lists less than it should. */
  incomplete(query: Readonly<BoardQuery>): boolean {
    return this.merged(query)?.incomplete ?? false;
  }

  /**
   * The board the query names, ranked for the play: the same object for the same settings while
   * the answers are the same; null without a leaderboard.
   */
  boardFor(query: Readonly<BoardQuery>): LeaderboardSource | null {
    // Boards of the same scores with other rows are other boards.
    const key = boardViewKey(query);
    if (this.boards.has(key)) return this.boards.get(key)!;
    const loaded = this.play === null ? null : this.merged(query);
    const board =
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
          );
    // Every edit of a clip's rows makes another board of the same scores: the oldest are let go.
    if (this.boards.size >= MAX_BOARDS) this.boards.clear();
    this.boards.set(key, board);
    return board;
  }

  /** Every score of every board made so far, for the pictures of their players. */
  knownScores(queries: readonly Readonly<BoardQuery>[]): OsuScore[] {
    return queries.flatMap((query) => this.merged(query)?.scores ?? []);
  }

  /**
   * The boards of `queries` as an export job keeps them: each filter once (and, for a filtered
   * one, each order), with the scores merged from the answers.
   */
  exported(queries: readonly Readonly<BoardQuery>[]): ExportBoard[] {
    const boards = new Map<string, ExportBoard>();
    for (const query of queries) {
      const { filter, order } = exportBoardKey(query);
      const key = `${filter}|${String(order)}`;
      if (boards.has(key)) continue;
      const loaded = this.merged(query) ?? { scores: null, incomplete: false, limits: [] };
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

  /** Makes the boards a job kept the ones this pool answers with (the export asks the website nothing). */
  seed(boards: readonly ExportBoard[]): void {
    this.seeded.clear();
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
