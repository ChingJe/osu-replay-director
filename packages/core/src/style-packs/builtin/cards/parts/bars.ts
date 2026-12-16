/**
 * The bars of CS, AR, OD and HP: the figure under the play's mods fills a track, with a white
 * tick at the figure without them (only where the mods change it), the time or size it stands
 * for at the left of the bar and the figure at its right.
 */

import type { StyleNode } from '../../../types.ts';
import type { BarTokens } from '../tokens.ts';
import { RULE_COLOUR, ACCENT, cornerRadius, inkOn, num } from '../expr.ts';
import type { Timing } from '../motion.ts';
import { cardText, unhandled } from './common.ts';
import type { PartContext } from './common.ts';

export interface BarSpec {
  readonly id: string;
  /** The width of the label and the bar together. */
  readonly width: number;
  /** The name of the figure (`AR`). */
  readonly name: string;
  /** The raw value, its text and, if it has one, the text of what it stands for (`400 ms`). */
  readonly value: string;
  readonly text: string;
  readonly detail?: string;
  /** The value without the play's mods. */
  readonly base: string;
  /** The value the bar is full at. */
  readonly full: number;
  /** The colour of the bar (an expression or `#rrggbb`). */
  readonly colour: string;
  /** The fill and the figures count up from this timing. */
  readonly fill: Timing;
}

/** How far the fill must reach for the text at the left to stand on it. */
const DETAIL_REACH = 120;
/** The figure's distance from the end of the track. */
const FIGURE_MARGIN = 14;
/** How wide a glyph of the figure is at most, as px at its size, and the padding of its plate. */
const FIGURE_GLYPH = 15;
const FIGURE_PADDING = 8;
/** The plate of the figure keeps this far from the top and the bottom of the track, so the base tick shows above and below it. */
const PLATE_INSET = 5;
const PLATE_ALPHA = 0.82;

/** A difference in the base value that is more than rounding. */
const SHOWN_DIFFERENCE = 0.005;

/** What the bar of one style is drawn from. */
interface BarParts {
  readonly context: PartContext;
  readonly spec: BarSpec;
  readonly style: BarTokens;
  /** The expression of how far the fill has come, from 0 to 1. */
  readonly progress: string;
  /** The share of the bar that `value` (an expression) fills. */
  readonly share: (value: string) => string;
  /** Whether the base value differs from the value, as an expression. */
  readonly differs: string;
  readonly height: number;
}

/** The nodes of the bar of `spec` at the origin of their group. */
export function attributeBar(context: PartContext, spec: BarSpec): StyleNode[] {
  const style = context.tokens.bars;
  const parts: BarParts = {
    context,
    spec,
    style,
    progress: context.motions.progress(spec.fill),
    share: (value) => `clamp(${value} / ${num(spec.full)}, 0, 1)`,
    differs: `${spec.base} != null and abs(${spec.base} - ${spec.value}) > ${SHOWN_DIFFERENCE}`,
    height: style.height,
  };
  switch (style.kind) {
    case 'fill':
      return fillBar(parts);
    case 'block':
      return blockBar(parts);
    case 'thin':
      return thinBar(parts);
    case 'chips':
      return chipsBar(parts);
    default:
      return unhandled('bars', style.kind);
  }
}

