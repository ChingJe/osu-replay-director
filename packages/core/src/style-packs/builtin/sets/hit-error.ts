import type { StyleNode, StylePackManifest, StyleParam } from '../../types.ts';
import { READY, hitWindowVars, windowShare } from '../shared.ts';
import { brackets } from '../bracket-draw.ts';
import { insetBy } from '../edge-draw.ts';
import { edgeRoom } from '../line-edges.ts';
import {
  bracketCountParts,
  bracketMean,
  bracketMeanTick,
  bracketUrParts,
} from './bracket-hit-error.ts';
import { cutEdge, cutPlate } from '../cut-draw.ts';
import { boxAndPlace } from './geometry.ts';
import { VERTICAL, VERTICAL_HIT_ERROR, verticalPlace } from './vertical/geometry.ts';
import { hexBands, hexMeanTick } from './hex-hit-error.ts';
import {
  paperCountParts,
  paperHitErrorPlate,
  paperMean,
  paperMeanTick,
  paperUrParts,
} from './paper-hit-error.ts';
import {
  baselineDrop,
  inkText,
  readableOn,
  setLabel,
  setManifest,
  setText,
} from './tokens.ts';
import type { HitErrorPaper } from './paper-token-types.ts';
import type { SetTokens } from './token-types.ts';
import type { HitErrorBracket, HitErrorHex } from './hit-error-token-types.ts';

/**
 * The colour of a count's label for a judgement `colour`: with a dark ink (a light background)
 * the set's mix of it with the ink, with a light ink the colour as it is. The share of the ink
 * falls from `labelInk` for a black ink to 0 at a luminance of 0.5, so the ink in the default
 * light theme leaves the judgement colours exactly as they are.
 */
export function labelColour(tokens: SetTokens, colour: string): string {
  // A ring in the surface colour shows letters only where they stand out from the surface.
  if (tokens.outline?.colour === 'theme.surfaceSolid') {
    const read = readableOn('theme.surfaceSolid', colour, { keep: 0.5 });
    return `(luma(theme.surfaceSolid) > 0.179 ? ${read} : ${colour})`;
  }
  const { labelInk } = tokens.hitError;
  if (labelInk === 0) return colour;
  const ink = inkText(tokens);
  return `mix(${colour}, ${ink}, ${labelInk} * clamp(1 - 2 * luma(${ink}), 0, 1))`;
}

/** The gap between the name and the number of a count, px. */
const COUNT_GAP = 6;

/** The cells of the count row, by the id of their node. */
type CountId = 'ok' | 'meh' | 'miss' | 'break';

/** The share of its room the name of the misses, the longest, keeps beside four digits or more. */
const LONG_MISS_NAME = 0.7;

/** What one cell of the count row shows. */
interface CountSpec {
  readonly id: CountId;
  readonly label: string;
  readonly value: string;
  readonly colour: string;
  readonly visible?: string;
  /** How wide the name is, in em of its size (a little more than its widest letters take). */
  readonly labelEm: number;
}

/**
 * What a kind of bar draws that the other kinds draw otherwise: the parts of a cell of the count
 * row and of the unstable rate, the mean and its tick, and whether the cells are told apart by
 * dividers.
 */
interface BarParts {
  readonly countGap: number;
  readonly urGap: number;
  readonly dividers: boolean;
  count(spec: CountSpec & { readonly labelRoom: string; readonly nameShare: string }): StyleNode[];
  unstableRate(id: string, y: number, align: 'start' | 'center'): StyleNode[];
  mean(x: number): StyleNode;
  meanTick(at: string): StyleNode;
}

/** The kind of bar of `tokens` as a set of parts. */
function barParts(tokens: SetTokens): BarParts {
  const { bar } = tokens.hitError;
  if (bar.kind === 'paper') return paperParts(tokens, bar);
  if (bar.kind === 'bracket') return bracketParts(tokens, bar);
  if (bar.kind === 'hex') return hexParts(tokens, bar);
  return plainParts(tokens);
}

function paperParts(tokens: SetTokens, bar: HitErrorPaper): BarParts {
  return {
    countGap: COUNT_GAP,
    urGap: 8,
    dividers: true,
    count: (spec) => paperCountParts(tokens, bar, spec),
    unstableRate: (id, _y, align) =>
      paperUrParts(tokens, bar, id, align === 'center' ? bar.ur.free : bar.ur.panel),
    mean: () => paperMean(tokens, bar),
    meanTick: (at) =>
      paperMeanTick(bar, { visible: 'var(--average) and hitError.average != null', at }),
  };
}

