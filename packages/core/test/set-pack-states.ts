/**
 * The states a pack of a set of styles is looked at in, for the frame snapshots and the coverage
 * checks: a play in the middle, a low health, just after a combo break, on a beat of kiai, with
 * no osu! API, with no pp calculation, with the hit error panel off, at both ends of the strain
 * graph and with a full leaderboard. Every value is made up
 * (names, ranks and numbers belong to no one). Every set of `SETS` is checked in the same states:
 * a set added there needs nothing more here.
 */
import { extremeFor } from '../../../test-support/extreme-data.ts';
import { HEALTH_AVATAR } from '../src/style-packs/builtin/health-avatar.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { SETS, SET_MANIFESTS, setManifests } from '../src/style-packs/builtin/sets/index.ts';
import { THUMBNAIL_MANIFESTS } from '../src/style-packs/builtin/thumbnails/index.ts';
import type { SetTokens } from '../src/style-packs/builtin/sets/token-types.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { PackPlayData } from '../src/style-packs/run/play-data.ts';
import { PlaceTimeline } from '../src/style-packs/run/follow-places.ts';
import type { PackEvent, ValueTrack } from '../src/style-packs/run/play-data.ts';
import { modIconRef } from '../src/style-packs/run/mod-icon-items.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { CLASSIC_THEME, DIRECTOR_THEME } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { themeValues } from './builtin-pack-fixtures.ts';
import { frameOf } from './style-pack-run-fixtures.ts';

/** The sets that are checked, all of `SETS`: their tokens and the theme they come with. */
export const CHECKED_SETS: readonly { tokens: SetTokens; theme: Readonly<ComponentTheme> }[] =
  SETS.map((tokens) => ({ tokens, theme: tokens.theme }));

const colour = (hex: string): Value => colourOfHex(hex);

