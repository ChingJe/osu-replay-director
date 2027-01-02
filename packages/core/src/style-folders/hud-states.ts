/**
 * The states a pack of a set of styles is looked at in, for the frame snapshots and the coverage
 * checks: a play in the middle, a low health, just after a combo break, on a beat of kiai, with
 * no osu! API, with no pp calculation, with the hit error panel off, at both ends of the strain
 * graph and with a full leaderboard. Every value is made up
 * (names, ranks and numbers belong to no one). Every set of `SETS` is checked in the same states:
 * a set added there needs nothing more here.
 */
import { countryValues } from '../style-packs/run/flags.ts';
import { cursorAt } from '../edit/cursor-path.ts';
import type { CursorPath } from '../edit/cursor-path.ts';
import { modIconRef } from '../style-packs/run/mod-icon-items.ts';
import { compilePack } from '../style-packs/run/program.ts';
import { colourOfHex } from '../style-packs/run/values.ts';
import type { Item, Value } from '../style-packs/run/values.ts';
import type { PackEvent, ValueTrack } from '../style-packs/run/play-data.ts';
import type { PlaceTimeline } from '../style-packs/run/follow-places.ts';
import type { TextMeasurer } from '../style-packs/run/text-measure.ts';
import type { StylePackManifest } from '../style-packs/types.ts';
import { AFTER_BREAK, TIME, board, middle } from '../style-packs/sample-play.ts';
import { extremeFor } from './extreme-data.ts';
import { isForTwoPlays } from '../styles/style-shape.ts';

export { TIME, middle };

const colour = (hex: string): Value => colourOfHex(hex);

/** A cursor path as plain lists (`CursorPath`), which a request carries to a page. */
export interface PreviewCursorPath {
  readonly times: readonly number[];
  readonly xs: readonly number[];
  readonly ys: readonly number[];
}

const CIRCLE_FROM = TIME - 3000;
const STOP_FROM = TIME - 1800;
const SHAKE_FROM = TIME - 600;

/** The made-up cursor of the previews: a circle, a stop, then fast back and forth up to `TIME`. */
function previewCursor(): PreviewCursorPath {
  const times: number[] = [];
  const xs: number[] = [];
  const ys: number[] = [];
  const at = (time: number, x: number, y: number) => {
    times.push(time);
    xs.push(x);
    ys.push(y);
  };
  for (let step = 0; step <= 75; step += 1) {
    const turn = (step / 75) * 2 * Math.PI;
    at(
      CIRCLE_FROM + ((STOP_FROM - CIRCLE_FROM) * step) / 75,
      0.45 * Math.cos(turn),
      0.45 * Math.sin(turn),
    );
  }
  for (let step = 0; step <= 20; step += 1) {
    at(SHAKE_FROM + step * 30, step % 2 === 0 ? 0.45 : -0.15, step % 2 === 0 ? 0 : 0.1);
  }
  return { times, xs, ys };
}

export const PREVIEW_CURSOR: PreviewCursorPath = previewCursor();

export function cursorPathFrom(path: PreviewCursorPath): CursorPath {
  return {
    times: Float64Array.from(path.times),
    xs: Float32Array.from(path.xs),
    ys: Float32Array.from(path.ys),
  };
}

const readsOf = new WeakMap<StylePackManifest, { cursor: boolean; failTime: boolean }>();

/** What `manifest` reads that few do; a pack that cannot be compiled reads nothing. */
function reads(manifest: StylePackManifest): { cursor: boolean; failTime: boolean } {
  let known = readsOf.get(manifest);
  if (known === undefined) {
    try {
      const { readsCursor, values } = compilePack(manifest);
      known = { cursor: readsCursor, failTime: values.includes('failed.time') };
    } catch {
      known = { cursor: false, failTime: false };
    }
    readsOf.set(manifest, known);
  }
  return known;
}

/**
 * A leaderboard that follows the play: `count` made-up website scores and the play's row after
 * `place` of them, as `leaderboard.rows` lists them (a place that is not known has no rank, and
 * the scores below it keep the ranks the website gave).
 */