function bracketParts(tokens: SetTokens, bar: HitErrorBracket): BarParts {
  return {
    countGap: bar.count.gap,
    urGap: bar.ur.gap,
    dividers: false,
    count: (spec) => bracketCountParts(tokens, bar, spec),
    unstableRate: (id, y) => bracketUrParts(tokens, bar, id, y),
    mean: (x) => bracketMean(tokens, bar, x),
    meanTick: (at) => bracketMeanTick(bar, at),
  };
}

/** The plain parts with a diamond for the mean error. */
function hexParts(tokens: SetTokens, bar: HitErrorHex): BarParts {
  return {
    ...plainParts(tokens),
    meanTick: (at) => hexMeanTick(bar, at, tokens.palette.mean),
  };
}

function plainParts(tokens: SetTokens): BarParts {
  const { secondary, label } = tokens.ramp;
  return {
    countGap: COUNT_GAP,
    urGap: 8,
    dividers: true,
    count: (spec) => [
      // The name and the number share the cell (with the gap between them); both shrink evenly
      // when a count has more digits than the cell has room for, so that it does not cross
      // the line to the next cell.
      setLabel(tokens, {
        id: `${spec.id}-label`,
        text: spec.label,
        y: tokens.hitError.countY + baselineDrop(secondary, label),
        colour: spec.colour,
        maxWidth: spec.labelRoom,
        shrink: 'both',
      }),
      setText(tokens, {
        id: `${spec.id}-value`,
        text: `{${spec.value}}`,
        y: tokens.hitError.countY,
        size: secondary,
        weight: tokens.numberWeight,
        colour: tokens.hitError.countInk === 'judgement' ? spec.colour : inkText(tokens),
        tabular: true,
        maxWidth: `var(--cellWidth) - ${COUNT_GAP} - ${spec.labelRoom}`,
        shrink: 'both',
      }),
    ],
    unstableRate: (id, y) => [
      setLabel(tokens, { id: `${id}-label`, text: 'UR', y: y + baselineDrop(secondary, label) }),
      setText(tokens, {
        id: `${id}-value`,
        text: "{hitError.unstableRate == null ? '—' : fixed(hitError.unstableRate, 2)}",
        y,
        size: secondary,
        weight: tokens.numberWeight,
        tabular: true,
      }),
    ],
    mean: (x) =>
      setLabel(tokens, {
        id: 'mean',
        visible: 'var(--average) and hitError.average != null',
        text: "{(hitError.average >= 0 ? '+' : '') + fixed(hitError.average, 1)} ms",
        x,
        y: tokens.hitError.headerY + 1.5,
        align: 'right',
      }),
    meanTick: (at) => ({
      type: 'rect',
      id: 'mean-tick',
      visible: 'var(--average) and hitError.average != null',
      x: `${at} - 1.5`,
      y: 'var(--barY) - 4',
      width: 3,
      height: 'var(--barHeight) + 8',
      fill: tokens.palette.mean,
    }),
  };
}

/** A cell of the count row: its name and its number in `colour`, centred in the cell. */
function countCell(tokens: SetTokens, index: number, spec: CountSpec): StyleNode {
  const { label } = tokens.ramp;
  // The name keeps what it needs and the number the rest of the cell, so that each is shrunk by
  // about the same share when a count has more digits than the cell has room for.
  const nameShare = spec.id === 'miss' ? `(${spec.value} >= 1000 ? ${LONG_MISS_NAME} : 1)` : '1';
  const labelRoom = `${Math.ceil(label * spec.labelEm)} * ${nameShare}`;
  const parts = barParts(tokens);
  return {
    type: 'group',
    id: spec.id,
    ...(spec.visible === undefined ? {} : { visible: spec.visible }),
    x: `var(--x0) + ${index} * var(--cellWidth)`,
    width: 'var(--cellWidth)',
    layout: { direction: 'row', gap: parts.countGap, align: 'center' },
    children: parts.count({ ...spec, labelRoom, nameShare }),
  };
}

/**
 * A thin line between two cells of the count row, centred on the cell edge. `width` is the plain
 * look's (2 before the neutral count); a look on paper draws its rule's width on every divider.
 */
