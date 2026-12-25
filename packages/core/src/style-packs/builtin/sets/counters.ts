import type { StyleNode, StylePackManifest } from '../../types.ts';
import { READY, onChip } from '../shared.ts';
import { boxAndPlace } from './geometry.ts';
import { brackets } from '../bracket-draw.ts';
import { CUT_INSET, cutEdge, cutPlate } from '../cut-draw.ts';
import {
  GEM_FACETS_PARAM,
  gemRoom,
  gemSetting,
  gemStone,
  insetCut,
  onGem,
  whenFlat,
  whenGem,
} from '../gem-draw.ts';
import { paperPlate } from './paper.ts';
import {
  PP_GLIDE,
  baselineDrop,
  inkMuted,
  inkText,
  setManifest,
  setText,
  slantedPlate,
} from './tokens.ts';
import type { Backing } from './backing-token-types.ts';
import type { SetTokens } from './token-types.ts';
import type { BreakBurst } from './counter-token-types.ts';

/** The lower line of text sits a little lower so that two sizes share a baseline. */
function secondaryOffset(tokens: SetTokens): number {
  return baselineDrop(tokens.ramp.primary, tokens.ramp.secondary);
}

/**
 * What stands under a module of the bottom row that the set backs (`Backing`): its plate with the
 * rule in the accent along the top, a plate of paper, a plate with cut corners, brackets or a
 * rule alone. A plate on the `left` side of the centre leans one way and one on the `right` the
 * other. `plate` is added to the plate (an animation of its own), `rule` to a rule alone.
 */
export function counterBacking(
  tokens: SetTokens,
  spec: {
    readonly side: 'left' | 'right';
    readonly width: number;
    readonly height: number;
    readonly plate?: Partial<StyleNode>;
    readonly rule?: Partial<StyleNode>;
  },
): StyleNode[] {
  const { slant, backing } = tokens;
  const off = backing.kind === 'paper' ? backing.off : 0;
  const width = spec.width - off;
  const height = spec.height - off;
  const rule =
    backing.kind === 'plate' ? backing.rule : backing.kind === 'rule' ? backing.thickness : 0;
  // A plate leans and has a rule in the accent along its top edge; without one, the rule is the
  // whole backing and runs the width of the box.
  return backing.kind === 'paper'
    ? [{ ...paperPlate(backing, 'plate', { width, height, off }), ...spec.plate }]
    : backing.kind === 'plate'
      ? [
          {
            ...slantedPlate(tokens, {
              id: 'plate',
              side: spec.side,
              width: spec.width,
              height: spec.height,
              fill: 'theme.surface',
            }),
            ...spec.plate,
          },
          {
            type: 'rect',
            id: 'rule',
            x: spec.side === 'left' ? slant : 0,
            width: spec.width - slant,
            height: rule,
            fill: 'theme.accent',
          },
        ]
      : backing.kind === 'cut'
        ? [
            {
              ...cutPlate('plate', {
                width: spec.width,
                height: spec.height,
                cut: backing.cut,
                corners: spec.side === 'left' ? 'tl bl' : 'tr br',
                fill: 'theme.surface',
              }),
              ...spec.plate,
            },
            ...(spec.side === 'left' ? [cutEdge('plate-edge', { cut: backing.cut })] : []),
          ]
        : backing.kind === 'bracket'
          ? [
              brackets('frame', {
                width: 'box.width',
                height: 'box.height',
                arm: backing.arm,
                stroke: backing.stroke,
                colour: backing.colour,
              }),
            ]
          : [
              {
                type: 'rect',
                id: 'rule',
                width: spec.width,
                height: rule,
                fill: backing.colour,
                ...spec.rule,
              },
            ];
}

/**
 * A counter on a leaning plate: the primary number, then a secondary line after it, centred in
 * the plate under its top rule. The plate on the `left` side of the centre leans one way and
 * the one on the `right` the other, so the two face each other.
 */
