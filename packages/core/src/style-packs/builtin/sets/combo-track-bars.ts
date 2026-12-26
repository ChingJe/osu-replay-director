import { onChip } from '../shared.ts';
import type { StyleNode } from '../../types.ts';
import { brackets } from '../bracket-draw.ts';
import { CUT_COLOURS, cutPlate } from '../cut-draw.ts';
import { tickRow } from '../tick-scale.ts';
import { ALIVE, AT_BEST, BEST_SHOWN, FC_SHOWN, comboFill, share } from './combo-track-values.ts';
import type { DrawnTrack } from './combo-track-values.ts';
import { hexagon } from './hexagon.ts';
import { inkMuted, inkText, plateInk, readableOn, setLabel, slantedPlate } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type {
  TrackBlocks,
  TrackBracket,
  TrackCut,
  TrackLines,
  TrackPaper,
  TrackSlabs,
} from './track-token-types.ts';

const ACCENT = 'theme.accent';

const MARK_CONTRAST = 2;

function boxedFc(
  tokens: SetTokens,
  { x, y, text }: TrackBlocks['fc'],
  backing: StyleNode,
  label: { readonly colour: string; readonly fitsSpacing?: true },
): StyleNode {
  const tag = setLabel(tokens, { id: 'fc', text: 'FC', ...text, align: 'center', ...label });
  return {
    type: 'group',
    id: 'fc-tag',
    visible: FC_SHOWN,
    x,
    y,
    children: [
      backing,
      // Brackets fill nothing under the letters.
      backing.fill === undefined ? tag : onChip(tag),
    ],
  };
}

export function blocksTrack(tokens: SetTokens, shape: TrackBlocks): DrawnTrack {
  const { track, bestWidth, stub, fc } = shape;
  const atBest = `(${AT_BEST} ? ${bestWidth} : 0)`;
  return {
    numberMarkColour: ACCENT,
    fillColour: 'theme.text',
    nodes: [
      {
        type: 'rect',
        id: 'track',
        ...track,
        fill: readableOn('theme.text', tokens.palette.rest, { least: MARK_CONTRAST, keep: 0.15 }),
      },
      comboFill(track, 'theme.text'),
      {
        type: 'rect',
        id: 'cap',
        visible: `not (${FC_SHOWN})`,
        ...track,
        x: track.x + track.width,
        width: stub.width,
        fill: stub.fill,
      },
      {
        type: 'rect',
        id: 'notch',
        visible: BEST_SHOWN,
        ...track,
        x: `${track.x} + clamp(${share('combo.max')} * ${track.width} - ${atBest}, 0, ${track.width - bestWidth})`,
        width: bestWidth,
        fill: `${AT_BEST} ? theme.accent : theme.muted`,
      },
      boxedFc(
        tokens,
        fc,
        { type: 'rect', id: 'fc-plate', width: fc.width, height: fc.height, fill: ACCENT },
        { colour: plateInk(ACCENT, shape.ink), fitsSpacing: true },
      ),
    ],
  };
}

export function linesTrack(tokens: SetTokens, shape: TrackLines): DrawnTrack {
  const { track, now, best, end, fc } = shape;
  const right = track.x + track.width;
  const endWidth = `(${ALIVE} ? ${end.aliveWidth} : ${end.width})`;
  return {
    numberMarkColour: inkMuted(tokens),
    fillColour: inkText(tokens),
    rule: { y: shape.ruleY },
    nodes: [
      comboFill(track, inkText(tokens)),
      {
        type: 'rect',
        id: 'cap',
        x: `${right} - ${endWidth}`,
        y: track.y,
        width: endWidth,
        height: end.height,
        fill: `${ALIVE} ? theme.accent : ${inkMuted(tokens)}`,
      },
      {
        type: 'rect',
        id: 'notch',
        visible: `${BEST_SHOWN} and not (${AT_BEST})`,
        x: `min(${right - best.width}, ${track.x} + ${share('combo.max')} * ${track.width})`,
        y: track.y,
        width: best.width,
        height: best.height,
        fill: `alpha(${inkText(tokens)}, ${best.alpha})`,
      },
      {
        type: 'rect',
        id: 'now',
        x: `clamp(${track.x} + ${share('combo')} * ${track.width} - ${now.width / 2}, ${track.x}, ${right - now.width})`,
        y: track.y,
        width: now.width,
        height: now.height,
        fill: ACCENT,
      },
      setLabel(tokens, {
        id: 'fc',
        visible: FC_SHOWN,
        text: 'FC',
        ...fc,
        align: 'right',
        colour: ACCENT,
      }),
    ],
  };
}

export function slabsTrack(tokens: SetTokens, shape: TrackSlabs): DrawnTrack {
  const { chips, fc } = shape;
  const { count, pitch, gap, height, lean } = chips;
  const lit = (value: 'combo' | 'combo.max'): string => `ceil(${share(value)} * ${count})`;
  const bestNow = readableOn(chips.rest, 'theme.text', { least: MARK_CONTRAST });
  const isBest = `${BEST_SHOWN} and index == max(1, ${lit('combo.max')}) - 1`;
  return {
    numberMarkColour: ACCENT,
    fillColour: null,
    nodes: [
      {
        type: 'repeat',
        id: 'fill',
        count,
        max: count,
        item: {
          type: 'polygon',
          id: 'fill-chip',
          x: `${chips.x} + index * ${pitch}`,
          y: chips.y,
          points: [
            [lean, 0],
            [pitch + lean - gap, 0],
            [pitch - gap, height],
            [0, height],
          ],
          fill: `${isBest} ? (${AT_BEST} ? ${bestNow} : ${chips.best}) : index < ${lit('combo')} ? theme.accent : ${chips.rest}`,
        },
      },
      boxedFc(
        { ...tokens, shadow: null },
        fc,
        slantedPlate(tokens, {
          id: 'fc-plate',
          side: 'left',
          width: fc.width,
          height: fc.height,
          fill: ACCENT,
          lean: fc.lean,
        }),
        { colour: plateInk(ACCENT, shape.ink) },
      ),
    ],
  };
}