function divider(tokens: SetTokens, index: number, width: number, visible?: string): StyleNode {
  const { bar, countY } = tokens.hitError;
  const rule = bar.kind === 'paper' ? bar.count.rule : null;
  const drawn = rule === null ? width : rule.width;
  return {
    type: 'rect',
    id: `divider-${index}`,
    ...(visible === undefined ? {} : { visible }),
    x: `var(--x0) + ${index} * var(--cellWidth) - ${drawn / 2}`,
    y: rule === null ? countY - 7 : rule.y,
    width: drawn,
    height: rule === null ? 14 : rule.height,
    fill: rule === null ? tokens.palette.divider : rule.colour,
  };
}

/**
 * The nodes that show the unstable rate: its label and number side by side, from `x` or centred
 * on it. (The value itself comes from `unstableRate` in `core/src/hud/hud-values.ts`; this only draws it.)
 */
function unstableRateRow(
  tokens: SetTokens,
  id: string,
  y: number,
  x: number,
  align: 'start' | 'center',
): StyleNode {
  const parts = barParts(tokens);
  return {
    type: 'group',
    id,
    visible: 'var(--ur)',
    x,
    width: align === 'center' ? 'var(--bw)' : boxAndPlace('hitError').box.width,
    layout: { direction: 'row', gap: parts.urGap, align },
    children: parts.unstableRate(id, y, align),
  };
}

/** A tick of the bar at `at` (an expression, the bar's x for a hit), `width` px wide. */
function tick(id: string, at: string, colour: string, width = 1, overhang = 0): StyleNode {
  return {
    type: 'rect',
    id,
    x: at,
    y: overhang === 0 ? 'var(--barY)' : `var(--barY) - ${overhang}`,
    width,
    height: overhang === 0 ? 'var(--barHeight)' : `var(--barHeight) + ${2 * overhang}`,
    fill: colour,
  };
}

/**
 * A tick at the edge of each window, on either side, in the colour `colours` gives for it (the
 * outer ticks, of the 50 window, stand against the bar's ends, inside it).
 */
function windowTicks(
  colours: { readonly great: string; readonly ok: string; readonly meh: string },
  width: number,
  overhang = 0,
): StyleNode[] {
  const middle = 'var(--x0) + var(--half)';
  const inside = width / 2;
  return [
    tick('tick-50-early', 'var(--x0)', colours.meh, width, overhang),
    tick('tick-100-early', `${middle} - var(--w100) - ${inside}`, colours.ok, width, overhang),
    tick('tick-300-early', `${middle} - var(--w300) - ${inside}`, colours.great, width, overhang),
    tick('tick-300-late', `${middle} + var(--w300) - ${inside}`, colours.great, width, overhang),
    tick('tick-100-late', `${middle} + var(--w100) - ${inside}`, colours.ok, width, overhang),
    tick('tick-50-late', `var(--x0) + var(--bw) - ${width}`, colours.meh, width, overhang),
  ];
}

/**
 * The hit windows along the bar: the three bands with the 50's under the 100's under the 300's,
 * or a line with a tick at the edge of each window (the outer ticks are the bar's ends).
 */
function windowBar(tokens: SetTokens): StyleNode[] {
  const { bar } = tokens.hitError;
  const half = 'var(--half)';
  if (bar.kind === 'bracket') {
    return [
      {
        type: 'rect',
        id: 'line',
        x: 'var(--x0)',
        y: `var(--barY) + (var(--barHeight) - ${bar.thickness}) / 2`,
        width: 'var(--bw)',
        height: bar.thickness,
        fill: bar.line,
      },
      ...windowTicks(
        {
          great: 'theme.judgement.great',
          ok: 'theme.judgement.ok',
          meh: 'theme.judgement.meh',
        },
        1,
        bar.overhang,
      ),
    ];
  }
  if (bar.kind === 'line') {
    return [
      {
        type: 'rect',
        id: 'line',
        x: 'var(--x0)',
        y: `var(--barY) + (var(--barHeight) - ${bar.thickness}) / 2`,
        width: 'var(--bw)',
        height: bar.thickness,
        fill: bar.line,
      },
      ...windowTicks({ great: bar.tick, ok: bar.tick, meh: bar.tick }, 1),
    ];
  }
  if (bar.kind === 'ticks') {
    return [
      {
        type: 'rect',
        id: 'base',
        x: 'var(--x0)',
        y: `var(--barY) + var(--barHeight) - ${bar.base.height}`,
        width: 'var(--bw)',
        height: bar.base.height,
        fill: bar.base.colour,
      },
      ...windowTicks(bar, bar.width),
    ];
  }
  if (bar.kind === 'hex') return hexBands();
  return [
    {
      type: 'rect',
      id: 'band-50',
      x: 'var(--x0)',
      y: 'var(--barY)',
      width: 'var(--bw)',
      height: 'var(--barHeight)',
      fill: 'theme.judgement.meh',
    },
    {
      type: 'rect',
      id: 'band-100',
      x: `var(--x0) + ${half} - var(--w100)`,
      y: 'var(--barY)',
      width: '2 * var(--w100)',
      height: 'var(--barHeight)',
      fill: 'theme.judgement.ok',
    },
    {
      type: 'rect',
      id: 'band-300',
      x: `var(--x0) + ${half} - var(--w300)`,
      y: 'var(--barY)',
      width: '2 * var(--w300)',
      height: 'var(--barHeight)',
      fill: 'theme.judgement.great',
    },
  ];
}