function counterRoot(
  tokens: SetTokens,
  spec: {
    readonly side: 'left' | 'right';
    readonly width: number;
    readonly height: number;
    readonly primary: StyleNode;
    readonly secondary: StyleNode;
    /** More after the secondary line (the combo's mark in the accent). */
    readonly after?: readonly StyleNode[];
    /** More between the primary number and the secondary line (the mark in the accent). */
    readonly afterPrimary?: readonly StyleNode[];
    /** What is added to the plate (an animation of its own). */
    readonly plate?: Partial<StyleNode>;
    /** What is added to the line of numbers (an animation of its own). */
    readonly numbers?: Partial<StyleNode>;
    /** Nodes drawn over the numbers (the red frame of a break). */
    readonly over?: readonly StyleNode[];
    readonly stone?: readonly StyleNode[];
    /** The width the line of numbers is kept to on the stone. */
    readonly stoneRoom?: string;
  },
): StyleNode[] {
  const { backing } = tokens;
  // A plate of paper leaves room for the second ink beside it; the numbers stand on the plate.
  const off = backing.kind === 'paper' ? backing.off : 0;
  const width = spec.width - off;
  const height = spec.height - off;
  const rule =
    backing.kind === 'plate' ? backing.rule : backing.kind === 'rule' ? backing.thickness : 0;
  const middle = rule + (height - rule) / 2;
  const backed = counterBacking(tokens, spec);
  const under =
    spec.stone === undefined ? backed : [...backed.map(whenFlat), ...spec.stone.map(whenGem)];
  const figures: StyleNode[] = [
    { ...spec.primary, y: middle },
    ...(spec.afterPrimary ?? []).map((node) => ({ ...node, y: middle })),
    { ...spec.secondary, y: middle + secondaryOffset(tokens) },
    ...(spec.after ?? []).map((node) => ({ ...node, y: middle + secondaryOffset(tokens) })),
  ];
  const held: StyleNode = {
    type: 'group',
    id: 'figures',
    hug: true,
    layout: { direction: 'row', align: 'center' },
    fitWidth: spec.stoneRoom,
    children: figures,
  };
  return [
    {
      type: 'group',
      id: 'known',
      visible: READY,
      width: 'box.width',
      height: 'box.height',
      children: [
        ...under,
        {
          type: 'group',
          id: 'numbers',
          width,
          layout: { direction: 'row', align: 'center' },
          ...spec.numbers,
          children:
            spec.stoneRoom === undefined ? figures : [...figures.map(whenFlat), whenGem(held)],
        },
        ...(spec.over ?? []),
      ],
    },
  ];
}

/** Where a module stands, as a description says it: on its plate, or under its rule. */
function placed(backing: Backing): string {
  if (backing.kind === 'bracket') return `in ${backing.noun}`;
  return backing.kind === 'rule' ? `under ${backing.noun}` : `on ${backing.noun}`;
}

/** The same, after "from here". */
function placedFromHere(backing: Backing): string {
  if (backing.kind === 'bracket') return `on, in ${backing.noun}`;
  return backing.kind === 'rule' ? `on, under ${backing.noun}` : `on ${backing.noun}`;
}

/** What the combo says after its number: the highest combo and the unit, or the unit alone. */
function comboRest(tokens: SetTokens): string {
  const { comboMark, markPlace } = tokens.counters;
  // The mark that is in the accent after the highest combo is a text of its own after this one.
  if (markPlace === 'accent-end') return "{var(--max) ? ' / ' + thousands(combo.max ?? 0) : ''}";
  return `{var(--max) ? ' / ' + thousands(combo.max ?? 0) + '${comboMark}' : '${comboMark}'}`;
}

/** What the pp says after its number: the full combo pp and the unit, or the unit alone (the unit is a text of its own when it is in the accent). */
function ppRest(tokens: SetTokens): string {
  const { pp } = tokens.units;
  const unit = tokens.counters.ppUnit === 'accent' ? '' : pp;
  return `{var(--fc) and var(--fcNow) != null ? ' / ' + thousands(var(--fcNow)) + '${unit}' : '${unit}'}`;
}

const BREAK_MS = 600;

/** When a combo break's flash starts and how long it takes to settle back. */
export const BREAK_FLASH = {
  on: 'combo.break',
  duration: `${BREAK_MS}ms`,
  easing: 'ease-out',
} as const;

/** While a plate that flashes is in another colour than the surface. */
export const WHILE_FLASHING = `(since(${BREAK_FLASH.on}) ?? ${BREAK_MS}) < ${BREAK_MS}`;

/** How a combo break flashes (`break`): the number goes red, or the plate does; both settle back. */
export function breakKeyframes(tokens: SetTokens): NonNullable<StylePackManifest['keyframes']> {
  return tokens.counters.breakFlash !== 'plate'
    ? {
        break: {
          '0%': { colour: tokens.counters.breakColour },
          '100%': { colour: inkText(tokens) },
        },
      }
    : {
        break: {
          '0%': { fill: tokens.counters.breakColour },
          '100%': { fill: 'theme.surface' },
        },
      };
}