export function paperTrack(tokens: SetTokens, shape: TrackPaper): DrawnTrack {
  const { track, off, base, cap, secondInk, fc } = shape;
  const letters = (id: string, shift: number, colour: string): StyleNode =>
    setLabel(tokens, {
      id,
      visible: FC_SHOWN,
      text: 'FC',
      x: fc.x + shift,
      y: fc.y + shift,
      align: 'right',
      size: fc.size,
      weight: fc.weight,
      colour,
    });
  return {
    numberMarkColour: tokens.counters.unitInk ?? ACCENT,
    fillColour: ACCENT,
    nodes: [
      { type: 'rect', id: 'track', ...track, ...base, fill: 'theme.text' },
      {
        type: 'rect',
        id: 'best',
        visible: BEST_SHOWN,
        ...track,
        y: track.y + off,
        width: `${share('combo.max')} * ${track.width}`,
        fill: secondInk,
      },
      { ...comboFill(track, ACCENT), blend: 'multiply' },
      { type: 'rect', id: 'cap', ...cap, fill: 'theme.text' },
      letters('fc-under', fc.off, secondInk),
      { ...letters('fc', 0, ACCENT), blend: 'multiply', onChip: true },
    ],
  };
}

export function bracketTrack(tokens: SetTokens, shape: TrackBracket): DrawnTrack {
  const { track, edge, line, ticks, best, fc } = shape;
  const { y: ticksY, ...marks } = ticks;
  const bestX = `${track.x} + ${share('combo.max')} * ${track.width}`;
  const triangle = (depth: number): number[][] => [
    [-best.half, 0],
    [best.half, 0],
    [0, depth],
  ];
  return {
    numberMarkColour: inkMuted(tokens),
    fillColour: ACCENT,
    nodes: [
      {
        type: 'rect',
        id: 'track-edge',
        x: track.x - 1,
        y: track.y - 1,
        width: track.width + 2,
        height: track.height + 2,
        fill: edge.colour,
        opacity: edge.opacity,
        outlineEdge: { auto: true },
      },
      {
        type: 'rect',
        id: 'track',
        ...track,
        y: track.y + (track.height - line.height) / 2,
        ...line,
      },
      tickRow({
        id: 'ticks',
        itemId: 'scale-tick',
        ...marks,
        x: `${track.x} + index * ${(track.width - 1) / (ticks.count - 1)}`,
        y: String(ticksY),
      }),
      comboFill(track, ACCENT),
      {
        type: 'polygon',
        id: 'notch',
        visible: `${BEST_SHOWN} and not (${AT_BEST})`,
        x: bestX,
        y: best.y,
        points: triangle(best.depth),
        fill: edge.colour,
        stroke: { width: best.stroke, colour: 'theme.text', join: 'miter' },
      },
      {
        type: 'polygon',
        id: 'notch-now',
        visible: `${BEST_SHOWN} and ${AT_BEST}`,
        x: bestX,
        y: best.y - 0.5,
        points: triangle(best.depth + 0.5),
        fill: ACCENT,
      },
      boxedFc(
        tokens,
        fc,
        brackets('fc-frame', { width: fc.width, height: fc.height, arm: fc.arm }),
        {
          colour: ACCENT,
        },
      ),
    ],
  };
}

export function cutTrack(tokens: SetTokens, shape: TrackCut): DrawnTrack {
  const { track, tip, core, best, fc } = shape;
  const { x, y, width, height } = track;
  const reach = `max(${height}, ${share('combo')} * ${width})`;
  const { half, margin } = best;
  return {
    numberMarkColour: inkMuted(tokens),
    fillColour: null,
    nodes: [
      {
        type: 'polygon',
        id: 'track',
        x,
        y,
        points: hexagon(String(width), height, tip),
        fill: CUT_COLOURS.raised,
        stroke: { width: 1, colour: CUT_COLOURS.outline, join: 'miter' },
      },
      {
        type: 'polygon',
        id: 'fill',
        visible: '(combo ?? 0) > 0',
        x,
        y,
        points: hexagon(reach, height, tip),
        fill: ACCENT,
      },
      {
        type: 'rect',
        id: 'fill-core',
        visible: `(combo ?? 0) > 0 and ${reach} > ${2 * core.inset + 4}`,
        x: x + core.inset,
        y: y + (height - core.height) / 2,
        width: `${reach} - ${2 * core.inset}`,
        height: core.height,
        fill: CUT_COLOURS.light,
        opacity: core.alpha,
      },
      {
        type: 'polygon',
        id: 'notch',
        visible: BEST_SHOWN,
        x: `${x} + max(${margin}, ${share('combo.max')} * ${width} - ${margin})`,
        y: y + height / 2,
        points: [
          [0, -half],
          [half, 0],
          [0, half],
          [-half, 0],
        ],
        fill: `${AT_BEST} ? theme.text : ${CUT_COLOURS.dim}`,
        stroke: {
          width: best.stroke,
          colour: `${AT_BEST} ? theme.surface : ${CUT_COLOURS.light}`,
          join: 'miter',
        },
      },
      boxedFc(
        tokens,
        fc,
        cutPlate('fc-plate', {
          width: fc.width,
          height: fc.height,
          cut: fc.cut,
          fill: ACCENT,
          line: null,
        }),
        { colour: plateInk(ACCENT, shape.ink) },
      ),
    ],
  };
}