export function longBoard(count: number, place: number, known = true): Item[] {
  const rows: Item[] = [];
  for (let index = 0; index < count; index++) {
    const rank = index >= place && known ? index + 2 : index + 1;
    rows.push({
      rank,
      'rank.text': String(rank),
      name: `Rival ${index + 1}`,
      avatar: null,
      pp: 702 - index * 3,
      score: 9_124_770 - index * 60_000,
      'score.total': 9_124_770 - index * 60_000,
      accuracy: 0.99 - index * 0.0004,
      'combo.max': 1548 - index * 7,
      'count.miss': index % 3 === 0 ? 1 : 0,
      mods: ['HD', 'HDHR', 'HD', 'HDDT', 'DT', '', 'HR', 'HDDTHR'][index % 8]!,
      grade: index < 30 ? 'S' : 'A',
      'grade.colour': colour(index < 30 ? '#f1c94a' : '#6fdc8c'),
      'accuracy.text': (99 - index * 0.04).toFixed(2),
      live: false,
    });
  }
  const livePlace = known ? place + 1 : null;
  rows.splice(place, 0, {
    ...rows[0]!,
    rank: livePlace,
    'rank.text': livePlace === null ? '—' : String(livePlace),
    name: 'Player',
    live: true,
  });
  return rows;
}

/** How many places in a beat a pulse with the beat is looked at. */
const BEAT_STEPS = 20;

/**
 * Where in the beat a pulse with the beat is looked at, in kiai and out of it: the start of the
 * beat, where a pulse is largest, and every twentieth of it after.
 */
export function beatSteps(): { phase: number; kiai: boolean }[] {
  const steps: { phase: number; kiai: boolean }[] = [];
  for (const kiai of [false, true]) {
    for (let step = 0; step < BEAT_STEPS; step++) steps.push({ phase: step / BEAT_STEPS, kiai });
  }
  return steps;
}

export interface PackState {
  readonly name: string;
  /** The element types the state is for; every pack when left out. */
  readonly only?: readonly string[];
  /** Set for a state only a style that tells of two plays can be in. */
  readonly twoPlays?: true;
  /** Values that replace the middle of a play's. */
  readonly values?: Record<string, Value>;
  /** The time of the frame, in ms; the middle of the play when left out. */
  readonly time?: number;
  /** Events that happened before it (beatmap ms). */
  readonly events?: Record<string, PackEvent[]>;
  /** Parameters of the pack set to a value (for the packs that have them). */
  readonly params?: Record<string, Value>;
  /** The history of numbers that glide (`transition()`), by name. */
  readonly tracks?: Record<string, ValueTrack>;
  /** What measures the texts; the fixed-width one of the frame tests when left out. */
  readonly measurer?: TextMeasurer;
  /** The size of the box the pack is drawn in (a pack that fills its box); the pack's own when left out. */
  readonly box?: { readonly width: number; readonly height: number };
  /**
   * When the play's row takes a place on the leaderboard (beatmap ms, how many scores are above it,
   * whether the place is known; the first is at minus infinity), for a leaderboard that follows.
   */
  readonly places?:
    | readonly (readonly [time: number, place: number, known?: boolean])[]
    | (() => PlaceTimeline | null);
  /** Set for the states of the extreme data set: the checks read them, the snapshots leave them out. */
  readonly extreme?: true;
  /** Set for the states of a pack that reads the cursor alone. */
  readonly cursor?: true;
}

const NOTHING = null;

/** A state for each variant of the extreme data set; the boards follow the play where they say. */
function extremeStates(): PackState[] {
  return extremeFor('hud').map((variant) => ({
    name: `extreme-${variant.name}`,
    values: variant.hud,
    ...(variant.elements === undefined ? {} : { only: variant.elements }),
    ...(variant.follow === undefined
      ? {}
      : {
          params: { listMode: 'follow' },
          places: [[Number.NEGATIVE_INFINITY, variant.follow.place, variant.follow.known]] as const,
        }),
    extreme: true,
  }));
}

/** A mod of a skin's: its picture and the shape after trimming. */
function skinMod(acronym: string): Item {
  return { acronym, icon: modIconRef('skin:a', acronym), 'icon.aspect': 22 / 17 };
}

/**
 * The sample board with the mods of its rows as the icons of a skin, and the list of all of them.
 */
function rowModIcons(): Record<string, Value> {
  return boardOfMods([
    [skinMod('HD'), skinMod('DT')],
    ['HD', 'HR', 'DT', 'FL', 'NF', 'SO'].map(skinMod),
    [skinMod('HD'), { acronym: 'CL' }],
    [],
  ]);
}

/** The mods of rows that take more than one line, and the rate of those that have one of their own. */
const ROWS_OF_LINES: readonly (readonly [mods: string, speed?: number])[] = [
  ['HDDTHRFLNFSOSDTD'],
  ['HDDTHRFLNF'],
  ['DT', 1.15],
  ['HDDTHR', 1.15],
  ['HDDTHRFL'],
  ['HDDTHRFLNFSOSDTD', 1.15],
  ['EZHDHTFLNF', 0.6],
  ['HDDTHRFLNFSOSDTDMR'],
];