/**
 * The red frame of a combo break: a rectangle that starts inside the plate and grows to the edge
 * of the box as it fades away. The frame's line is drawn inside its rectangle, so at full growth
 * the outer edge of the line is the box's edge.
 */
export function burstFrame(
  burst: BreakBurst,
  size: { readonly width: number; readonly height: number },
  colour: string,
): StyleNode {
  const { growth, line, burstMs } = burst;
  const { width, height } = size;
  const inner = (side: number): number => side / growth;
  return {
    type: 'rect',
    id: 'burst',
    x: (width - inner(width)) / 2,
    y: (height - inner(height)) / 2,
    width: inner(width),
    height: inner(height),
    origin: ['50%', '50%'],
    opacity: 0,
    stroke: { width: line, colour },
    animations: [
      { keyframes: 'burst', on: 'combo.break', duration: `${burstMs}ms`, easing: 'ease-out' },
    ],
  };
}

/** The same on a plate that leans `lean` px to the right at its top, in the shape of the plate. */
export function slantedBurst(
  burst: BreakBurst,
  size: { readonly width: number; readonly height: number; readonly lean: number },
  colour: string,
): StyleNode {
  const { growth, line } = burst;
  const { width, height, lean } = size;
  const edge = (growth * line) / 2;
  const top = height - edge;
  const side = edge * Math.hypot(1, lean / height);
  const leanAt = (y: number): number => (lean * (height - y)) / height;
  const points = [
    [leanAt(edge) + side, edge],
    [width - lean + leanAt(edge) - side, edge],
    [width - lean + leanAt(top) - side, top],
    [leanAt(top) + side, top],
  ].map(([x, y]) => [
    width / 2 + (x! - width / 2) / growth,
    height / 2 + (y! - height / 2) / growth,
  ]);
  const { x: _x, y: _y, ...frame } = burstFrame(burst, size, colour);
  return { ...frame, type: 'polygon', width, height, points };
}

/** The shake of the numbers and the growth of the red frame of a burst (`shake`, `burst`). */
export function burstKeyframes(burst: BreakBurst): NonNullable<StylePackManifest['keyframes']> {
  return {
    shake: {
      '20%': { x: burst.shake[0] },
      '45%': { x: burst.shake[1] },
      '70%': { x: burst.shake[2] },
      '100%': { x: 0 },
    },
    burst: {
      '0%': { opacity: 1, scale: 1 },
      '100%': { opacity: 0, scale: burst.growth },
    },
  };
}

/** The numbers' shake when the combo breaks, for a set whose break bursts. */
export function shakeAnimation(burst: BreakBurst): Record<string, string> {
  return {
    keyframes: 'shake',
    on: 'combo.break',
    duration: `${burst.shakeMs}ms`,
    easing: 'linear',
  };
}

/** The room of the highest combo where the number has its mark beside it: what five digits of the widest font leave, px. */
const REST_BESIDE_MARK = 112;

/** The combo and the highest combo of the play so far, with a pop on every increase. */
export function comboSet(tokens: SetTokens): StylePackManifest {
  const { width, height } = boxAndPlace('combo').box;
  const { markPlace, comboMark, breakFlash, pop } = tokens.counters;
  const burst = typeof breakFlash === 'object' ? breakFlash : null;
  const flash = { keyframes: 'break', ...BREAK_FLASH };
  return setManifest(tokens, 'combo', {
    description: `The combo and the highest combo so far ${placed(tokens.backing)}.`,
    ...boxAndPlace('combo'),
    params: [{ key: 'max', kind: 'boolean', label: 'Highest combo', default: true }],
    keyframes: {
      pop: { '0%': { scale: pop.scale }, '100%': { scale: 1 } },
      ...breakKeyframes(tokens),
      ...(burst === null ? {} : burstKeyframes(burst)),
    },
    root: onFlashingPlate(
      breakFlash,
      counterRoot(tokens, {
        side: 'left',
        width,
        height,
        primary: {
          ...setText(tokens, {
            id: 'value',
            text: '{thousands(combo)}',
            y: 0,
            size: tokens.ramp.primary,
            weight: tokens.primaryWeight,
            tabular: true,
          }),
          origin: ['50%', '50%'],
          animations: [
            {
              keyframes: 'pop',
              on: 'combo.increase',
              duration: `${pop.duration}ms`,
              easing: pop.easing,
            },
            ...(breakFlash !== 'plate' ? [flash] : []),
          ],
        },
        secondary: setText(tokens, {
          id: 'rest',
          text: comboRest(tokens),
          y: 0,
          size: tokens.ramp.secondary,
          weight: tokens.numberWeight,
          colour: inkMuted(tokens),
          tabular: true,
          ...(markPlace === 'accent-number' ? { maxWidth: REST_BESIDE_MARK, shrink: 'both' } : {}),
        }),
        ...(markPlace === 'accent-end'
          ? {
              after: [
                setText(tokens, {
                  id: 'mark',
                  text: comboMark,
                  y: 0,
                  size: tokens.ramp.secondary,
                  weight: tokens.numberWeight,
                  colour: 'theme.accent',
                }),
              ],
            }
          : {}),
        ...(markPlace === 'accent-number'
          ? {
              afterPrimary: [
                setText(tokens, {
                  id: 'mark',
                  text: comboMark,
                  y: 0,
                  size: tokens.ramp.primary,
                  weight: tokens.primaryWeight,
                  colour: 'theme.accent',
                }),
              ],
            }
          : {}),
        ...(breakFlash === 'plate' ? { plate: { animations: [flash] } } : {}),
        ...(burst === null
          ? {}
          : {
              numbers: { animations: [shakeAnimation(burst)] },
              over: [burstFrame(burst, { width, height }, tokens.counters.breakColour)],
            }),
      }),
    ),
  });
}

