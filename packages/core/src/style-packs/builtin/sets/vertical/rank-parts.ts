import type { StyleNode } from '../../../types.ts';
import { NAME_TEXT } from '../../leaderboard-shared.ts';
import { displayFace, inkMuted, inkText, setText } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import { onBaseline } from './geometry.ts';

const VALUE = '(var(--byPp) ? item.pp : item.score)';
const GAP = `abs(${VALUE} - var(--you))`;
export const GAP_KNOWN = `${VALUE} != null and var(--you) != null`;

/** The gap, a score of a million or more shortened: one expression would be longer than one may be. */
const GAP_TEXT = [
  `{var(--byPp) ? (${GAP} < 9.95 ? fixed(${GAP}, 1) : thousands(${GAP})) : ''}`,
  `{var(--byPp) or ${GAP} >= 999999.5 ? '' : thousands(${GAP})}`,
  `{var(--byPp) or ${GAP} < 999999.5 or ${GAP} >= 999500000 ? '' : fixed(${GAP} / 1000000, ${GAP} < 99950000 ? 2 : 0) + 'M'}`,
  `{var(--byPp) or ${GAP} < 999500000 ? '' : fixed(${GAP} / 1000000000, 2) + 'B'}`,
].join('');

/**
 * How many places above the play a row stands, less one: 0 for the next place, -2 for the row
 * under the play (it passes -1 while the two change places).
 */
const ABOVE = '(follow.liveSlot - item.slot - 1 - var(--apart))';

/** Whether a row is the first of the others and under the play, which is first then: no row is over it. */
const BEHIND = '(index == 0 and follow.scrolled < 1 and follow.liveSlot < item.slot)';

const OFF = `(${ABOVE} + (${BEHIND} ? 2 + var(--apart) : 0))`;

const SHOWN = `not item.live and abs(${OFF}) < 1`;
const OPACITY = `1 - abs(${OFF})`;

const BAR_ON = 'var(--progress)';

/** `y`, set `by` lower in a strip with no bar: what stands over it takes the middle of the plate. */
export const overBar = (y: number, by: number): string => `${BAR_ON} ? ${y} : ${y + by}`;

export const withBar = (node: StyleNode): StyleNode => ({ ...node, visible: BAR_ON });

export const withoutBar = (node: StyleNode): StyleNode => ({
  ...node,
  visible: `not ${BAR_ON}`,
});

/** The next place, sliding as the play passes it; `lower`: as in `overBar`. */
export function nextRow(slide: number, children: readonly StyleNode[], lower = 0): StyleNode {
  return {
    type: 'repeat',
    id: 'rows',
    each: 'follow.rows',
    max: 4,
    item: {
      type: 'group',
      id: 'row',
      visible: SHOWN,
      opacity: OPACITY,
      y: `-${slide} * ${OFF}${lower === 0 ? '' : ` + (${BAR_ON} ? 0 : ${lower})`}`,
      children: [...children],
    },
  };
}

export function rankArrow(
  tokens: SetTokens,
  box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  fill: string = inkText(tokens),
): StyleNode {
  const { x, y, width, height } = box;
  const up = (above: number, below: number): string => `${BEHIND} ? ${below} : ${above}`;
  return {
    type: 'polygon',
    id: 'arrow',
    x,
    y,
    points: [
      [0, up(height, 0)],
      [width, up(height, 0)],
      [width / 2, up(0, height)],
    ],
    fill,
  };
}

export function gapTexts(
  tokens: SetTokens,
  at: { readonly y: number; readonly size: number; readonly unitSize: number },
): { readonly value: StyleNode; readonly unit: StyleNode } {
  return {
    value: onBaseline(
      setText(tokens, {
        id: 'gap',
        text: GAP_TEXT,
        y: at.y,
        size: at.size,
        weight: tokens.numberWeight,
        tabular: true,
      }),
    ),
    unit: onBaseline(
      setText(tokens, {
        id: 'gap-unit',
        visible: 'var(--byPp)',
        text: tokens.units.pp,
        y: at.y,
        size: at.unitSize,
        weight: tokens.numberWeight,
        colour: inkMuted(tokens),
      }),
    ),
  };
}

export function rivalName(
  tokens: SetTokens,
  at: {
    readonly x: number;
    readonly y: number;
    readonly align: 'left' | 'right';
    readonly size: number;
    readonly weight: number;
    readonly room: number;
  },
): StyleNode {
  return onBaseline(
    setText(tokens, {
      id: 'rival',
      text: NAME_TEXT,
      x: at.x,
      y: at.y,
      align: at.align,
      font: 'theme.body',
      ...displayFace(tokens),
      size: at.size,
      weight: at.weight,
      colour: tokens.palette.neutral,
      maxWidth: at.room,
      shrink: 'both',
      minShrink: 0.3,
    }),
  );
}

export function ownPlace(
  tokens: SetTokens,
  at: {
    readonly x: number;
    readonly y: number | string;
    readonly align?: 'center';
    /** Before the ids of a second copy of the place. */
    readonly id?: string;
    readonly size: number;
    readonly weight: number;
    readonly colour: string;
    readonly room: number;
    /** No shadow: on a light plate. */
    readonly flat?: true;
    /** Room round the glyphs, for slanted ones. */
    readonly bleed?: number;
  },
): StyleNode {
  const named = (id: string): string => (at.id === undefined ? id : `${at.id}-${id}`);
  return {
    type: 'repeat',
    id: named('place'),
    each: 'slice(follow.rows, -1, 200)',
    max: 1,
    item: {
      ...(at.bleed === undefined ? {} : { bleed: at.bleed }),
      ...onBaseline(
        setText(tokens, {
          id: named('rank'),
          text: "{item.rank == null ? '—' : '#' + item.rank.text}",
          x: at.x,
          y: at.y,
          ...(at.align === undefined ? {} : { align: at.align }),
          ...displayFace(tokens),
          size: at.size,
          weight: at.weight,
          colour: at.colour,
          ...(at.flat === true ? { shadow: false } : {}),
          maxWidth: at.room,
          shrink: 'both',
        }),
      ),
    },
  };
}

interface Bar {
  readonly x?: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export function rankProgress(bar: Bar, track: string, fill = 'theme.accent'): StyleNode[] {
  const { width, height, ...at } = bar;
  return [
    withBar({ type: 'rect', id: 'track', ...at, width, height, fill: track }),
    withBar({
      type: 'repeat',
      id: 'bars',
      each: 'follow.rows',
      max: 4,
      item: {
        type: 'rect',
        id: 'bar',
        visible: `${SHOWN} and ${GAP_KNOWN}`,
        opacity: OPACITY,
        ...at,
        width: `${width} * clamp(var(--you) / max(1, ${VALUE}), 0, 1)`,
        height,
        fill,
      },
    }),
  ];
}

export function rankFlash(shape: StyleNode, strength = 0.55, name?: string): StyleNode {
  const named = (id: string): string => (name === undefined ? id : `${name}-${id}`);
  return {
    type: 'repeat',
    id: named('flashes'),
    each: 'follow.rows',
    max: 4,
    item: {
      ...shape,
      id: named('flash'),
      visible: `not item.live and ${ABOVE} < 0 and ${ABOVE} > -2`,
      opacity: `${strength} * (1 - abs(${ABOVE} + 1))`,
    },
  };
}