/** The sample board with rows of many mods and of a speed of their own, as the icons of a skin when `icons`. */
function rowModLines(icons: boolean): Record<string, Value> {
  const lists = ROWS_OF_LINES.map(([mods, speed]) =>
    mods
      .match(/../g)!
      .map((acronym) =>
        icons && !(speed !== undefined && /DT|HT/.test(acronym)) ? skinMod(acronym) : { acronym },
      ),
  );
  return boardOfMods(
    lists,
    ROWS_OF_LINES.map(([, speed]) => speed),
  );
}

/** The sample board with the mods `lists` gives its rows in turn, and the list of all of them. */
function boardOfMods(
  lists: readonly Item[][],
  speeds: readonly (number | undefined)[] = [],
): Record<string, Value> {
  const all: Item[] = [];
  const rows = board().map((row, index): Item => {
    const own = lists[index % lists.length]!;
    const speed = speeds[index % lists.length];
    const start = all.length;
    all.push(...own);
    return {
      ...row,
      mods: own.map((mod) => mod.acronym).join(''),
      modStart: start,
      modEnd: all.length,
      ...(speed === undefined ? {} : { speed }),
      ...(own.some((mod) => mod.icon !== undefined) ? { hasModIcons: true } : {}),
    };
  });
  return { 'leaderboard.rows': rows, 'leaderboard.rowMods': all };
}

/** A play with many mods (as the icons of a skin when `icons`) and a speed of its own. */
function barMods(icons: boolean): Record<string, Value> {
  const acronyms = ['HD', 'DT', 'HR', 'FL', 'NF', 'SO'];
  return {
    'play.modList': icons
      ? [...acronyms.map(skinMod), { acronym: 'CL' }]
      : acronyms.map((acronym) => ({ acronym })),
    'play.mods': acronyms.join(''),
    ...(icons ? { 'play.hasModIcons': true } : {}),
    rate: 1.3,
    'rate.normal': 1.5,
  };
}

const FAILED_AT = 84_000;
const FAILED_VALUES: Record<string, Value> = { failed: true, 'failed.time': FAILED_AT };
/** The elements of one play that say who played and how, as two plays share a frame. */
const OF_A_PLAY = { only: ['playerInfo', 'accuracy', 'score'], twoPlays: true } as const;

