/**
 * The states a style is drawn in when a folder of styles is previewed, as the data a renderer
 * draws from: for an element of the HUD the start of a play, an ordinary moment, just after a combo
 * break, a play with no data from the website or the pp calculation, very long names and very
 * wide numbers; for a card the same at its start, settled, and on the plays of the extreme data
 * set; for a thumbnail the facts of an ordinary play and of odd ones. The cards and the thumbnail
 * are also drawn with a heavy set of mods (beside the big grade on the results card and the
 * thumbnail), and the thumbnail with a long caption beside it. They are picked out of the states
 * the checks of the built-in looks use (`hud-states.ts`, `card-states.ts`,
 * `thumbnail-states.ts`), so the pictures show what those checks look at, and a state added there
 * is available here by name.
 */

import { sceneTimingOf } from '../style-packs/scene-timing.ts';
import type { StylePackManifest } from '../style-packs/types.ts';
import type { Value } from '../style-packs/run/values.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import { statesOf, timeOf } from './card-states.ts';
import type { CardState } from './card-states.ts';
import { PACK_STATES, appliesTo, stateInputs } from './hud-states.ts';
import { emptyBins } from './hit-bins-sample.ts';
import type { PackState } from './hud-states.ts';
import type { LookRequest } from './look-request.ts';
import { thumbnailInputs, thumbnailStates } from './thumbnail-states.ts';

/** One picture to draw: the state it is of, and what draws it. */
export interface PreviewCase {
  /** The name of the state (`ordinary`, `long-names`), which names the picture's file. */
  readonly state: string;
  readonly request: LookRequest;
  /**
   * Whether the state is in the middle of a movement (a leaderboard row passing another, a card
   * that has not finished coming in): the place of a text in it is not judged.
   */
  readonly moving: boolean;
}

/** How long a leaderboard row takes to pass another, ms: a swap this recent is still moving. */
const FOLLOW_SWAP_MS = 300;

/** The made-up values of a play that has just begun: nothing scored, nothing hit. */
const START: PackState = {
  name: 'start',
  time: 0,
  values: {
    hp: 1,
    progress: 0,
    'progress.elapsed': 0,
    score: 0,
    accuracy: 1,
    'accuracy.text': '100.00',
    grade: 'SS',
    combo: 0,
    'combo.max': 0,
    pp: 0,
    'pp.fcNow': 0,
    'count.great': 0,
    'count.ok': 0,
    'count.meh': 0,
    'count.miss': 0,
    'count.sliderBreak': 0,
    'hitError.unstableRate': null,
    'hitError.average': null,
    'hitError.marks': [],
    'hitError.bins': emptyBins(),
    'keys.presses': [],
    'keys.used': [
      { key: 1, label: 'K1', pressed: false },
      { key: 2, label: 'K2', pressed: false },
    ],
    'keys.usedPresses': [],
    'k1.pressed': false,
    'k2.pressed': false,
    'k1.count': 0,
    'k2.count': 0,
    'k1.bpm': 0,
    'k2.bpm': 0,
    'strains.position': 0,
    'beat.phase': 0,
    'beat.index': 0,
  },
};

/** A play whose data from the website and whose pp calculation are both missing. */
function noData(): PackState {
  const names = ['no-api', 'no-performance'];
  const parts = PACK_STATES.filter((state) => names.includes(state.name));
  return {
    name: 'no-data',
    values: Object.assign({}, ...parts.map((state) => state.values)),
  };
}

/**
 * The made-up values of each state every element is drawn in (not the states made for one type),
 * by the name the pictures have, for the guide's table: the values a style of any type reads there.
 */
export function hudPreviewValues(): { name: string; values: Record<string, Value> }[] {
  const named = (name: string): PackState | undefined =>
    PACK_STATES.find((state) => state.name === name);
  const states: [PackState | undefined, string][] = [
    [START, 'start'],
    ...HUD_PICKED.map(([from, to]): [PackState | undefined, string] => [named(from), to]),
    [noData(), 'no-data'],
  ];
  const any = { type: 'score', params: [] } as unknown as StylePackManifest;
  return states
    .filter((entry): entry is [PackState, string] => entry[0] !== undefined)
    .map(([state, name]) => ({ name, values: stateInputs(any, state).values }));
}

/** The names the state of no data leaves with no value: no website data and no pp calculation. */
export function noDataNames(): string[] {
  return Object.keys(noData().values ?? {});
}

/** The states of the checks an element is also drawn in, by their name and the name they have here. */
/** @internal A test holds the names to the states there are. */
export const HUD_PICKED: readonly (readonly [from: string, to: string])[] = [
  ['normal', 'ordinary'],
  ['after-break', 'combo-break'],
  ['low-health', 'low-health'],
  ['extreme-long-latin', 'long-names'],
  ['extreme-big-numbers', 'big-numbers'],
  ['extreme-cjk', 'cjk-names'],
];

/**
 * The cases of an element of the HUD: `START`, the picked states, one that has no data, and every
 * state made for this type of element (a strain graph's ends, a leaderboard's rows…).
 */
