/** What the counts and the keys at the sides of a vertical video are drawn from in every look. */

import type { StyleNode, StyleParam } from '../../../types.ts';
import { rect } from '../../paper-draw.ts';
import type { SetBox } from '../geometry.ts';
import { labelColour } from '../hit-error.ts';
import { inkText, setLabel, setText } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import { onBaseline } from './geometry.ts';

export const SIDE = { width: 104, height: 375 } as const;

export const SIDE_BOXES = {
  judgements: { x: 72, y: 1215, ...SIDE },
  keys: { x: 904, y: 1215, ...SIDE },
} as const satisfies Record<string, SetBox>;

interface Count {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  /** Null: the colour the look writes a count of no judgement in. */
  readonly colour: string | null;
}

export const COUNTS: readonly Count[] = [
  { id: 'ok', label: '100', value: 'count.ok', colour: 'theme.judgement.ok' },
  { id: 'meh', label: '50', value: 'count.meh', colour: 'theme.judgement.meh' },
  { id: 'miss', label: 'Miss', value: 'count.miss', colour: 'theme.judgement.miss' },
  { id: 'break', label: 'SB', value: 'count.sliderBreak', colour: null },
];

/** The name of a count over its number, both centred on `x`, from baseline to baseline. */
export function countTexts(
  tokens: SetTokens,
  count: Count,
  at: {
    readonly x: number;
    readonly label: number;
    readonly value: number;
    readonly size: number;
    readonly room: number;
    readonly labelInk?: string;
    readonly valueInk?: string;
    readonly flat?: true;
  },
): StyleNode[] {
  const colour = count.colour ?? tokens.palette.neutral;
  const shared = { x: at.x, align: 'center', maxWidth: at.room, shrink: 'both' } as const;
  const flat = at.flat === true ? { shadow: false as const } : {};
  return [
    onBaseline(
      setLabel(tokens, {
        ...shared,
        id: `${count.id}-label`,
        text: count.label,
        y: at.label,
        size: 28,
        colour: at.labelInk ?? (count.colour === null ? colour : labelColour(tokens, colour)),
        fitsSpacing: true,
      }),
    ),
    onBaseline(
      setText(tokens, {
        ...shared,
        ...flat,
        id: `${count.id}-value`,
        text: `{${count.value}}`,
        y: at.value,
        size: at.size,
        weight: tokens.numberWeight,
        colour:
          at.valueInk ??
          (tokens.hitError.countInk === 'judgement' && count.colour !== null
            ? count.colour
            : inkText(tokens)),
      }),
    ),
  ];
}

/** Between two lanes, px. */
const GAP = 4;
const WIDEST = 50;
/** The height a key needs for its name on one line, and on two where the lanes are narrow. */
const KEY = { height: 35, tall: 56 } as const;

export const SPEED_PARAM: StyleParam = {
  key: 'speed',
  kind: 'number',
  label: 'Trail speed',
  default: 420,
  min: 100,
  max: 1500,
  step: 10,
  unit: 'px/s',
};

const LANES_SHOWN = 'length(keys.used)';
const NARROW = `${LANES_SHOWN} > 2`;

export interface LaneShape {
  /** Where a press leaves the picture, and how far over the key it starts, px. */
  readonly top: number;
  readonly foot: number;
  /** How high a key is; as its name needs when left out. */
  readonly key?: { readonly height: number; readonly tall: number };
}

/** The lanes share the width of the column: a pair is as wide as it needs, more are narrower. */
export function laneVars({ top, foot, key = KEY }: LaneShape): Record<string, string> {
  return {
    pxPerMs: 'var(--speed) / 1000 / rate',
    lane: `min(${WIDEST}, floor((${SIDE.width + GAP}) / ${LANES_SHOWN}) - ${GAP})`,
    pitch: `var(--lane) + ${GAP}`,
    left: `(${SIDE.width} - ${LANES_SHOWN} * var(--pitch) + ${GAP}) / 2`,
    keyHeight: `${NARROW} ? ${key.tall} : ${key.height}`,
    keyTop: `${SIDE.height} - var(--keyHeight)`,
    travel: `var(--keyTop) - ${top + foot}`,
  };
}