/** What the panel stands on: the plate under its rule in the accent, or the thin rule alone. */
export function panelBacking(
  tokens: SetTokens,
  width: number,
  height: number | string,
  room: number | string = 0,
): StyleNode[] {
  const { backing } = tokens;
  if (backing.kind === 'rule') {
    const rule: StyleNode = {
      type: 'rect',
      id: 'rule',
      height: backing.thickness,
      fill: backing.colour,
    };
    return [
      room === 0
        ? { ...rule, width }
        : { ...rule, x: room, y: room, width: `${width} - 2 * ${room}` },
    ];
  }
  if (backing.kind === 'paper') return [];
  if (backing.kind === 'cut') {
    return [
      cutPlate('plate', { width, height, cut: backing.cut, fill: 'theme.surface' }),
      cutEdge('plate-edge', { cut: backing.cut }),
    ];
  }
  if (backing.kind === 'bracket') {
    return [
      brackets(
        'frame',
        insetBy(
          {
            width,
            height,
            arm: backing.arm,
            stroke: backing.stroke,
            colour: backing.colour,
          },
          room,
        ),
      ),
    ];
  }
  return [
    { type: 'rect', id: 'plate', width, height, fill: 'theme.surface' },
    { type: 'rect', id: 'rule', width, height: backing.rule, fill: 'theme.accent' },
  ];
}

/**
 * Everything of the bottom centre in one module: the unstable rate and the mean error, a bar of
 * the hit windows with a tick for each recent hit and one for the mean, and the counts of 100s,
 * 50s, misses and slider breaks in their colours. With the panel on they stand under the set's
 * backing (a plate, or a rule); with it off, on nothing, with the unstable rate above the bar.
 */
export function hitErrorSet(tokens: SetTokens): StylePackManifest {
  const { height } = boxAndPlace('hitError').box;
  return setManifest(tokens, 'hitError', {
    description: 'The unstable rate, the hit error bar and the counts of 100s, 50s and misses.',
    ...boxAndPlace('hitError'),
    params: hitErrorParams(true),
    vars: hitErrorVars(tokens),
    root: [hitErrorNode(tokens, height, 0)],
  });
}

/** How much lower the module is without the row of the counts at its foot. */
const COUNTS_ROW = 14;

/** The hit error for vertical videos, whose counts have a style of their own beside it. */
export function verticalHitErrorSet(tokens: SetTokens): StylePackManifest {
  const { box } = boxAndPlace('hitError');
  const { x, y, width } = VERTICAL_HIT_ERROR;
  const scale = width / box.width;
  const own = tokens.edges?.hitError;
  const edge = own === undefined || 'plate' in own ? undefined : { ...own, scale };
  return setManifest(
    tokens,
    'hitError',
    {
      description:
        'The unstable rate and the hit error bar, as wide as the counters of a vertical video.',
      ...verticalPlace({ x, y, width, height: box.height * scale }),
      params: hitErrorParams(false),
      vars: {
        ...hitErrorVars(tokens, edgeRoom(edge)),
        panelHeight: `var(--counts) ? ${box.height} : ${box.height - COUNTS_ROW}`,
      },
      root: [
        {
          type: 'group',
          id: 'drawn',
          // It ends where the counters under it begin, with the row of the counts or without.
          y: `(${box.height} - var(--panelHeight)) * ${scale}`,
          width: box.width,
          height: box.height,
          origin: [0, 0],
          scale,
          children: [hitErrorNode(tokens, 'var(--panelHeight)', edgeRoom(edge))],
        },
      ],
    },
    { ...VERTICAL, edge },
  );
}