/** A label, then a rounded track with a coloured fill and a white tick for the base value. */
function fillBar({
  context,
  spec,
  style,
  progress,
  share,
  differs,
  height,
}: BarParts): StyleNode[] {
  const { tokens, motions } = context;
  const track = spec.width - style.labelWidth;
  const fillWidth = `${num(track)} * ${share(spec.value)} * ${progress}`;
  // The figure always stands at the same place, the end of the track, so the four bars line up.
  // It sits on a plate of the card's surface, drawn over the fill, the dim remainder and the base
  // tick alike, so that it reads whatever lies under it.
  const atEnd = num(track - FIGURE_MARGIN);
  const plateWidth = `length(${spec.text} ?? '') * ${FIGURE_GLYPH} + ${2 * FIGURE_PADDING}`;
  const plateHeight = height - 2 * PLATE_INSET;
  return [
    cardText(context, {
      id: `${spec.id}-name`,
      text: spec.name,
      y: num(height / 2),
      valign: 'middle',
      size: 28,
      weight: 700,
      colour: 'theme.text',
    }),
    {
      type: 'group',
      id: `${spec.id}-track`,
      x: style.labelWidth,
      y: 0,
      width: track,
      height,
      clip: true,
      radius: cornerRadius(tokens, style.radiusCap),
      children: [
        {
          type: 'rect',
          id: `${spec.id}-empty`,
          width: track,
          height,
          fill: `alpha(${spec.colour}, 0.22)`,
        },
        { type: 'rect', id: `${spec.id}-fill`, width: fillWidth, height, fill: spec.colour },
        {
          type: 'rect',
          id: `${spec.id}-base`,
          visible: differs,
          x: `${num(track)} * ${share(spec.base)} - 2`,
          width: 4,
          height,
          fill: '#ffffff',
          opacity: progress,
        },
        ...(spec.detail === undefined
          ? []
          : [
              cardText(context, {
                id: `${spec.id}-detail`,
                text: `{${spec.detail}}`,
                x: 14,
                y: num(height / 2),
                valign: 'middle',
                size: 22,
                weight: 800,
                // Dark on the fill, light where the fill is too short to reach under it.
                colour: `${fillWidth} > ${DETAIL_REACH} ? (${inkOn(spec.colour)}) : theme.text`,
                flat: true,
                extra: { opacity: progress },
              }),
            ]),
        {
          type: 'rect',
          id: `${spec.id}-figure-plate`,
          x: `${atEnd} + ${FIGURE_PADDING} - (${plateWidth})`,
          y: PLATE_INSET,
          width: plateWidth,
          height: plateHeight,
          radius: cornerRadius(tokens, Math.min(style.radiusCap, plateHeight / 2)),
          fill: `alpha(theme.surfaceSolid, ${PLATE_ALPHA})`,
        },
        cardText(context, {
          id: `${spec.id}-figure`,
          text: motions.count(spec.text, spec.fill),
          x: atEnd,
          y: num(height / 2),
          align: 'right',
          valign: 'middle',
          size: 24,
          weight: 900,
          colour: 'theme.text',
          font: 'numbers',
          flat: true,
        }),
      ],
    },
  ];
}

/** A label block, a black track with a white fill, and the figure on an accent block. */
function blockBar({
  context,
  spec,
  style,
  progress,
  share,
  differs,
  height,
}: BarParts): StyleNode[] {
  const { motions, tokens } = context;
  const { paper } = tokens;
  const figure = 96;
  const track = spec.width - style.labelWidth - figure;
  const inner = track - 8;
  // A bar on paper has the label and the figure on blocks of the second ink, the track a plate of
  // paper with the second ink beside it, and the fill and the base tick in the accent and the text.
  const ink = {
    label: paper === undefined ? 'mix(theme.surfaceSolid, theme.text, 0.1)' : paper.secondInk,
    name: paper === undefined ? spec.colour : 'theme.surfaceSolid',
    track: paper === undefined ? '#000000' : 'theme.surfaceSolid',
    fill: paper === undefined ? 'theme.text' : ACCENT,
    base: paper === undefined ? ACCENT : 'theme.text',
    detail: paper === undefined ? 'theme.surfaceSolid' : 'theme.text',
    figureBlock: paper === undefined ? ACCENT : paper.secondInk,
    figure: paper === undefined ? inkOn(ACCENT) : 'theme.surfaceSolid',
  };
  return [
    {
      type: 'rect',
      id: `${spec.id}-label`,
      width: style.labelWidth - 4,
      height,
      fill: ink.label,
    },
    cardText(context, {
      id: `${spec.id}-name`,
      text: spec.name,
      x: num((style.labelWidth - 4) / 2),
      y: num(height / 2),
      align: 'center',
      valign: 'middle',
      size: 22,
      weight: 800,
      colour: ink.name,
      flat: true,
      caption: true,
    }),
    ...(paper === undefined
      ? []
      : [
          {
            type: 'rect',
            id: `${spec.id}-ink`,
            x: style.labelWidth + paper.beatmap.bars.off,
            y: paper.beatmap.bars.off,
            width: track,
            height,
            fill: paper.secondInk,
          } satisfies StyleNode,
        ]),
    {
      type: 'rect',
      id: `${spec.id}-track`,
      x: style.labelWidth,
      width: track,
      height,
      fill: ink.track,
    },
    {
      type: 'rect',
      id: `${spec.id}-fill`,
      x: style.labelWidth + 4,
      y: 4,
      width: `${num(inner)} * ${share(spec.value)} * ${progress}`,
      height: height - 8,
      fill: ink.fill,
    },
    {
      type: 'rect',
      id: `${spec.id}-base`,
      visible: differs,
      x: `${num(style.labelWidth + 4)} + ${num(inner)} * ${share(spec.base)} - 2`,
      width: 4,
      height,
      fill: ink.base,
      opacity: progress,
    },
    ...(spec.detail === undefined
      ? []
      : [
          cardText(context, {
            id: `${spec.id}-detail`,
            text: `{${spec.detail}}`,
            x: style.labelWidth + 14,
            y: num(height / 2),
            valign: 'middle',
            size: 22,
            weight: 800,
            colour: ink.detail,
            flat: true,
            extra: { opacity: progress },
          }),
        ]),
    {
      type: 'rect',
      id: `${spec.id}-figure-block`,
      x: style.labelWidth + track,
      width: figure,
      height,
      fill: ink.figureBlock,
    },
    cardText(context, {
      id: `${spec.id}-figure`,
      text: motions.count(spec.text, spec.fill),
      x: num(style.labelWidth + track + figure / 2),
      y: num(height / 2),
      align: 'center',
      valign: 'middle',
      size: 26,
      weight: 800,
      colour: ink.figure,
      font: 'numbers',
      flat: true,
    }),
  ];
}