function hudCases(
  manifest: StylePackManifest,
  theme: Readonly<ComponentTheme>,
  options: OptionValues,
): PreviewCase[] {
  const pick = (state: PackState, name: string): PreviewCase | null => {
    if (!appliesTo(manifest, state)) return null;
    const inputs = stateInputs(manifest, state);
    return {
      state: name,
      moving: inputs.places?.slice(1).some(([at]) => at > inputs.time - FOLLOW_SWAP_MS) === true,
      request: {
        surface: 'hud',
        pack: manifest.id,
        theme,
        options: { ...options, ...inputs.options },
        values: inputs.values,
        time: inputs.time,
        events: inputs.events,
        tracks: inputs.tracks,
        places: inputs.places,
      },
    };
  };
  const named = (name: string): PackState | undefined =>
    PACK_STATES.find((state) => state.name === name);
  const cases: (PreviewCase | null)[] = [pick(START, 'start')];
  for (const [from, to] of HUD_PICKED) {
    const state = named(from);
    cases.push(state === undefined ? null : pick(state, to));
  }
  cases.push(pick(noData(), 'no-data'));
  // What was made for this type of element and is not among the picked ones (a strain graph's
  // ends, the ways a leaderboard follows the play). A state that sets how many rows a list has
  // is for the tests of the list, not a picture of how a style looks.
  for (const state of PACK_STATES) {
    const own = state.only?.includes(manifest.type) === true && state.extreme !== true;
    if (own && state.params?.rows === undefined) {
      cases.push(pick(state, state.name));
    }
  }
  return cases.filter((entry): entry is PreviewCase => entry !== null);
}

/**
 * The states of a card picked by their name, and the name they have here. Every card is drawn in
 * each. A test holds each pattern to a state there is.
 */
export const CARD_PICKED: readonly (readonly [from: RegExp, to: string])[] = [
  [/^without the osu! API, settled$/, 'no-data'],
  [/^extreme, long-latin, settled$/, 'long-names'],
  [/^extreme, big-numbers, settled$/, 'big-numbers'],
  [/^extreme, cjk, settled$/, 'cjk-names'],
  [/^extreme, heavy-mods, settled$/, 'heavy-mods'],
  [/^(extreme, failed, settled|failed, settled)$/, 'failed'],
];

function cardCases(
  manifest: StylePackManifest,
  theme: Readonly<ComponentTheme>,
  options: OptionValues,
): PreviewCase[] {
  const states = statesOf(manifest);
  const timing = sceneTimingOf(
    manifest as typeof manifest & { scene: NonNullable<typeof manifest.scene> },
  );
  const params = new Set((manifest.params ?? []).map((param) => param.key));
  const make = (state: CardState, name: string, at: number): PreviewCase | null => {
    // A switch of a built-in card the style has no parameter for is not a state of this style.
    if (Object.keys(state.options).some((key) => !params.has(key))) return null;
    return {
      state: name,
      moving: at < settled,
      request: {
        surface: 'card',
        pack: manifest.id,
        theme,
        options: { ...options, ...state.options },
        data: state.data,
        times: { [name]: at },
        length: timing.natural,
      },
    };
  };
  const first = states.find((state) => state.time === 'settle');
  const settled = first === undefined ? 0 : timeOf(first, manifest);
  const start = states.find((state) => state.time === 0);
  const cases: (PreviewCase | null)[] = [];
  if (start !== undefined) cases.push(make(start, 'start', 0));
  if (first !== undefined) cases.push(make(first, 'ordinary', timeOf(first, manifest)));
  for (const [pattern, name] of CARD_PICKED) {
    const state = states.find((entry) => pattern.test(entry.name));
    if (state !== undefined) cases.push(make(state, name, timeOf(state, manifest)));
  }
  return cases.filter((entry): entry is PreviewCase => entry !== null);
}

/**
 * The states of a thumbnail picked by their name, and the name they have here. A test holds the
 * names to the states there are.
 */
export const THUMBNAIL_PICKED: readonly (readonly [from: string, to: string])[] = [
  ['project, fc', 'ordinary'],
  ['beatmap only', 'no-data'],
  ['a very long title and name', 'long-names'],
  ['extreme, big-numbers', 'big-numbers'],
  ['extreme, cjk', 'cjk-names'],
  ['extreme, heavy-mods', 'heavy-mods'],
  ['extreme, long-caption', 'long-caption'],
  ['failed play', 'failed'],
];

function thumbnailCases(
  manifest: StylePackManifest,
  theme: Readonly<ComponentTheme>,
  options: OptionValues,
): PreviewCase[] {
  const states = thumbnailStates();
  const cases: PreviewCase[] = [];
  for (const [from, to] of THUMBNAIL_PICKED) {
    const state = states.find((entry) => entry.name === from);
    if (state === undefined) continue;
    cases.push({
      state: to,
      moving: false,
      request: {
        surface: 'thumbnail',
        pack: manifest.id,
        theme,
        options,
        values: thumbnailInputs(state.facts, state.images ?? {}),
      },
    });
  }
  return cases;
}

/**
 * The pictures to draw of `manifest` (an element, a card or the thumbnail) in `theme` with the
 * option values `options`: one case for each state, in the order they are listed.
 */
export function previewCases(
  manifest: StylePackManifest,
  theme: Readonly<ComponentTheme>,
  options: OptionValues,
): PreviewCase[] {
  switch (manifest.type) {
    case 'playerCard':
    case 'beatmapCard':
    case 'results':
      return cardCases(manifest, theme, options);
    case 'thumbnail':
      return thumbnailCases(manifest, theme, options);
    default:
      return hudCases(manifest, theme, options);
  }
}