function hitErrorParams(counts: boolean): StyleParam[] {
  return [
    { key: 'panel', kind: 'boolean', label: 'Panel', default: true },
    { key: 'ur', kind: 'boolean', label: 'Unstable rate', default: true },
    { key: 'average', kind: 'boolean', label: 'Mean error', default: true },
    { key: 'counts', kind: 'boolean', label: 'Counts', default: counts },
    {
      key: 'sliderBreaks',
      kind: 'boolean',
      label: 'Slider breaks',
      default: true,
      enabledIf: 'var(--counts)',
    },
  ];
}

/** `room` is left at the box's sides with the panel off, for the edge of a style that draws one. */
function hitErrorVars(tokens: SetTokens, room = 0): Record<string, string> {
  const { width } = boxAndPlace('hitError').box;
  const { padding, panelBar, freeBar, bar } = tokens.hitError;
  const off = bar.kind === 'paper' ? bar.off : 0;
  return {
    // Where the bar starts and how wide it is: inside the panel's padding, or the box's width.
    x0: `var(--panel) ? ${padding} : ${room}`,
    bw: `var(--panel) ? ${width - off - 2 * padding} : ${width - 2 * room}`,
    half: 'var(--bw) / 2',
    barY: `var(--panel) ? ${panelBar.y} : ${freeBar.y}`,
    barHeight: `var(--panel) ? ${panelBar.height} : ${freeBar.height}`,
    cells: 'var(--sliderBreaks) ? 4 : 3',
    cellWidth: 'var(--bw) / var(--cells)',
    ...hitWindowVars('var(--half)'),
  };
}

function hitErrorNode(tokens: SetTokens, height: number | string, room: number): StyleNode {
  const { width, height: whole } = boxAndPlace('hitError').box;
  const { padding, headerY, freeBar } = tokens.hitError;
  const half = 'var(--half)';
  const barX = (share: string): string => `var(--x0) + ${half} * (1 + ${share})`;
  const paper = tokens.hitError.bar.kind === 'paper' ? tokens.hitError.bar : null;
  const meanAt = barX(windowShare('(hitError.average ?? 0)'));
  const parts = barParts(tokens);
  return {
    type: 'group',
    id: 'known',
    visible: READY,
    width,
    height: whole,
    children: [
      {
        type: 'group',
        id: 'panel',
        visible: 'var(--panel)',
        width,
        height: whole,
        children: [
          ...(paper === null
            ? panelBacking(tokens, width, height, room)
            : [paperHitErrorPlate(paper, width, height)]),
          unstableRateRow(tokens, 'ur', headerY, padding, 'start'),
          parts.mean(width - padding),
        ],
      },
      {
        ...unstableRateRow(tokens, 'ur-free', freeBar.unstableRateY, 0, 'center'),
        visible: 'var(--ur) and not var(--panel)',
      },
      ...windowBar(tokens),
      {
        type: 'repeat',
        id: 'marks',
        each: 'hitError.marks',
        max: 50,
        item: {
          type: 'rect',
          x: `${barX(windowShare('item.offset'))} - 1`,
          y: 'var(--barY) - 2',
          width: 2,
          height: 'var(--barHeight) + 4',
          fill: paper === null ? tokens.palette.mark : paper.mark,
          opacity: '1 - item.fade',
        },
      },
      parts.meanTick(meanAt),
      {
        type: 'group',
        id: 'counts',
        visible: 'var(--counts)',
        children: [
          ...(parts.dividers
            ? [
                divider(tokens, 1, 1),
                divider(tokens, 2, 1),
                divider(tokens, 3, 2, 'var(--sliderBreaks)'),
              ]
            : []),
          countCell(tokens, 0, {
            id: 'ok',
            label: '100',
            labelEm: 2.1,
            value: 'count.ok',
            colour: labelColour(tokens, 'theme.judgement.ok'),
          }),
          countCell(tokens, 1, {
            id: 'meh',
            label: '50',
            labelEm: 1.5,
            value: 'count.meh',
            colour: labelColour(tokens, 'theme.judgement.meh'),
          }),
          countCell(tokens, 2, {
            id: 'miss',
            label: 'Miss',
            labelEm: 2.8,
            value: 'count.miss',
            colour: labelColour(tokens, 'theme.judgement.miss'),
          }),
          countCell(tokens, 3, {
            id: 'break',
            label: 'SB',
            labelEm: 1.7,
            value: 'count.sliderBreak',
            colour: tokens.palette.neutral,
            visible: 'var(--sliderBreaks)',
          }),
        ],
      },
    ],
  };
}