export function lanes(id: string, children: readonly StyleNode[]): StyleNode {
  return {
    type: 'repeat',
    id,
    each: 'keys.used',
    max: 4,
    item: {
      type: 'group',
      id: `${id}-lane`,
      x: 'var(--left) + index * var(--pitch)',
      children: [...children],
    },
  };
}

const AWAY = '(beatmapTime - item.beatmapEnd) * var(--pxPerMs)';
const LONG = 'max(4, (item.beatmapEnd - item.beatmapStart) * var(--pxPerMs))';

interface Press {
  readonly height: string;
  /** Whether the key is still down. */
  readonly held: string;
}

/** The presses, rising from the keys and fading; `draw` draws one from the left edge of its lane. */
export function risingPresses(
  top: number,
  draw: (press: Press) => readonly StyleNode[],
): StyleNode {
  return {
    type: 'group',
    id: 'trail',
    y: top,
    width: SIDE.width,
    height: 'var(--travel)',
    clip: true,
    children: [
      {
        type: 'repeat',
        id: 'presses',
        each: 'slice(keys.usedPresses, -100)',
        max: 100,
        item: {
          type: 'group',
          id: 'press',
          visible: `${AWAY} < var(--travel)`,
          opacity: `1 - 0.6 * clamp(${AWAY} / var(--travel), 0, 1)`,
          x: 'var(--left) + (item.lane - 1) * var(--pitch)',
          y: `var(--travel) - ${AWAY} - ${LONG}`,
          children: [...draw({ height: LONG, held: 'item.beatmapEnd >= beatmapTime' })],
        },
      },
    ],
  };
}

/** The accent, a light one darkened: a phone draws its white buttons over the column of the keys. */
const quieter = (most: number, less: number): string =>
  `mix(theme.accent, #000000, clamp(${most} - ${less} / max(luma(theme.accent), 0.01), 0, 1))`;

/** For a mark on a dark track: white keeps a contrast of 3 on it. */
export const QUIET_ACCENT = quieter(0.62, 0.17);
/** For the plate of a held key: its name in white keeps a contrast of 4.5. */
export const QUIET_PLATE = quieter(0.73, 0.122);

/**
 * The name of a key from the top of the key: on one line, or its letter over its number where
 * three or four lanes leave no room for the two side by side.
 */
export function keyName(
  tokens: SetTokens,
  look: { readonly colour: string; readonly weight?: number; readonly size?: number },
): StyleNode[] {
  const text = (id: string, content: string, size: number, y: string, visible: string) =>
    onBaseline({
      ...setText(tokens, {
        id,
        visible,
        text: content,
        x: 'var(--lane) / 2',
        y,
        align: 'center',
        size,
        weight: look.weight ?? tokens.labelWeight,
        colour: look.colour,
        shadow: false,
        maxWidth: 'var(--lane) - 2',
        shrink: 'both',
      }),
    });
  const middle = 'var(--keyTop) + var(--keyHeight) / 2';
  const small = 24;
  return [
    text('name', '{item.label}', look.size ?? 28, `${middle} + 10`, `not (${NARROW})`),
    text('name-letter', "{item.key > 2 ? 'M' : 'K'}", small, `${middle} - 4`, NARROW),
    text('name-number', '{mod(item.key - 1, 2) + 1}', small, `${middle} + 21`, NARROW),
  ];
}

export const HELD = 'item.pressed';

/** A press as a bar `share` of the lane wide. */
export function pressBar(
  press: Press,
  spec: { readonly inset: number; readonly fill: string; readonly radius?: number },
): StyleNode {
  return rect('press-bar', {
    x: spec.inset,
    width: `var(--lane) - ${2 * spec.inset}`,
    height: press.height,
    fill: spec.fill,
    ...(spec.radius === undefined ? {} : { radius: spec.radius }),
  });
}
