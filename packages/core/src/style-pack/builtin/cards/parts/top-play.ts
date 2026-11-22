/**
 * One row of the player's best scores, for the `repeat` over `online.topPlays`: the grade, a
 * small picture of the beatmap, its title with the mods, when it was set and its rank on the
 * line below, and the pp. The row of this play (`item.live`) stands on a tint of the accent
 * colour with a bar at its left.
 */

import type { StyleNode } from '../../../types.ts';
import { ACCENT, cornerRadius, num } from '../expr.ts';
import { cardText, unhandled } from './common.ts';
import type { PartContext } from './common.ts';
import { modColour } from './mods.ts';

export interface TopPlayRowSpec {
  readonly id: string;
  readonly width: number;
  readonly height: number;
}

const GRADE_WIDTH = 34;
const THUMB = { width: 64, height: 36 } as const;
const PP_WIDTH = 86;

/** The row of the score `item` of `online.topPlays`, at the origin of its group. */
export function topPlayRow(context: PartContext, spec: TopPlayRowSpec): StyleNode {
  const { tokens } = context;
  const style = tokens.topPlay;
  switch (style.kind) {
    case 'tint': {
      const { id, width, height } = spec;
      const thumbX = GRADE_WIDTH + 6;
      const textX = thumbX + THUMB.width + 12;
      const textWidth = width - textX - PP_WIDTH;
      const thumbY = (height - THUMB.height) / 2;
      const small = cornerRadius(tokens, 5);
      return {
        type: 'group',
        id,
        width,
        height,
        children: [
          {
            type: 'rect',
            id: `${id}-tint`,
            visible: 'item.live',
            x: -14,
            y: -2,
            width: width + 28,
            height: height + 4,
            fill: `alpha(${ACCENT}, 0.18)`,
          },
          {
            type: 'rect',
            id: `${id}-bar`,
            visible: 'item.live',
            x: -14,
            y: -2,
            width: style.bar,
            height: height + 4,
            fill: ACCENT,
          },
          cardText(context, {
            id: `${id}-grade`,
            text: '{item.grade}',
            x: 0,
            y: num(height / 2),
            valign: 'middle',
            size: 26,
            weight: 900,
            colour: 'item.grade.colour',
            font: 'display',
            flat: true,
          }),
          {
            type: 'rect',
            id: `${id}-blank`,
            visible: 'item.cover == null',
            x: thumbX,
            y: thumbY,
            width: THUMB.width,
            height: THUMB.height,
            radius: small,
            fill: 'theme.surfaceSolid',
          },
          {
            type: 'image',
            id: `${id}-cover`,
            src: 'item.cover',
            fit: 'cover',
            x: thumbX,
            y: thumbY,
            width: THUMB.width,
            height: THUMB.height,
            radius: small,
          },
          cardText(context, {
            id: `${id}-title`,
            text: '{item.title}',
            x: textX,
            y: 4,
            size: 22,
            weight: 800,
            colour: 'theme.text',
            fit: textWidth,
            flat: true,
          }),
          {
            // The mods, each in the colour of its kind, then when the score was set and its rank.
            type: 'group',
            id: `${id}-line`,
            x: textX,
            y: 32,
            width: textWidth,
            height: 20,
            hug: true,
            layout: { direction: 'row', gap: 6 },
            children: [
              {
                // The row of mods hugs what it holds, so that the text after it follows its width.
                type: 'group',
                id: `${id}-modbox`,
                hug: true,
                children: [
                  {
                    type: 'repeat',
                    id: `${id}-mods`,
                    each: 'slice(online.topPlays.mods, item.modStart, item.modEnd)',
                    max: 8,
                    layout: { direction: 'row', gap: 4 },
                    x: 0,
                    y: 0,
                    width: 0,
                    height: 20,
                    item: cardText(context, {
                      id: `${id}-mod`,
                      text: '{item.acronym}',
                      valign: 'top',
                      size: 17,
                      weight: 900,
                      colour: modColour('item.acronym'),
                      flat: true,
                    }),
                  },
                ],
              },
              cardText(context, {
                id: `${id}-when`,
                text: '{item.ago} · #{item.rank}',
                valign: 'top',
                size: 17,
                weight: 700,
                colour: 'theme.muted',
                flat: true,
              }),
            ],
          },
          cardText(context, {
            id: `${id}-pp`,
            text: "{item.pp == null ? '' : thousands(item.pp) + 'pp'}",
            x: width,
            y: num(height / 2),
            align: 'right',
            valign: 'middle',
            size: 26,
            weight: 900,
            colour: 'theme.text',
            font: 'numbers',
            flat: true,
          }),
        ],
      };
    }
    default:
      return unhandled('top plays', style.kind);
  }
}
