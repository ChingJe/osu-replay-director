/**
 * What the natural cursor's options panel shows: the presets and every
 * option, each with how its slider maps to the value, how the value reads,
 * where players are (10th percentile, median, 90th percentile, measured on
 * top players' replays) and what bounds its range. No DOM: the panel
 * (`natural-panel.ts`) builds its controls from these.
 */

import {
  NATURAL_PRESETS,
  NATURAL_PRESS_REACH,
  NATURAL_SLACK_MEAN,
  NATURAL_TUNING_DEFAULTS,
  NATURAL_TUNING_PLAYERS,
  NATURAL_TUNING_RANGES,
  NATURAL_WAIT_KINDS_PLAYERS,
  naturalAnticipation,
  withNaturalAnticipation,
} from '@ord/core';
import type { NaturalPresetId, NaturalTuning, NaturalTuningScalar } from '@ord/core';

export interface NaturalPresetInfo {
  readonly id: NaturalPresetId;
  readonly name: string;
  readonly description: string;
}

export const NATURAL_PRESET_INFO: readonly NaturalPresetInfo[] = [
  {
    id: 'conservative',
    name: 'Conservative',
    description:
      'Never more than 0.6 of the way to an object before it appears, never moves away from an object that is already near, no added arcs.',
  },
  {
    id: 'players',
    name: 'Like players',
    description:
      'Closer to how players move: further before an object appears, some wandering away from near objects and back, slight irregular arcs, wide departures.',
  },
  {
    id: 'smooth',
    name: 'Smooth',
    description: 'Leaves hits turning with the flow, aims tightly and waits calmly.',
  },
  {
    id: 'snappy',
    name: 'Snappy',
    description: 'Follows sliders tightly, leaves hits fast, settles into them, aims very tightly.',
  },
  {
    id: 'loose',
    name: 'Loose',
    description: 'Gives sliders a lot of slack, leaves hits fast, scatters more, busier waits.',
  },
];

export function presetName(id: NaturalPresetId): string {
  return NATURAL_PRESET_INFO.find((info) => info.id === id)?.name ?? id;
}

/** The preset's name as the list of presets shows it: marked when it is the default. */
export function presetListName(id: NaturalPresetId): string {
  const isDefault = NATURAL_PRESETS[id] === NATURAL_TUNING_DEFAULTS;
  return isDefault ? `${presetName(id)} (default)` : presetName(id);
}

/** How a slider's position (0 to 1) maps to a value and back. */
interface Scale {
  toPosition(value: number): number;
  fromPosition(position: number): number;
}

const linear = ([lo, hi]: readonly [number, number]): Scale => ({
  toPosition: (value) => (value - lo) / (hi - lo),
  fromPosition: (position) => lo + position * (hi - lo),
});

/** For factors: as far from ×1 one way as the other. */
const logarithmic = ([lo, hi]: readonly [number, number]): Scale => ({
  toPosition: (value) => Math.log(value / lo) / Math.log(hi / lo),
  fromPosition: (position) => lo * (hi / lo) ** position,
});

/** Values are kept to a thousandth, so that a slider does not make up digits. */
const rounded = (value: number): number => Math.round(value * 1000) / 1000;

const times = (value: number): string => `×${value.toFixed(2)}`;
const percent = (value: number): string => `${Math.round(value * 100)}%`;

export interface NaturalOption {
  /** Stable name, for tests and labels (`data-option`). */
  readonly id: string;
  readonly label: string;
  /** What the two ends of the slider mean. */
  readonly ends: readonly [string, string];
  /** The slider's position (0 to 1) for `tuning`. */
  position(tuning: NaturalTuning): number;
  /** `tuning` with the option set from the slider's position. */
  withPosition(tuning: NaturalTuning, position: number): NaturalTuning;
  /** The value as shown beside the label. */
  format(tuning: NaturalTuning): string;
  /** Where players are on the slider (positions): 10th percentile, median, 90th percentile. */
  readonly players: readonly [number, number, number] | null;
  /** Said of players where they have no place on the slider. */
  readonly playersNote?: string;
  /** Where the default is on the slider. */
  readonly defaultPosition: number;
  /** What bounds the range. */
  readonly limit: string;
}

