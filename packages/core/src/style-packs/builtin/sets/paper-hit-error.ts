/**
 * The pieces of the hit error module on a plate of paper (`HitErrorPaper`): the plate, the header's
 * unstable rate and mean error, the mean's triangle, the counts on plates in their judgement's
 * colour and the thin rules between them. `hit-error.ts` places them where the bands module has
 * its own.
 */

import type { StyleNode } from '../../types.ts';
import { less } from '../shared.ts';
import { boxAndPlace } from './geometry.ts';
import { paperLabel, paperNumber, paperPlate } from './paper.ts';
import type { SetTokens } from './token-types.ts';
import type { HitErrorPaper } from './paper-token-types.ts';

const UR_TEXT = "{hitError.unstableRate == null ? '—' : fixed(hitError.unstableRate, 2)}";

const PLATE_EDGE = 3;

/** The plate under the panel's contents, `shape.off` px short of the box either way. */
export function paperHitErrorPlate(
  shape: HitErrorPaper,
  width: number,
  height: number | string,
): StyleNode {
  return paperPlate(shape, 'plate', {
    width: width - shape.off,
    height: less(height, shape.off),
    off: shape.off,
  });
}

/** The unstable rate's label and number: the label on the number's baseline. */
export function paperUrParts(
  tokens: SetTokens,
  shape: HitErrorPaper,
  id: string,
  at: { readonly value: number; readonly label: number },
): StyleNode[] {
  return [
    paperLabel(tokens, shape.urLabelSize, { id: `${id}-label`, text: 'UR', y: at.label }),
    paperNumber(tokens, {
      id: `${id}-value`,
      text: UR_TEXT,
      y: at.value,
      size: shape.urValueSize,
      tabular: true,
    }),
  ];
}

/** The mean error in the plate's header, ending `shape.off` and the padding before the box's right edge. */
export function paperMean(tokens: SetTokens, shape: HitErrorPaper): StyleNode {
  const { width } = boxAndPlace('hitError').box;
  return {
    ...paperLabel(tokens, shape.meanSize, {
      id: 'mean',
      visible: 'var(--average) and hitError.average != null',
      text: "{(hitError.average >= 0 ? '+' : '') + fixed(hitError.average, 1)} ms",
      x: width - shape.off - tokens.hitError.padding,
      y: shape.meanY,
      align: 'right',
    }),
    uppercase: false,
  };
}

/** The mean's triangle above the bar, in the accent. `at` is the expression of the mean's place along the bar. */
export function paperMeanTick(
  shape: HitErrorPaper,
  tick: { readonly visible: string; readonly at: string },
): StyleNode {
  const { width, height, lift } = shape.meanTick;
  return {
    type: 'polygon',
    id: 'mean-tick',
    visible: tick.visible,
    x: `${tick.at} - ${width / 2}`,
    y: `var(--barY) - ${lift}`,
    points: [
      [0, 0],
      [width, 0],
      [width / 2, height],
    ],
    fill: 'theme.accent',
  };
}

/** A count cell's contents: its name on a plate in the judgement's colour, and its number. */
export function paperCountParts(
  tokens: SetTokens,
  shape: HitErrorPaper,
  spec: {
    id: 'ok' | 'meh' | 'miss' | 'break';
    label: string;
    colour: string;
    value: string;
    nameShare: string;
  },
): StyleNode[] {
  const { count } = shape;
  const room = `${count.labelRoom[spec.id]} * ${spec.nameShare}`;
  return [
    {
      ...paperLabel(tokens, count.labelSize, {
        id: `${spec.id}-label`,
        text: spec.label,
        y: tokens.hitError.countY + count.labelDrop,
        colour: 'theme.text',
        maxWidth: room,
        shrink: 'both',
        fitsSpacing: true,
      }),
      plate: { fill: spec.colour, padding: [PLATE_EDGE, 1] },
    },
    paperNumber(tokens, {
      id: `${spec.id}-value`,
      text: `{${spec.value}}`,
      y: tokens.hitError.countY,
      size: count.valueSize,
      tabular: true,
      maxWidth: `var(--cellWidth) - 6 - ${room} - (${spec.nameShare} < 1 ? ${2 * PLATE_EDGE} : 0)`,
      shrink: 'both',
    }),
  ];
}
