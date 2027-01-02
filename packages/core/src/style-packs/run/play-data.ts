/**
 * What a style pack can know of the play's past: when each event happened, and how the numbers
 * it smooths with `transition()` changed. The whole play is run once in advance, so a frame
 * looks its past up by time (`lastEvent`, `transitioned`): the answer depends on the time alone,
 * however the playback got there, and an export draws what the preview shows.
 *
 * Times are beatmap ms; durations the pack writes (animations, `transition`, `since`) are real
 * ms, which is the beatmap's divided by the clock rate (DT plays 1.5 beatmap ms per real ms).
 */

import { failTime, sliderBreaksUntilFail } from '../../game/combo-breaks.ts';
import type { GameEvent } from '../../game/types.ts';
import type { KeyRecord } from '../../hud/key-record.ts';
import type { PlayRecord } from '../../hud/play-record.ts';
import type { ValueEntry } from '../../hud/value-record.ts';
import { lastIndexAtOrBefore, partitionPoint } from '../../math.ts';
import { boardViewKey } from '../../widgets/board-query.ts';
import { DEFAULT_BOARD_QUERY } from '../../widgets/board-query.ts';
import type { BoardQuery } from '../../widgets/board-query.ts';
import type { PlayerOverrides } from '../../styles/player-overrides.ts';
import type { WidgetSources } from '../../widgets/widget-data.ts';
import { STANDARDISED_SCORE_TRACK } from '../sided-names.ts';
import type { PackBeatmap } from './beatmap-facts.ts';
import type { Easing } from './easing.ts';
import type { PlaceTimeline } from './follow-places.ts';
import type { Item } from './values.ts';

/** One time an event happened. */
export interface PackEvent {
  /** Beatmap ms. */
  readonly time: number;
  /** What the event carries (`event.lost` of a combo break). */
  readonly data: Item;
  /** Ms of `time` per real ms from the event on; absent: the play's own (`clockRate`). */
  readonly rate?: number;
}

/** A number over time: it is `initial` until the first entry, then each entry's value in turn. */
export interface ValueTrack {
  readonly initial: number;
  readonly times: readonly number[];
  readonly values: readonly number[];
}

const NO_DATA: Item = Object.freeze({});

/**
 * How a list value changed over the play: the list is `states[i]` from `times[i]` (beatmap ms,
 * ascending) until the next time. A `repeat` that moves its items works out from it where each
 * item was and where it went, and when (see `moves.ts`).
 */
export interface ListHistory {
  readonly times: readonly number[];
  readonly states: readonly (readonly Item[])[];
}

/**
 * Gives the history of a list value for the board the asking element ranks the play among, with
 * the player values that element shows in place of the data's (the rows of the player are named
 * as the element names them); null while what it is made from is not known yet.
 */
export type ListHistorySource = (
  board: Readonly<BoardQuery>,
  player?: Readonly<PlayerOverrides>,
) => ListHistory | null;

/**
 * Gives when the play's row of the leaderboard changed its place over the play (what a
 * leaderboard that follows the play is drawn from), from the widgets' `sources` of the frame
 * that asks: the places and the rows the frame lists must come from the same leaderboard. Null
 * without sources, or while the website's answers are not known yet.
 */
export type PlaceSource = (
  sources: Readonly<WidgetSources> | null,
  board: Readonly<BoardQuery>,
) => PlaceTimeline | null;

/**
 * How far behind its track the number is at `time` when `transition()` smooths it: every change
 * of the track is spread over `windowMs` (beatmap ms) with `easing`, so the lag is the part of
 * each recent change that has not happened yet. A step glides to its new value (the lag runs
 * from the whole step to 0), a steady drift passes through nearly as it is, and the lag is 0
 * once `windowMs` has passed since the last change.
 */
export function transitionLag(
  track: ValueTrack,
  time: number,
  windowMs: number,
  easing: Easing,
): number {
  if (!(windowMs > 0)) return 0;
  let lag = 0;
  for (
    let i = lastIndexAtOrBefore(track.times, time);
    i >= 0 && time - track.times[i]! < windowMs;
    i--
  ) {
    const before = i === 0 ? track.initial : track.values[i - 1]!;
    lag += (track.values[i]! - before) * (1 - easing((time - track.times[i]!) / windowMs));
  }
  return lag;
}