/** The name over a hairline track with a thin fill; the figure large and light at the right. */
function thinBar({ context, spec, progress, share, differs }: BarParts): StyleNode[] {
  const { motions } = context;
  const lift = 22;
  return [
    cardText(context, {
      id: `${spec.id}-name`,
      text: spec.name,
      y: lift - 8,
      size: 20,
      weight: 500,
      colour: spec.colour,
      flat: true,
      caption: true,
    }),
    cardText(context, {
      id: `${spec.id}-figure`,
      text: motions.count(spec.text, spec.fill),
      x: num(spec.width),
      y: 0,
      align: 'right',
      size: 40,
      weight: 300,
      colour: 'theme.text',
      font: 'numbers',
      flat: true,
    }),
    ...(spec.detail === undefined
      ? []
      : [
          cardText(context, {
            id: `${spec.id}-detail`,
            text: `{${spec.detail}}`,
            x: num(spec.width - 130),
            y: lift - 6,
            align: 'right',
            size: 18,
            weight: 500,
            colour: 'theme.muted',
            flat: true,
            caption: true,
            extra: { opacity: progress },
          }),
        ]),
    {
      type: 'rect',
      id: `${spec.id}-track`,
      y: lift + 32,
      width: spec.width,
      height: 1,
      fill: RULE_COLOUR,
    },
    {
      type: 'rect',
      id: `${spec.id}-fill`,
      y: lift + 31,
      width: `${num(spec.width)} * ${share(spec.value)} * ${progress}`,
      height: 3,
      fill: 'theme.text',
    },
    {
      type: 'rect',
      id: `${spec.id}-base`,
      visible: differs,
      x: `${num(spec.width)} * ${share(spec.base)}`,
      y: lift + 22,
      width: 2,
      height: 20,
      fill: ACCENT,
      opacity: progress,
    },
  ];
}

/** Twenty slanted chips, lit up to the value; the one at the value before the mods is outlined. */
function chipsBar({ context, spec, style, progress, share, differs }: BarParts): StyleNode[] {
  const { motions } = context;
  const chips = 20;
  const lead = style.labelWidth;
  const tail = 190;
  const cell = (spec.width - lead - tail) / chips;
  const lean = 7;
  const lit = `(index + 0.5) / ${chips} <= ${share(spec.value)} * ${progress}`;
  const shape = [
    [lean, 0],
    [num(cell - 5), 0],
    [num(cell - 5 - lean), 36],
    [0, 36],
  ];
  return [
    cardText(context, {
      id: `${spec.id}-name`,
      text: spec.name,
      y: 2,
      size: 30,
      weight: 900,
      colour: 'theme.text',
      font: 'display',
    }),
    {
      type: 'repeat',
      id: `${spec.id}-chips`,
      count: String(chips),
      max: chips,
      x: lead,
      y: 4,
      width: 0,
      height: 0,
      item: {
        type: 'group',
        id: `${spec.id}-chip`,
        x: `index * ${num(cell)}`,
        width: 0,
        height: 0,
        children: [
          {
            type: 'polygon',
            id: `${spec.id}-lit`,
            points: shape,
            fill: `${lit} ? ${spec.colour} : alpha(#ffffff, 0.09)`,
          },
          {
            type: 'polygon',
            id: `${spec.id}-mark`,
            visible: `${differs} and abs((index + 0.5) / ${chips} - ${share(spec.base)}) < ${0.5 / chips}`,
            points: shape,
            close: 'path',
            fill: 'alpha(#ffffff, 0)',
            stroke: { width: 3, colour: '#ffffff' },
          },
        ],
      },
    },
    cardText(context, {
      id: `${spec.id}-figure`,
      text: motions.count(spec.text, spec.fill),
      x: num(spec.width),
      y: 2,
      align: 'right',
      size: 30,
      weight: 900,
      colour: 'theme.text',
      font: 'numbers',
    }),
    ...(spec.detail === undefined
      ? []
      : [
          cardText(context, {
            id: `${spec.id}-detail`,
            text: `{${spec.detail}}`,
            // The figure at the right is up to 90 px wide at the widest digits.
            x: num(spec.width - 104),
            y: 9,
            align: 'right',
            size: 18,
            weight: 900,
            colour: 'theme.muted',
            flat: true,
            extra: { opacity: progress },
          }),
        ]),
  ];
}