/** The leaderboard: eight made-up players (twelve with `count`), the play being shown fourth. */
function board(count = 8): Item[] {
  const names = [
    'Alder',
    'Birch',
    'Cedar',
    'Player',
    'Elm',
    'Fir',
    'Gorse',
    'Hazel',
    'Ivy',
    'Juniper',
    'Larch',
    'Maple',
  ].slice(0, count);
  return names.map((name, index) => ({
    rank: index + 1,
    'rank.text': String(index + 1),
    name,
    avatar: null,
    pp: 702 - index * 21,
    score: 9_124_770 - index * 610_000,
    'score.total': 9_124_770 - index * 610_000,
    accuracy: 0.99 - index * 0.004,
    'combo.max': 1548 - index * 37,
    'count.miss': index % 3 === 0 ? 1 : 0,
    mods: ['HD', 'HDHR', 'HD', 'HDDT', 'DT', '', 'HR', 'HDDTHR'][index % 8]!,
    grade: index < 3 ? 'S' : 'A',
    'grade.colour': colour(index < 3 ? '#f1c94a' : '#6fdc8c'),
    'accuracy.text': (99 - index * 0.4).toFixed(2),
    live: index === 3,
  }));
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

/** The strain graph: sixty sections rising and falling. */
function strains(): Item[] {
  return Array.from({ length: 60 }, (_, index) => {
    const total = 0.4 + 0.5 * Math.abs(Math.sin(index / 6));
    return {
      x: (index + 0.5) / 60,
      aim: 0.3 + 0.25 * Math.sin(index / 5) + (index > 42 && index < 52 ? 0.25 : 0),
      speed: 0.15 + 0.1 * Math.cos(index / 4),
      reading: 0.2 + 0.12 * Math.sin(index / 7 + 1),
      total,
      // Reading is a part of the total, a quarter to a third of it.
      readingPart: total * (0.3 + 0.05 * Math.sin(index / 3)),
    };
  });
}

/** The key presses of the last seconds: a few on each key, the second key held at the end. */
function presses(now: number): Item[] {
  const list: Item[] = [];
  for (let index = 0; index < 12; index++) {
    const start = now - 4000 + index * 300;
    const end = index === 11 ? now : start + 120;
    list.push({ key: (index % 2) + 1, start, end, beatmapStart: start, beatmapEnd: end });
  }
  return list;
}

const TIME = 10_000;

/** The values of a play in the middle, all of them present. */
function middle(): Record<string, Value> {
  return {
    hp: 0.72,
    time: TIME,
    beatmapTime: TIME,
    rate: 1,
    client: 'stable',
    'progress.total': 245_000,
    'progress.elapsed': TIME,
    progress: 0.46,
    stars: 9.61,
    'stars.text': '9.61',
    'stars.colour': colour('#4aa3df'),
    'beatmap.bpm': 285,
    'beat.bpm': 285,
    'beat.length': 210.5,
    'beat.phase': 0.4,
    'beat.index': 12,
    kiai: false,
    score: 6_369_594,
    accuracy: 0.9842,
    'accuracy.text': '98.42',
    grade: 'S',
    'grade.colour': colour('#6fdc8c'),
    combo: 412,
    'combo.max': 520,
    pp: 515.4,
    'pp.fcNow': 1477.2,
    'pp.ss': 1500,
    'count.great': 300,
    'count.ok': 14,
    'count.meh': 2,
    'count.miss': 1,
    'count.sliderBreak': 1,
    'hitError.unstableRate': 137.72,
    'hitError.average': 3.4,
    'hitError.marks': [-60, -25, -5, 0, 12, 33, 70, 95].map((offset, index) => ({
      offset,
      result: Math.abs(offset) < 40 ? 300 : 100,
      fade: index / 10,
    })),
    'hitWindow.great': 40,
    'hitWindow.ok': 80,
    'hitWindow.meh': 120,
    'player.name': 'Player',
    'player.avatar': null,
    'player.country': 'XX',
    'player.countryRank': 3,
    'player.globalRank': 12,
    'play.modList': [{ acronym: 'HD' }, { acronym: 'DT' }],
    'play.mods': 'HDDT',
    'keys.presses': presses(TIME),
    'k1.pressed': false,
    'k2.pressed': true,
    'k1.count': 760,
    'k2.count': 724,
    'k1.bpm': 180,
    'k2.bpm': 90,
    'k1.label': 'K1',
    'k2.label': 'K2',
    strains: strains(),
    'strains.position': 0.46,
    'strains.readingPeak': 0.8,
    'leaderboard.rows': board(),
    'leaderboard.order': 'score',
    'leaderboard.liveRank': 4,
    'leaderboard.filter': '',
  };
}

export interface PackState {
  readonly name: string;
  /** The element types the state is for; every pack when left out. */
  readonly only?: readonly string[];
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

/** The states of the checks, in the order the snapshots list them. */
export const PACK_STATES: readonly PackState[] = [
  { name: 'normal' },
  { name: 'low-health', values: { hp: 0.2 } },
  {
    name: 'after-break',
    time: TIME + 100,
    values: { combo: 0, 'count.miss': 2, 'k1.pressed': false },
    events: {
      miss: [{ time: TIME, data: {} }],
      'combo.break': [{ time: TIME, data: { lost: 412 } }],
    },
  },
  { name: 'kiai-beat', values: { kiai: true, 'beat.phase': 0, 'beat.index': 24 } },
  {
    name: 'no-api',
    values: {
      'player.avatar': NOTHING,
      'player.country': NOTHING,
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
      'pp.fcNow': NOTHING,
      'pp.ss': NOTHING,
      stars: NOTHING,
      'stars.text': NOTHING,
      'stars.colour': NOTHING,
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
        mods: ['HDHRDT', 'HDDTHR', 'EZHTNF', 'HDDTFL', 'HD', 'HDHR', 'DT', 'FLSO'][index]!,
      })),
    },
  },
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
 * `state` with the number settings kept within the range `manifest` declares for them. A state
 * asks for the most rows a leaderboard can have; a style that can have fewer is given its most
 * (the settings of a style are never outside its range in the application).
 */
export function withinRange(manifest: StylePackManifest, state: PackState): PackState {
  if (state.params === undefined) return state;
  const params = Object.fromEntries(
    Object.entries(state.params).map(([key, value]) => {
      const param = (manifest.params ?? []).find((entry) => entry.key === key);
      return [
        key,
        param?.kind === 'number' && typeof value === 'number'
          ? Math.min(param.max, Math.max(param.min, value))
          : value,
      ];
    }),
  );
  return { ...state, params };
}