/** Gives the track of a number; null while what it is made from (the pp) is not known yet. */
export type TrackSource = () => ValueTrack | null;

/**
 * What `since` adds for a result, whose glides are all over (`until` infinite): longer than any
 * animation, and finite, so that which of two events came last still shows.
 */
const ENDED = 1e9;

export class PackPlayData {
  /** Beatmap ms per real ms. */
  readonly clockRate: number;
  readonly #events: ReadonlyMap<string, readonly PackEvent[]>;
  readonly #tracks: ReadonlyMap<string, ValueTrack>;
  readonly #trackSources: ReadonlyMap<string, TrackSource>;
  /** When the play failed (beatmap ms); null when it did not. */
  readonly failTime: number | null;
  /** When the play failed and stopped; null when it did not stop, as a play that goes on failed. */
  readonly stoppedTime: number | null;
  readonly #lists: ReadonlyMap<string, ListHistorySource>;
  readonly #places: PlaceSource | null;
  /** The widgets' sources the play is seen through (`through`); what `places` is made from. */
  readonly #sources: Readonly<WidgetSources> | null;
  /** The board the play is seen through: the asking element's own. */
  readonly #board: Readonly<BoardQuery>;
  /** The player values the asking element shows in place of the data's, if it has its own. */
  readonly #player: Readonly<PlayerOverrides> | undefined;
  /** The last `through` view: a frame asks for the same one again and again. */
  #view: PackPlayData | null = null;

  constructor(
    clockRate: number,
    events: ReadonlyMap<string, readonly PackEvent[]>,
    tracks: ReadonlyMap<string, ValueTrack>,
    failTime: number | null,
    lists: ReadonlyMap<string, ListHistorySource> = new Map(),
    trackSources: ReadonlyMap<string, TrackSource> = new Map(),
    places: PlaceSource | null = null,
    sources: Readonly<WidgetSources> | null = null,
    board: Readonly<BoardQuery> = DEFAULT_BOARD_QUERY,
    player?: Readonly<PlayerOverrides>,
    stoppedTime: number | null = null,
  ) {
    this.clockRate = clockRate > 0 ? clockRate : 1;
    this.#events = events;
    this.#tracks = tracks;
    this.failTime = failTime;
    this.stoppedTime = stoppedTime;
    this.#lists = lists;
    this.#trackSources = trackSources;
    this.#places = places;
    this.#sources = sources;
    this.#board = board;
    this.#player = player;
  }

