import type { StyleNode, StylePackManifest, StyleParam } from '../../types.ts';
import { READY, starPoints } from '../shared.ts';
import { boxAndPlace } from './geometry.ts';
import { setManifest, setText } from './tokens.ts';
import type { SetTokens } from './tokens.ts';

/** The switch of the set's hard shadow: an option of the packs that have one. */
const SHADOW_PARAM: StyleParam = { key: 'shadow', kind: 'boolean', label: 'Shadow', default: true };

/** The options of a pack with text: the set's hard shadow, when it has one. */
function textOptions(tokens: SetTokens): StyleParam[] {
  return tokens.shadow === null ? [] : [SHADOW_PARAM];
}

/** The block under a number that has one (`topRow.blocks`), as wide as the box unless `width`. */
function block(id: string, fill: string, width: number | string = 'box.width'): StyleNode {
  return { type: 'rect', id, width, height: 'box.height', fill };
}

/** A number of the top row: the set's text at the row's size and middle line. */
function number(
  tokens: SetTokens,
  spec: Omit<Parameters<typeof setText>[1], 'y' | 'size' | 'weight' | 'shadow'> & {
    readonly weight?: number;
  },
): StyleNode {
  return setText(tokens, {
    ...spec,
    y: tokens.topRow.middle,
    size: tokens.topRow.size,
    weight: spec.weight ?? tokens.numberWeight,
    shadow: 'var(--shadow)',
  });
}

/** The star rating so far: a star in the accent and the rating. */
export function starsSet(tokens: SetTokens): StylePackManifest {
  const { blocks } = tokens.topRow;
  return setManifest(tokens, 'stars', {
    description: 'The star rating of the beatmap so far, with a star before it.',
    ...boxAndPlace('stars'),
    params: textOptions(tokens),
    root: [
      {
        type: 'group',
        id: 'known',
        visible: `${READY} and stars != null`,
        width: 'box.width',
        height: 'box.height',
        children: [
          ...(blocks === null ? [] : [block('block', 'theme.accent')]),
          {
            type: 'polygon',
            id: 'star',
            x: tokens.topRow.star.x,
            y: tokens.topRow.middle,
            fill: blocks === null ? 'theme.accent' : tokens.palette.onLight,
            points: starPoints(tokens.topRow.star.radius),
          },
          number(tokens, {
            id: 'value',
            text: '{stars.text}',
            x: tokens.topRow.starNumberX,
            ...(blocks === null ? {} : { colour: tokens.palette.onLight }),
          }),
        ],
      },
    ],
  });
}

/** The tempo as heard, rounded, with `bpm` after it, ending at the box's inner edge. */
export function bpmSet(tokens: SetTokens): StylePackManifest {
  const { blocks } = tokens.topRow;
  return setManifest(tokens, 'bpm', {
    description: 'The tempo of the beatmap.',
    ...boxAndPlace('bpm'),
    params: textOptions(tokens),
    root: [
      {
        type: 'group',
        id: 'known',
        visible: `${READY} and beatmap.bpm != null`,
        width: 'box.width',
        height: 'box.height',
        children: [
          ...(blocks === null ? [] : [block('block', 'theme.surface')]),
          number(tokens, {
            id: 'value',
            text: `{round(beatmap.bpm ?? 0)}${tokens.units.bpm}`,
            x: blocks === null ? 'box.width' : 'box.width / 2',
            align: blocks === null ? 'right' : 'center',
          }),
        ],
      },
    ],
  });
}

/** The score, written with a separator between its thousands that the user chooses. */
export function scoreSet(tokens: SetTokens): StylePackManifest {
  const { blocks } = tokens.topRow;
  return setManifest(tokens, 'score', {
    description: 'The score with a separator between its thousands.',
    ...boxAndPlace('score'),
    params: [
      {
        key: 'separator',
        kind: 'enum',
        label: 'Thousands separator',
        default: tokens.scoreSeparator,
        choices: [
          { value: 'space', label: 'Space' },
          { value: 'comma', label: 'Comma' },
          // An enum's value cannot be empty, so none is a word the expression turns into no mark.
          { value: 'none', label: 'None' },
        ],
      },
      ...textOptions(tokens),
    ],
    vars: {
      mark: "var(--separator) == 'space' ? ' ' : var(--separator) == 'comma' ? ',' : ''",
    },
    root: [
      {
        type: 'group',
        id: 'known',
        visible: READY,
        width: 'box.width',
        height: 'box.height',
        children: [
          ...(blocks === null ? [] : [block('block', 'theme.surface')]),
          number(tokens, {
            id: 'value',
            text: '{thousands(max(0, score), var(--mark))}',
            ...(blocks === null ? {} : { x: 'box.width / 2', align: 'center' as const }),
            tabular: true,
            // A score of ten digits is wider than the box: the text is squeezed to fit it.
            maxWidth: 'box.width',
          }),
        ],
      },
    ],
  });
}

/** The accuracy line of a set without blocks: the accuracy and the grade after it, in a row. */
function accuracyLine(tokens: SetTokens): StyleNode {
  return {
    type: 'group',
    id: 'line',
    width: 'box.width',
    layout: { direction: 'row', gap: tokens.topRow.gradeGap, align: 'end' },
    children: [
      number(tokens, { id: 'value', text: '{accuracy.text}%', align: 'right', tabular: true }),
      number(tokens, {
        id: 'grade',
        visible: 'var(--grade)',
        text: '{grade}',
        align: 'right',
        weight: 900,
        colour: 'grade.colour',
      }),
    ],
  };
}

/**
 * The accuracy line of a set with blocks: the accuracy on a block in the text colour and, after
 * a gap, the grade on a block of the surface.
 */
function accuracyBlocks(
  tokens: SetTokens,
  blocks: NonNullable<SetTokens['topRow']['blocks']>,
): StyleNode[] {
  const { accuracyWidth, gradeInk } = blocks;
  const gradeX = accuracyWidth + tokens.topRow.gradeGap;
  const gradeWidth = `box.width - ${gradeX}`;
  return [
    block('block', 'theme.text', accuracyWidth),
    number(tokens, {
      id: 'value',
      text: '{accuracy.text}%',
      x: accuracyWidth / 2,
      align: 'center',
      tabular: true,
      colour: tokens.palette.onLight,
    }),
    {
      type: 'group',
      id: 'grade-block',
      visible: 'var(--grade)',
      x: gradeX,
      width: gradeWidth,
      height: 'box.height',
      children: [
        block('grade-plate', 'theme.surface', gradeWidth),
        number(tokens, {
          id: 'grade',
          text: '{grade}',
          x: `(${gradeWidth}) / 2`,
          align: 'center',
          weight: 900,
          colour: gradeInk,
        }),
      ],
    },
  ];
}

/** The accuracy and, after it, the grade in its colour. */
export function accuracySet(tokens: SetTokens): StylePackManifest {
  const { blocks } = tokens.topRow;
  return setManifest(tokens, 'accuracy', {
    description: 'The accuracy with the grade after it.',
    ...boxAndPlace('accuracy'),
    params: [
      { key: 'grade', kind: 'boolean', label: 'Grade', default: true },
      ...textOptions(tokens),
    ],
    root: [
      {
        type: 'group',
        id: 'known',
        visible: READY,
        width: 'box.width',
        height: 'box.height',
        children: blocks === null ? [accuracyLine(tokens)] : accuracyBlocks(tokens, blocks),
      },
    ],
  });
}