interface FieldOption {
  readonly id: string;
  readonly label: string;
  readonly ends: readonly [string, string];
  readonly field: NaturalTuningScalar | `kindBias.${0 | 1 | 2 | 3}`;
  readonly log?: boolean;
  readonly format?: (value: number) => string;
  readonly playersNote?: string;
  readonly limit: string;
}

/** An option that sets one field of the tuning. */
function fieldOption(spec: FieldOption): NaturalOption {
  const [name, index] = spec.field.split('.') as [keyof NaturalTuning, string | undefined];
  const range = NATURAL_TUNING_RANGES[name];
  const scale = spec.log ? logarithmic(range) : linear(range);
  const k = index === undefined ? -1 : Number(index);
  const get = (tuning: NaturalTuning): number =>
    k < 0 ? (tuning[name] as number) : tuning.kindBias[k]!;
  const set = (tuning: NaturalTuning, value: number): NaturalTuning => {
    if (k < 0) return { ...tuning, [name]: value };
    const kindBias = [...tuning.kindBias] as [number, number, number, number];
    kindBias[k] = value;
    return { ...tuning, kindBias };
  };
  const clampPosition = (value: number): number => Math.min(1, Math.max(0, value));
  return {
    id: spec.id,
    label: spec.label,
    ends: spec.ends,
    position: (tuning) => clampPosition(scale.toPosition(get(tuning))),
    withPosition: (tuning, position) =>
      set(tuning, rounded(scale.fromPosition(clampPosition(position)))),
    format: (tuning) => (spec.format ?? times)(get(tuning)),
    // Players in the field's own units, from the measured table (none for the kind shares).
    players:
      k < 0
        ? (NATURAL_TUNING_PLAYERS[name as NaturalTuningScalar].map((value) =>
            clampPosition(scale.toPosition(value)),
          ) as [number, number, number])
        : null,
    ...(spec.playersNote ? { playersNote: spec.playersNote } : {}),
    defaultPosition: scale.toPosition(get(NATURAL_TUNING_DEFAULTS)),
    limit: spec.limit,
  };
}

const radii = (value: number): string => `${value.toFixed(value < 1 ? 2 : 1)} R`;
const spread = (values: readonly number[], format: (value: number) => string): string =>
  values.map(format).join(' / ');

const anticipation: NaturalOption = {
  id: 'anticipation',
  label: 'Anticipation',
  ends: ['Conservative', 'Player-like'],
  position: naturalAnticipation,
  withPosition: (tuning, position) =>
    withNaturalAnticipation(tuning, rounded(Math.min(1, Math.max(0, position)))),
  format: (tuning) => `cap ${percent(tuning.progressCap)}, away ${tuning.nearAway.toFixed(1)} R`,
  // Two measures in one setting: players are told, not marked.
  players: null,
  playersNote: `Players (10th / median / 90th): at most ${spread(NATURAL_TUNING_PLAYERS.progressCap, percent)} of the way; ${spread(NATURAL_TUNING_PLAYERS.nearAway, radii)} away from a near object`,
  defaultPosition: 0,
  limit: `Waits only: the last move to the object is planned separately. At the right end the cap is ${NATURAL_PRESETS.players.progressCap} and near objects may be left by up to ${NATURAL_PRESETS.players.nearAway} radii (the Like players preset).`,
};

const followSlack: FieldOption = {
  id: 'followSlack',
  label: 'Slider follow',
  ends: ['Tight', 'Loose'],
  field: 'followSlack',
  // In radii as well, at the average player's slack.
  format: (value) => `${times(value)} (${(NATURAL_SLACK_MEAN * value).toFixed(2)} R)`,
  limit:
    'Any value keeps 300s: where a check of the tracking would fail, the follow tightens itself.',
};

export const MAIN_OPTIONS: readonly NaturalOption[] = [
  anticipation,
  fieldOption({
    id: 'jumpArc',
    label: 'Jump arc',
    ends: ['None', 'Player-like'],
    field: 'jumpArc',
    format: (value) => (value === 0 ? 'none' : times(value)),
    limit:
      'The bow is zero at both hits, so presses do not move. Near an edge it shrinks so that the bowed path stays on the playfield (or no further off than the jump without a bow). It fades out where a jump turns back, so back-and-forth jumps keep a sharp cusp.',
  }),
  fieldOption({
    id: 'departureSpread',
    label: 'Departure angle spread',
    ends: ['Narrow', 'Player-like'],
    field: 'departureSpread',
    limit:
      'Turns at most half the angle between the way in and the way on, never back against the way in.',
  }),
  fieldOption({
    id: 'waitActivity',
    label: 'Wait activity',
    ends: ['Quiet', 'Restless'],
    field: 'waitActivity',
    log: true,
    limit: "Waits only; every move stays below players' top speed for its length.",
  }),
  fieldOption(followSlack),
];

