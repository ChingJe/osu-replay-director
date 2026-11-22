/**
 * The bars of CS, AR, OD and HP: the figure under the play's mods fills a track, with a white
 * tick at the figure without them (only where the mods change it), the time or size it stands
 * for at the left of the bar and the figure at its right.
 */

import type { StyleNode } from '../../../types.ts';
import { cornerRadius, inkOn, num } from '../expr.ts';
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

/** How far the fill must reach for the text at the left, and for the figure at the right, to stand on it. */
const DETAIL_REACH = 120;
const FIGURE_REACH = 60;

/** A difference in the base value that is more than rounding. */
const SHOWN_DIFFERENCE = 0.005;

/** The nodes of the bar of `spec` at the origin of their group. */
export function attributeBar(context: PartContext, spec: BarSpec): StyleNode[] {
  const { tokens, motions } = context;
  const style = tokens.bars;
  switch (style.kind) {
    case 'fill': {
      const track = spec.width - style.labelWidth;
      const progress = motions.progress(spec.fill);
      const share = (value: string): string => `clamp(${value} / ${num(spec.full)}, 0, 1)`;
      const height = style.height;
      const fillWidth = `${num(track)} * ${share(spec.value)} * ${progress}`;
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
            {
              type: 'rect',
              id: `${spec.id}-fill`,
              width: fillWidth,
              height,
              fill: spec.colour,
            },
            {
              type: 'rect',
              id: `${spec.id}-base`,
              visible: `${spec.base} != null and abs(${spec.base} - ${spec.value}) > ${SHOWN_DIFFERENCE}`,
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
            cardText(context, {
              id: `${spec.id}-figure`,
              text: motions.count(spec.text, spec.fill),
              x: num(track - 14),
              y: num(height / 2),
              align: 'right',
              valign: 'middle',
              size: 24,
              weight: 900,
              // Dark where the fill reaches the figure, white on the dim track.
              colour: `${fillWidth} > ${num(track - FIGURE_REACH)} ? (${inkOn(spec.colour)}) : #ffffff`,
              font: 'numbers',
            }),
          ],
        },
      ];
    }
    default:
      return unhandled('bars', style.kind);
  }
}