/** The states of the checks, in the order the snapshots list them. */
export const PACK_STATES: readonly PackState[] = [
  { name: 'normal' },
  { name: 'cursor-circle', time: CIRCLE_FROM + 400, cursor: true },
  { name: 'cursor-stop', time: SHAKE_FROM - 200, cursor: true },
  { name: 'low-health', values: { hp: 0.2 } },
  { name: 'after-break', ...AFTER_BREAK },
  // No miss and no slider break yet, the combo the highest so far: the middle of the play has a
  // miss, so a style that tells a full combo that is still possible has no other state. The
  // setting stands for the packs that have it (the combo track's), which are the only ones drawn.
  {
    name: 'steady',
    only: ['combo'],
    params: { fcTag: true },
    values: { combo: 520, 'combo.max': 520, 'count.miss': 0, 'count.sliderBreak': 0 },
  },
  { name: 'kiai-beat', values: { kiai: true, 'beat.phase': 0, 'beat.index': 24 } },
  {
    name: 'no-api',
    values: {
      'player.avatar': NOTHING,
      ...countryValues(NOTHING),
      'player.countryRank': NOTHING,
      'player.globalRank': NOTHING,
      'leaderboard.rows': NOTHING,
      'leaderboard.order': NOTHING,
      'leaderboard.liveRank': NOTHING,
    },
  },
  {
    name: 'no-performance',
    values: {
      pp: NOTHING,
      'left.pp': NOTHING,
      'right.pp': NOTHING,
      'pp.fcNow': NOTHING,
      'pp.ss': NOTHING,
      stars: NOTHING,
      'stars.text': NOTHING,
      'stars.colour': NOTHING,
      'beatmap.stars': NOTHING,
      'beatmap.stars.text': NOTHING,
      strains: NOTHING,
      'strains.position': NOTHING,
      'strains.readingPeak': NOTHING,
      'leaderboard.rows': NOTHING,
    },
  },
  { name: 'panel-off', params: { panel: false } },
  // The ends of the strain graph and a board that fills the rows the leaderboard can have.
  { name: 'strain-start', only: ['strainGraph'], values: { 'strains.position': 0 } },
  { name: 'strain-end', only: ['strainGraph'], values: { 'strains.position': 1 } },
  { name: 'reading-off', only: ['strainGraph'], params: { showReading: false } },
  { name: 'reading-tiny', only: ['strainGraph'], values: { 'strains.readingPeak': 0.01 } },
  {
    name: 'crowded',
    only: ['leaderboard'],
    values: { 'leaderboard.rows': board(12) },
    params: { rows: 12 },
  },
  // Rows whose mods are three-mod combinations: written whole, as the part of the mods' plate they fill allows.
  {
    name: 'long-mods',
    only: ['leaderboard'],
    values: {
      'leaderboard.rows': board().map((row, index) => ({
        ...row,
        mods: ['HDHRFL', 'HDDTHR', 'EZHTNF', 'HDDTFL', 'HD', 'HDHR', 'DT', 'FLSO'][index]!,
      })),
    },
  },
  // Rows whose mods are the icons of a skin (a mod the skin has none for is a small badge), some
  // rows with many of them, one row with none.
  {
    name: 'row-mod-icons',
    only: ['leaderboard'],
    values: rowModIcons(),
  },
  // Rows of four mods and more, and of a speed of their own, on lines under each other.
  { name: 'row-mod-lines', only: ['leaderboard'], values: rowModLines(false) },
  { name: 'row-mod-icon-lines', only: ['leaderboard'], values: rowModLines(true) },
  // The information bar with mods: many of them and a speed of its own beside a global rank of
  // seven digits, and the same as the icons of a skin.
  {
    name: 'bar-mods',
    only: ['mapInfo'],
    values: { ...barMods(false), 'player.globalRank': 1_234_567 },
  },
  {
    name: 'bar-mod-icons',
    only: ['mapInfo'],
    values: { ...barMods(true), 'player.globalRank': 1_234_567 },
  },
  { name: 'right-ahead', only: ['comparison'], values: { 'left.pp': 371.2, 'right.pp': 400.4 } },
  { name: 'level', only: ['comparison'], values: { 'left.pp': 400, 'right.pp': 400 } },
  { name: 'far-ahead', only: ['comparison'], values: { 'left.pp': 640, 'right.pp': 12 } },
  { name: 'one-unknown', only: ['comparison'], values: { 'right.pp': NOTHING } },
  // A comparison of scores: widest and unevenly long, level by less than it tells apart, one
  // unknown, and one play failed.
  {
    name: 'score-far-ahead',
    only: ['comparison'],
    values: { 'left.score': 12_040, 'right.score': 1_234_567 },
    params: { compare: 'score' },
  },
  {
    name: 'score-level',
    only: ['comparison'],
    values: { 'left.score': 500_000, 'right.score': 500_999 },
    params: { compare: 'score' },
  },
  {
    name: 'score-one-unknown',
    only: ['comparison'],
    values: { 'right.score': NOTHING },
    params: { compare: 'score' },
  },
  {
    name: 'score-left-failed',
    only: ['comparison'],
    values: { 'left.failed.time': FAILED_AT },
    params: { compare: 'score' },
  },
  // A play that failed: the one an element is of, on either side of the frame, or one of the two a
  // comparison is between.
  { ...OF_A_PLAY, name: 'failed', values: FAILED_VALUES },
  { ...OF_A_PLAY, name: 'failed-right', values: FAILED_VALUES, params: { side: 'right' } },
  { name: 'left-failed', only: ['comparison'], values: { 'left.failed.time': FAILED_AT } },
  { name: 'right-failed', only: ['comparison'], values: { 'right.failed.time': FAILED_AT } },
  // The mods element: a play with one mod, with a speed of its own, with the icons of a skin (the
  // mod without an icon is a badge) and with no mod at all; and the row at each end of its box.
  { name: 'mods-one', only: ['mods'], values: { 'play.modList': [{ acronym: 'HD' }] } },
  {
    name: 'mods-speed',
    only: ['mods'],
    values: {
      'play.modList': [{ acronym: 'HD' }, { acronym: 'DT' }],
      rate: 1.3,
      'rate.normal': 1.5,
    },
  },
  {
    name: 'mods-icons',
    only: ['mods'],
    values: {
      'play.modList': [
        { acronym: 'HD', icon: modIconRef('skin:a', 'HD'), 'icon.aspect': 22 / 17 },
        { acronym: 'CL' },
        { acronym: 'DT', icon: modIconRef('skin:a', 'DT'), 'icon.aspect': 22 / 17 },
      ],
      'play.hasModIcons': true,
      rate: 1.3,
      'rate.normal': 1.5,
    },
  },
  { name: 'mods-none', only: ['mods'], values: { 'play.modList': [] } },
  {
    name: 'mods-left',
    only: ['mods'],
    values: { rate: 1.3, 'rate.normal': 1.5 },
    params: { align: 'left' },
  },
  {
    name: 'mods-center',
    only: ['mods'],
    values: { rate: 1.3, 'rate.normal': 1.5 },
    params: { align: 'center' },
  },
  // A leaderboard that follows the play: at the top of the list, scrolled, in the middle of a swap
  // (the play's row passes a score 150 ms into 300), below the last score the website gave, with
  // a three-digit rank, and over a list shorter than the rows.
  {
    name: 'follow-top',
    only: ['leaderboard'],
    values: { 'leaderboard.rows': longBoard(40, 3) },
    params: { listMode: 'follow' },
  },
  {
    name: 'follow-scrolled',
    only: ['leaderboard'],
    values: { 'leaderboard.rows': longBoard(40, 25) },
    params: { listMode: 'follow' },
    places: [[Number.NEGATIVE_INFINITY, 25]],
  },
  {
    name: 'follow-swap',
    only: ['leaderboard'],
    values: { 'leaderboard.rows': longBoard(40, 25) },
    params: { listMode: 'follow' },
    places: [
      [Number.NEGATIVE_INFINITY, 26],
      [TIME - 150, 25],
    ],
  },
  {
    name: 'follow-unknown',
    only: ['leaderboard'],
    values: { 'leaderboard.rows': longBoard(100, 100, false) },
    params: { listMode: 'follow' },
    places: [[Number.NEGATIVE_INFINITY, 100, false]],
  },
  {
    name: 'follow-last',
    only: ['leaderboard'],
    values: { 'leaderboard.rows': longBoard(100, 100) },
    params: { listMode: 'follow', rows: 12 },
    places: [[Number.NEGATIVE_INFINITY, 100]],
  },
  {
    name: 'follow-short',
    only: ['leaderboard'],
    values: { 'leaderboard.rows': longBoard(3, 3) },
    params: { listMode: 'follow' },
    places: [[Number.NEGATIVE_INFINITY, 3]],
  },
  ...extremeStates(),
];