/** What a pack's parameters are, from their defaults and the state's settings. */
function paramsOf(
  manifest: StylePackManifest,
  theme: Readonly<ComponentTheme>,
  state: PackState,
): Record<string, Value> {
  const roles: Record<string, string> = {
    accent: theme.accent,
    text: theme.colours.text,
    muted: theme.colours.muted,
    surface: theme.colours.surface,
  };
  const params: Record<string, Value> = {};
  for (const param of manifest.params ?? []) {
    if (param.kind === 'colour')
      params[param.key] = colourOfHex(roles[param.default] ?? param.default);
    // The states draw the first rows of a leaderboard unless one asks to follow the play.
    else if (param.key === 'listMode') params[param.key] = 'top';
    else params[param.key] = param.default as Value;
  }
  return { ...params, ...state.params };
}

/** The places of the play's row `state` gives a leaderboard that follows (none: a still picture). */
function placesOf(state: PackState): (() => PlaceTimeline | null) | null {
  if (state.places === undefined) return null;
  if (typeof state.places === 'function') return state.places;
  const timeline = new PlaceTimeline(
    state.places.map(([time, place, known = true]) => ({ time, place, known })),
  );
  return () => timeline;
}

/**
 * Whether `state` is one of a pack: the pack is of a type the state is for, and the settings it
 * makes are all parameters of the pack.
 */
export function appliesTo(manifest: StylePackManifest, state: PackState): boolean {
  if (state.only !== undefined && !state.only.includes(manifest.type)) return false;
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
  return {
    values: { ...middle(), ...state.values, time, beatmapTime: time },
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

/** The frame of `manifest` in `state`, at a time of the state's or the middle of the play. */
export function frameIn(
  manifest: StylePackManifest,
  state: PackState,
  theme: Readonly<ComponentTheme>,
  time: number = state.time ?? TIME,
  events: Record<string, PackEvent[]> = state.events ?? {},
): FrameNode[] {
  const values = { ...middle(), ...state.values, time, beatmapTime: time };
  return frameOf(manifest, {
    values,
    params: paramsOf(manifest, theme, state),
    theme: themeValues(theme),
    time,
    ...(state.measurer === undefined ? {} : { measurer: state.measurer }),
    ...(state.box === undefined ? {} : { box: state.box }),
    play: new PackPlayData(
      1,
      new Map(Object.entries(events)),
      new Map(Object.entries(state.tracks ?? {})),
      null,
      new Map(),
      new Map(),
      placesOf(state),
    ),
  });
}

/** A pack that is checked: its manifest and the theme it is drawn in. */
export interface CheckedPack {
  readonly manifest: StylePackManifest;
  readonly theme: Readonly<ComponentTheme>;
}

/** The packs of every checked set, with the standalone pack that comes with them. */
export function checkedPacks(): CheckedPack[] {
  const packs: CheckedPack[] = CHECKED_SETS.flatMap(({ tokens, theme }) =>
    setManifests(tokens).map((manifest) => ({ manifest, theme })),
  );
  return [{ manifest: HEALTH_AVATAR, theme: CLASSIC_THEME }, ...packs];
}

/** Whether a pack's text is spaced by the theme: it reads `theme.letterSpacing`. */
export function readsThemeSpacing(manifest: StylePackManifest): boolean {
  return JSON.stringify(manifest).includes('theme.letterSpacing');
}

/**
 * The standalone built-in styles (the ones that are not a card, a thumbnail or a pack of a set)
 * that read the theme's letter spacing, found by the name they read, so that a style added later
 * is looked at without being listed. Each is in the theme its built-in layout preset draws it
 * with: the pp of Stable+ in the classic theme, every other in the Showcase's.
 */
export function spacedStandalonePacks(): CheckedPack[] {
  const owned = new Set(
    [...SET_MANIFESTS, ...CARD_MANIFESTS, ...THUMBNAIL_MANIFESTS].map((manifest) => manifest.id),
  );
  return BUILTIN_PACKS.map((pack) => pack.manifest)
    .filter((manifest) => !owned.has(manifest.id) && readsThemeSpacing(manifest))
    .map((manifest) => ({
      manifest,
      theme: manifest.id === 'builtin:pp.plain' ? CLASSIC_THEME : DIRECTOR_THEME,
    }));
}