export interface NaturalOptionGroup {
  readonly name: string;
  readonly options: readonly NaturalOption[];
}

const kindShare = (k: 0 | 1 | 2 | 3, kind: string): NaturalOption => {
  const { shares, restlessOfLong } = NATURAL_WAIT_KINDS_PLAYERS;
  const long = k === 3 ? ` (${percent(restlessOfLong)} of waits of 2.5 s or more)` : '';
  return fieldOption({
    id: `kind-${kind}`,
    label: `Share: ${kind}`,
    ends: ['Rarer', 'More often'],
    field: `kindBias.${k}`,
    log: true,
    playersNote: `Players: ${percent(shares[k])} of waits${long}`,
    limit: 'Waits only.',
  });
};

export const ADVANCED_GROUPS: readonly NaturalOptionGroup[] = [
  {
    name: 'Waits',
    options: [
      kindShare(0, 'stay'),
      kindShare(1, 'shift'),
      kindShare(2, 'glide'),
      kindShare(3, 'restless'),
      fieldOption({
        id: 'restMotion',
        label: 'Micro-motion at rest',
        ends: ['Still', 'Drifting'],
        field: 'restMotion',
        limit: 'Kept softly inside the waiting area.',
      }),
      fieldOption({
        id: 'restlessRange',
        label: 'Restless range',
        ends: ['Small', 'Wide'],
        field: 'restlessRange',
        limit: 'Waits only; stays inside the waiting area.',
      }),
    ],
  },
  {
    name: 'Jumps',
    options: [
      fieldOption({
        id: 'arriveSpeed',
        label: 'Arrival speed',
        ends: ['Settles in', 'Arrives fast'],
        field: 'arriveSpeed',
        limit: 'The speed at the hit only, never faster than it leaves; presses do not move.',
      }),
      fieldOption({
        id: 'departSpeed',
        label: 'Departure speed',
        ends: ['Eases out', 'Leaves fast'],
        field: 'departSpeed',
        limit: 'The speed at the hit only.',
      }),
      fieldOption({
        id: 'scatter',
        label: 'End-point scatter',
        ends: ['Precise', 'Loose'],
        field: 'scatter',
        limit: `Presses are always kept within ${NATURAL_PRESS_REACH} of the circle radius from its centre.`,
      }),
    ],
  },
  {
    name: 'Streams',
    options: [
      fieldOption({
        id: 'streamJitter',
        label: 'Jitter',
        ends: ['Smooth', 'Shaky'],
        field: 'streamJitter',
        limit: 'Faded to nothing at each press.',
      }),
      fieldOption({
        id: 'streamScatter',
        label: 'Spacing regularity',
        ends: ['Even', 'Uneven'],
        field: 'streamScatter',
        limit: 'Presses are kept inside the circle.',
      }),
    ],
  },
  {
    name: 'Sliders',
    options: [
      fieldOption({ ...followSlack, id: 'followSlack-advanced', label: 'Follow slack' }),
      fieldOption({
        id: 'leanTime',
        label: 'Lean-off time',
        ends: ['None', 'Early'],
        field: 'leanTime',
        format: (value) => `${Math.round(value)} ms`,
        limit: 'The lean is part of the checks of the tracking.',
      }),
    ],
  },
  {
    name: 'Anticipation',
    options: [
      fieldOption({
        id: 'progressCap',
        label: 'Progress cap',
        ends: ['Stays back', 'Gets there'],
        field: 'progressCap',
        format: percent,
        limit: 'Waits only; below 0.95 so that the last move always has room.',
      }),
      fieldOption({
        id: 'nearAway',
        label: 'Distance away from a near object',
        ends: ['Never', '3 R'],
        field: 'nearAway',
        format: (value) => `${value.toFixed(1)} R`,
        limit: 'Waits only; the area stays inside the playfield margin.',
      }),
    ],
  },
];