/** `nodes` marked while the combo's plate flashes, where the plate is what flashes. */
export function onFlashingPlate(breakFlash: unknown, nodes: StyleNode[]): StyleNode[] {
  return breakFlash === 'plate' ? nodes.map((node) => onChip(node, WHILE_FLASHING)) : nodes;
}

/** The pp so far and the pp the play would have as a full combo from here, both gliding. */

const PP_STONE_GAP = 4;

function ppStone(cut: number, width: number, height: number): StyleNode[] {
  const setting = {
    x0: CUT_INSET,
    y0: CUT_INSET,
    x1: width - CUT_INSET,
    y1: height - CUT_INSET,
    cut: { tr: cut, br: cut },
  };
  const inner = insetCut(cut, PP_STONE_GAP);
  const stone = {
    x0: PP_STONE_GAP,
    y0: PP_STONE_GAP,
    x1: width - PP_STONE_GAP,
    y1: height - PP_STONE_GAP,
    cut: { tr: inner, br: inner },
  };
  const sizes = { bright: 32, top: 3, bottom: 5, left: 7, lower: 13, right: 8, dark: 20 };
  return [
    gemSetting('gem-setting', setting, 'theme.accent'),
    ...gemStone('gem', stone, 'theme.accent', sizes),
  ];
}

export function ppSet(tokens: SetTokens): StylePackManifest {
  const { width, height } = boxAndPlace('pp').box;
  const { backing } = tokens;
  const gem = backing.kind === 'cut' ? ppStone(backing.cut, width, height) : undefined;
  const written = (text: StyleNode): StyleNode =>
    gem === undefined ? text : onGem(text, 'theme.accent');
  return setManifest(tokens, 'pp', {
    description: `The pp so far and the pp as a full combo from here ${placedFromHere(tokens.backing)}.`,
    ...boxAndPlace('pp'),
    params: [
      { key: 'fc', kind: 'boolean', label: 'Full combo pp', default: true },
      ...(gem === undefined ? [] : [GEM_FACETS_PARAM]),
    ],
    vars: {
      now: PP_GLIDE,
      fcNow: 'transition(pp.fcNow, 400ms, out-quint)',
    },
    root: counterRoot(tokens, {
      side: 'right',
      width,
      height,
      primary: written(
        setText(tokens, {
          id: 'value',
          text: "{var(--now) == null ? '—' : thousands(var(--now))}",
          y: 0,
          size: tokens.ramp.primary,
          weight: tokens.primaryWeight,
          tabular: true,
        }),
      ),
      secondary: written(
        setText(tokens, {
          id: 'rest',
          text: ppRest(tokens),
          y: 0,
          size: tokens.ramp.secondary,
          weight: tokens.numberWeight,
          colour: inkMuted(tokens),
          tabular: true,
        }),
      ),
      ...(gem === undefined ? {} : { stone: gem, stoneRoom: gemRoom('theme.accent', 216, 192) }),
      ...(tokens.counters.ppUnit === 'accent'
        ? {
            after: [
              setText(tokens, {
                id: 'mark',
                text: tokens.units.pp,
                y: 0,
                size: tokens.ramp.secondary,
                weight: tokens.numberWeight,
                colour: 'theme.accent',
              }),
            ],
          }
        : {}),
    }),
  });
}