/**
 * Whether `state` is one of a pack: the pack is of a type the state is for, and the settings it
 * makes are all parameters of the pack.
 */
export function appliesTo(manifest: StylePackManifest, state: PackState): boolean {
  if (state.only !== undefined && !state.only.includes(manifest.type)) return false;
  if (state.twoPlays === true && !isForTwoPlays(manifest) && !reads(manifest).failTime) {
    return false;
  }
  if (state.cursor === true && !reads(manifest).cursor) return false;
  const keys = new Set((manifest.params ?? []).map((param) => param.key));
  return Object.keys(state.params ?? {}).every((key) => keys.has(key));
}

/** What a frame of a pack in `state` is made from, as plain data (for a renderer other than the frame tests'). */
export interface StateInputs {
  readonly values: Record<string, Value>;
  /** The option values the state sets, and the leaderboard's list mode the states draw it in. */
  readonly options: Record<string, string | number | boolean>;
  readonly time: number;
  readonly events: Record<string, PackEvent[]>;
  readonly tracks: Record<string, ValueTrack>;
  readonly places: readonly (readonly [number, number, boolean])[] | null;
  readonly cursor: PreviewCursorPath;
}

/** The parts of `state`'s frame at a time of the state's or the middle of the play, for `manifest`. */
export function stateInputs(
  manifest: StylePackManifest,
  state: PackState,
  time: number = state.time ?? TIME,
): StateInputs {
  if (typeof state.places === 'function') {
    throw new Error(`The places of ${state.name} are a function: it has no plain form.`);
  }
  const options: StateInputs['options'] = {};
  if ((manifest.params ?? []).some((param) => param.key === 'listMode')) options.listMode = 'top';
  for (const [key, value] of Object.entries(state.params ?? {})) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
      options[key] = value;
  }
  const cursor = cursorAt(cursorPathFrom(PREVIEW_CURSOR), time)!;
  return {
    values: {
      ...middle(),
      'cursor.x': cursor.x,
      'cursor.y': cursor.y,
      ...state.values,
      time,
      beatmapTime: time,
    },
    cursor: PREVIEW_CURSOR,
    options,
    time,
    events: state.events ?? {},
    tracks: state.tracks ?? {},
    places:
      state.places === undefined
        ? null
        : state.places.map(([at, place, known = true]) => [at, place, known] as const),
  };
}