  /**
   * This play as a frame whose widgets' `sources` are those sees it, for an element that ranks
   * the play among the board `board` names: the places of the play's row are those of that frame's
   * leaderboard, so a frame drawn from sources that were replaced since (another filter) still
   * lists names and places of the same leaderboard. `player` is what the element shows of the
   * player in place of the data's.
   */
  through(
    sources: Readonly<WidgetSources> | null,
    board: Readonly<BoardQuery> = DEFAULT_BOARD_QUERY,
    player?: Readonly<PlayerOverrides>,
  ): PackPlayData {
    if (
      sources === this.#sources &&
      boardViewKey(board) === boardViewKey(this.#board) &&
      player === this.#player
    ) {
      return this;
    }
    let view = this.#view;
    if (
      view === null ||
      view.#sources !== sources ||
      view.#player !== player ||
      boardViewKey(view.#board) !== boardViewKey(board)
    ) {
      view = new PackPlayData(
        this.clockRate,
        this.#events,
        this.#tracks,
        this.failTime,
        this.#lists,
        this.#trackSources,
        this.#places,
        sources,
        board,
        player,
        this.stoppedTime,
      );
      this.#view = view;
    }
    return view;
  }

  /** The track of number `name`: one of the record's, else one made when its data is known. */
  #track(name: string): ValueTrack | null {
    return this.#tracks.get(name) ?? this.#trackSources.get(name)?.() ?? null;
  }

  /**
   * How the list value `name` changed over the play; null for a list without a record, or while
   * what it is made from (the website's answers) is not known yet.
   */
  listHistory(name: string): ListHistory | null {
    return this.#lists.get(name)?.(this.#board, this.#player) ?? null;
  }

  /**
   * When the play's row of the leaderboard changed its place, in the leaderboard of the sources
   * the play is seen through (`through`); null without a record of it or sources, or while what
   * it is made from (the website's answers) is not known yet.
   */
  places(): PlaceTimeline | null {
    return this.#places?.(this.#sources, this.#board) ?? null;
  }

  /** The latest happening of event `name` at or before `time`; null when there is none. */
  lastEvent(name: string, time: number): PackEvent | null {
    const list = this.#events.get(name);
    if (list === undefined || list.length === 0) return null;
    return list[partitionPoint(list.length, (index) => list[index]!.time <= time) - 1] ?? null;
  }

  /** Real ms from `event` to `time`. */
  elapsed(event: Readonly<PackEvent>, time: number): number {
    return (time - event.time) / (event.rate ?? this.clockRate);
  }

  /**
   * Real ms since event `name` last happened at or before `time`, counted to `until` (past the
   * end of the play, the time its glides are at); null when it has not.
   */
  since(name: string, time: number, until = time): number | null {
    const event = this.lastEvent(name, time);
    if (event === null) return null;
    return Number.isFinite(until) ? this.elapsed(event, until) : this.elapsed(event, time) + ENDED;
  }

  /** The number `name` has at `time`; null for a number without a history. */
  valueAt(name: string, time: number): number | null {
    const track = this.#track(name);
    if (track === null) return null;
    const last = lastIndexAtOrBefore(track.times, time);
    return last < 0 ? track.initial : track.values[last]!;
  }

  /**
   * How far behind its value `name` is at `time` when smoothed over `durationMs` real ms (see
   * `transitionLag`); 0 for a number without a history.
   */
  lag(name: string, time: number, durationMs: number, easing: Easing): number {
    const track = this.#track(name);
    return track === null ? 0 : transitionLag(track, time, durationMs * this.clockRate, easing);
  }
}

/** The play's tracks and events as they are named in the format (see the value catalogue). */
export interface PackPlayInput {
  readonly record: PlayRecord;
  readonly keys: KeyRecord;
  /** The beatmap's breaks (`break.start` and `break.end` happen at their ends). */
  readonly beatmap: PackBeatmap;
  /** Every event of the play, in the order the engine reported them. */
  readonly events: readonly GameEvent[];
  /** How the lists that may move their items changed over the play (see `MOVE_LISTS`), by name. */
  readonly lists?: Readonly<Record<string, ListHistorySource>>;
  /**
   * The numbers whose history is not in the record, by name: the pp, which the helper computes
   * after the play is loaded (see `performanceTrackSources`).
   */
  readonly tracks?: Readonly<Record<string, TrackSource>>;
  /** The play's score out of a million (`lazyStandardisedScores`), for a comparison. */
  readonly standardisedScores?: () => readonly ValueEntry[];
  /** When the play's row of the leaderboard changed its place (see `leaderboardPlaceSource`). */
  readonly places?: PlaceSource;
}

function trackOf(entries: readonly ValueEntry[], initial: number): ValueTrack {
  return {
    initial,
    times: entries.map((entry) => entry.time),
    values: entries.map((entry) => entry.value),
  };
}

/** The track of `entries`, a number from 0, made when first asked for. */
function lazyTrack(entries: () => readonly ValueEntry[]): TrackSource {
  let track: ValueTrack | null = null;
  return () => (track ??= trackOf(entries(), 0));
}

/** The highest value so far at each entry. */
function runningMaxima(entries: readonly ValueEntry[]): ValueEntry[] {
  let highest = 0;
  return entries.map((entry) => {
    highest = Math.max(highest, entry.value);
    return { time: entry.time, value: highest };
  });
}

function byTime(a: PackEvent, b: PackEvent): number {
  return a.time - b.time;
}

/**
 * The record up to where the play stopped: during a fail animation the engine goes on missing
 * what falls due (see `failTime`), which the replay does not show.
 */
function recordUntil(record: PlayRecord, time: number): PlayRecord {
  const until = <T extends { readonly time: number }>(entries: readonly T[]): T[] =>
    entries.filter((entry) => entry.time <= time);
  return {
    ...record,
    hits: until(record.hits),
    counts: until(record.counts),
    combos: until(record.combos),
    scores: until(record.scores),
    health: until(record.health),
    accuracy: until(record.accuracy),
  };
}

/** Builds what a pack can know of the play: its events and the tracks of its numbers. */
export function buildPackPlayData(input: PackPlayInput): PackPlayData {
  const {
    keys,
    beatmap,
    events: gameEvents,
    lists = {},
    tracks: sources = {},
    places = null,
    standardisedScores,
  } = input;
  const stoppedTime = failTime(gameEvents);
  const record = recordUntil(input.record, stoppedTime ?? Number.POSITIVE_INFINITY);
  const events = new Map<string, PackEvent[]>();
  const add = (name: string, time: number, data: Item = NO_DATA): void => {
    const list = events.get(name) ?? [];
    list.push({ time, data });
    events.set(name, list);
  };
  for (const hit of record.hits) add('hit', hit.time, { result: hit.result, offset: hit.offset });
  let misses = 0;
  for (const entry of record.counts) {
    if (entry.counts.countMiss <= misses) continue;
    misses = entry.counts.countMiss;
    add('miss', entry.time);
    add('hit', entry.time, { result: 0, offset: null });
  }
  let combo = 0;
  for (const entry of record.combos) {
    if (entry.value > combo) add('combo.increase', entry.time, { value: entry.value });
    else if (entry.value < combo) add('combo.break', entry.time, { lost: combo });
    combo = entry.value;
  }
  keys.presses.forEach((presses, index) => {
    for (const press of presses) {
      const key = index + 1;
      add('key.down', press.down, { key });
      add(`k${key}.down`, press.down);
      if (!Number.isFinite(press.up)) continue;
      add('key.up', press.up, { key });
      add(`k${key}.up`, press.up);
    }
  });
  const failure = gameEvents.find(
    (event) => event.type === 'failed' || event.type === 'markedFailed',
  );
  if (failure !== undefined) add('fail', failure.time);
  for (const period of beatmap.breaks) {
    add('break.start', period.startTime);
    add('break.end', period.endTime);
  }
  // The time line's markers stop at the fail, and so does this count (see `failTime`).
  const sliderBreaks = sliderBreaksUntilFail(gameEvents);
  for (const info of sliderBreaks) add('sliderBreak', info.time);
  for (const list of events.values()) list.sort(byTime);

  const tracks = new Map<string, ValueTrack>([
    ['hp', trackOf(record.health, record.initialHealth)],
    ['combo', trackOf(record.combos, 0)],
    ['score', trackOf(record.scores, 0)],
    ['accuracy', trackOf(record.accuracy, record.initialAccuracy)],
    ['combo.max', trackOf(runningMaxima(record.combos), 0)],
  ]);
  keys.presses.forEach((presses, index) => {
    tracks.set(
      `k${index + 1}.count`,
      trackOf(
        presses.map((press) => ({ time: press.down, value: press.count })),
        0,
      ),
    );
  });
  tracks.set(
    'count.sliderBreak',
    trackOf(
      sliderBreaks
        .map((info) => info.time)
        .sort((a, b) => a - b)
        .map((time, index) => ({ time, value: index + 1 })),
      0,
    ),
  );
  const counts: readonly [string, (counts: PlayRecord['counts'][number]['counts']) => number][] = [
    ['count.great', (c) => c.count300],
    ['count.ok', (c) => c.count100],
    ['count.meh', (c) => c.count50],
    ['count.miss', (c) => c.countMiss],
  ];
  for (const [name, pick] of counts) {
    tracks.set(
      name,
      trackOf(
        record.counts.map((entry) => ({ time: entry.time, value: pick(entry.counts) })),
        0,
      ),
    );
  }
  const trackSources = new Map(Object.entries(sources));
  if (standardisedScores !== undefined) {
    trackSources.set(STANDARDISED_SCORE_TRACK, lazyTrack(standardisedScores));
  }
  return new PackPlayData(
    record.clockRate,
    events,
    tracks,
    failure?.time ?? null,
    new Map(Object.entries(lists)),
    trackSources,
    places,
    null,
    DEFAULT_BOARD_QUERY,
    undefined,
    stoppedTime,
  );
}

/** The history of a play, built when a pack first needs it (most packs never do). */
export class LazyPackPlay {
  readonly #build: () => PackPlayData;
  #value: PackPlayData | null = null;

  constructor(build: () => PackPlayData) {
    this.#build = build;
  }

  get(): PackPlayData {
    this.#value ??= this.#build();
    return this.#value;
  }
}
